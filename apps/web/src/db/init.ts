import type { ISODateTime } from '@caixa/domain/v1/types';
import { requestPersistentStorage } from '../lib/storage';
import { setStoragePersisted } from './repo/settingsRepo';
import { db } from './schema';
import { seedIfNeeded } from './seed';

/**
 * Runs once at startup, before the first render: opens the database, seeds the
 * first run and asks for persistent storage (result shown on the "Sobre" page).
 */
export async function initDatabase(now: ISODateTime): Promise<void> {
  await db.open();
  await seedIfNeeded(now);
  const persisted = await requestPersistentStorage();
  if (persisted !== null) await setStoragePersisted(persisted);
}
