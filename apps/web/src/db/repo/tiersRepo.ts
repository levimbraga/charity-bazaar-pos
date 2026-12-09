// Price tiers. Since phase 2 they are managed in the admin panel and arrive by
// sync: the terminal only reads them.
import { normalizeScan } from '@charity-bazaar-pos/domain/barcode';
import type { PriceTier } from '@charity-bazaar-pos/domain/types';
import { db } from '../schema';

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
