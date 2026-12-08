import { nextTierCode, normalizeScan } from '@caixa/domain/barcode';
import { InvalidTierError } from '@caixa/domain/errors';
import {
  defaultTierLabel,
  isTierColorKey,
  validateTierLabel,
  validateTierPrice,
} from '@caixa/domain/tiers';
import type { Cents, ISODateTime, PriceTier, TierColorKey, UUID } from '@caixa/domain/v1/types';
import { db, newId } from '../schema';

/** From the cheapest to the dearest (ties: oldest first), so the buttons are easy to find. */
export async function listTiers(): Promise<PriceTier[]> {
  const tiers = await db.priceTiers.orderBy('sortOrder').toArray();
  return tiers.sort((a, b) => a.priceCents - b.priceCents);
}

export async function listActiveTiers(): Promise<PriceTier[]> {
  return (await listTiers()).filter((tier) => tier.active);
}

/** Finds a tier (active or not) by what the scanner read. */
export async function getTierByCode(rawCode: string): Promise<PriceTier | undefined> {
  return db.priceTiers.where('code').equals(normalizeScan(rawCode)).first();
}

export interface TierInput {
  priceCents: Cents;
  colorKey: TierColorKey;
  /** Empty = derived from the price ("R$ 10"). */
  label?: string;
}

/** Creates a tier with the next sequential code. Codes are immutable and never reused. */
export async function createTier(input: TierInput, now: ISODateTime): Promise<PriceTier> {
  const priceCents = validateTierPrice(input.priceCents);
  if (!isTierColorKey(input.colorKey)) throw new InvalidTierError('unknown colour');
  return db.transaction('rw', db.priceTiers, async () => {
    const existing = await db.priceTiers.toArray();
    const tier: PriceTier = {
      id: newId(),
      code: nextTierCode(existing.map((t) => t.code)),
      label: validateTierLabel(input.label ?? '', priceCents),
      priceCents,
      colorKey: input.colorKey,
      active: true,
      sortOrder: existing.reduce((max, t) => Math.max(max, t.sortOrder), 0) + 1,
      isExample: false,
      createdAt: now,
      updatedAt: now,
      syncedAt: null,
    };
    await db.priceTiers.add(tier);
    return tier;
  });
}

/** Edits colour, label and price. The code never changes. Clears the "example" flag. */
export async function updateTier(
  id: UUID,
  patch: Partial<TierInput>,
  now: ISODateTime,
): Promise<PriceTier> {
  return db.transaction('rw', db.priceTiers, async () => {
    const current = await db.priceTiers.get(id);
    if (!current) throw new InvalidTierError('tier not found');
    const priceCents =
      patch.priceCents === undefined ? current.priceCents : validateTierPrice(patch.priceCents);
    if (patch.colorKey !== undefined && !isTierColorKey(patch.colorKey)) {
      throw new InvalidTierError('unknown colour');
    }
    const next: PriceTier = {
      ...current,
      priceCents,
      colorKey: patch.colorKey ?? current.colorKey,
      label:
        patch.label !== undefined
          ? validateTierLabel(patch.label, priceCents)
          : current.label === defaultTierLabel(current.priceCents)
            ? defaultTierLabel(priceCents) // an automatic label ("R$ 10") follows the new price
            : current.label,
      isExample: false,
      updatedAt: now,
    };
    await db.priceTiers.put(next);
    return next;
  });
}

/** Tiers are never deleted (old labels may still be on clothes), only deactivated. */
export async function setTierActive(id: UUID, active: boolean, now: ISODateTime): Promise<void> {
  const updated = await db.priceTiers.update(id, { active, isExample: false, updatedAt: now });
  if (updated === 0) throw new InvalidTierError('tier not found');
}

/** "The example values are already right": stops the "these are examples" warning. */
export async function confirmExampleTiers(now: ISODateTime): Promise<void> {
  await db.priceTiers.filter((tier) => tier.isExample).modify({ isExample: false, updatedAt: now });
}
