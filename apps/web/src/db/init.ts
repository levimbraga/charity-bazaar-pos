import { setClockOffset } from '../lib/clock';
import { SETTING_KEYS, getSetting } from './repo/settingsRepo';
import { db } from './schema';
import { seedIfNeeded } from './seed';
import { protectStorage } from './storageProtection';

/**
 * Runs once at startup, before the first render: opens the database (upgrading
 * it if it is from an older version), seeds the first run, restores the clock
 * correction learned from the server and asks for persistent storage.
 */
export async function initDatabase(): Promise<void> {
  await db.open();
  await seedIfNeeded();
  setClockOffset(await getSetting(SETTING_KEYS.clockOffsetMs, 0));
  await protectStorage();
  // A listener for the life of the page: installing is when the browser starts saying yes.
  window.addEventListener('appinstalled', () => void protectStorage());
}
