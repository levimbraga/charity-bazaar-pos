import { setClockOffset } from '../lib/clock';
import { requestPersistentStorage } from '../lib/storage';
import { SETTING_KEYS, getSetting, setStoragePersisted } from './repo/settingsRepo';
import { db } from './schema';
import { seedIfNeeded } from './seed';

/**
 * Runs once at startup, before the first render: opens the database (upgrading
 * it if it is from an older version), seeds the first run, restores the clock
 * correction learned from the server and asks for persistent storage.
 */
export async function initDatabase(): Promise<void> {
  await db.open();
  await seedIfNeeded();
  setClockOffset(await getSetting(SETTING_KEYS.clockOffsetMs, 0));
  const persisted = await requestPersistentStorage();
  if (persisted !== null) await setStoragePersisted(persisted);
}
