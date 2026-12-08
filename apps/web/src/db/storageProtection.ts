import { requestPersistentStorage } from '../lib/storage';
import { setStoragePersisted } from './repo/settingsRepo';

/**
 * Asks the browser not to erase our data on its own and records the answer,
 * which the screens show. Chrome decides alone, without asking the person: it
 * says no on a first visit and yes once the app is installed or used often, so
 * we ask at every start, after linking the computer and after installing.
 */
export async function protectStorage(): Promise<boolean | null> {
  const persisted = await requestPersistentStorage();
  if (persisted !== null) await setStoragePersisted(persisted);
  return persisted;
}
