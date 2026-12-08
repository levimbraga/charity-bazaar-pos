import { formatTierCode } from '@caixa/domain/barcode';
import { defaultTemplates } from '@caixa/domain/labels';
import { defaultTierLabel } from '@caixa/domain/tiers';
import type { ISODateTime, PriceTier, TierColorKey } from '@caixa/domain/v1/types';
import { DEFAULT_PIN, hashPin } from '../lib/pin';
import { db, newId } from './schema';
import { DEFAULT_REGISTER_NAME, SETTING_KEYS } from './repo/settingsRepo';

/** Example tiers: the bazaar must replace them with its real prices. */
const EXAMPLE_TIERS: readonly [priceCents: number, colorKey: TierColorKey][] = [
  [200, 'slate'],
  [500, 'green'],
  [1000, 'blue'],
  [1500, 'orange'],
  [2000, 'purple'],
  [3000, 'red'],
  [5000, 'teal'],
];

export function exampleTiers(now: ISODateTime): PriceTier[] {
  return EXAMPLE_TIERS.map(([priceCents, colorKey], index) => ({
    id: newId(),
    code: formatTierCode(index + 1),
    label: defaultTierLabel(priceCents),
    priceCents,
    colorKey,
    active: true,
    sortOrder: index + 1,
    isExample: true,
    createdAt: now,
    updatedAt: now,
    syncedAt: null,
  }));
}

/**
 * First run only: example tiers, default label templates, register name and
 * default PIN. Guarded by a flag, so it never runs again (not even after a
 * restore or if every tier gets deactivated).
 */
export async function seedIfNeeded(now: ISODateTime): Promise<boolean> {
  const pinHash = await hashPin(DEFAULT_PIN); // WebCrypto cannot be awaited inside a Dexie transaction
  return db.transaction('rw', [db.settings, db.priceTiers, db.labelTemplates], async () => {
    if (await db.settings.get(SETTING_KEYS.seeded)) return false;
    if ((await db.priceTiers.count()) === 0) await db.priceTiers.bulkAdd(exampleTiers(now));
    if ((await db.labelTemplates.count()) === 0)
      await db.labelTemplates.bulkAdd(defaultTemplates());
    if (!(await db.settings.get(SETTING_KEYS.registerName))) {
      await db.settings.put({ key: SETTING_KEYS.registerName, value: DEFAULT_REGISTER_NAME });
    }
    if (!(await db.settings.get(SETTING_KEYS.pinHash))) {
      await db.settings.put({ key: SETTING_KEYS.pinHash, value: pinHash });
    }
    await db.settings.put({ key: SETTING_KEYS.seeded, value: true });
    return true;
  });
}
