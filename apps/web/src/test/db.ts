// Helpers for integration tests on fake-indexeddb.
import 'fake-indexeddb/auto';
import { db } from '../db/schema';
import { seedIfNeeded } from '../db/seed';
import { T0 } from '@caixa/domain/v1/test/factories';

/** Fresh, seeded database. Call in beforeEach. */
export async function resetDb(): Promise<void> {
  await db.delete();
  await db.open();
  await seedIfNeeded(T0);
}

export const at = (msAfterT0: number): string => new Date(Date.parse(T0) + msAfterT0).toISOString();
