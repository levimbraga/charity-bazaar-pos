import { defaultTemplates } from '@charity-bazaar-pos/domain/labels';
import { db } from './schema';
import { SETTING_KEYS } from './repo/settingsRepo';

/**
 * First run only: the default label templates. Guarded by a flag, so it never
 * runs again. Price tiers, the PIN and the computer's name come from the
 * server when the computer is paired.
 */
export async function seedIfNeeded(): Promise<boolean> {
  return db.transaction('rw', [db.settings, db.labelTemplates], async () => {
    if (await db.settings.get(SETTING_KEYS.seeded)) return false;
    if ((await db.labelTemplates.count()) === 0) {
      await db.labelTemplates.bulkAdd(defaultTemplates());
    }
    await db.settings.put({ key: SETTING_KEYS.seeded, value: true });
    return true;
  });
}
