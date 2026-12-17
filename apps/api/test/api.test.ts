// The API on the real Workers runtime with a local D1 database.
import { applyD1Migrations, type D1Migration } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { beforeAll, describe, expect, it } from 'vitest';
import type { D1Like } from '../src/d1';
import { PBKDF2_ITERATIONS, hashPassword, verifyPassword } from '../src/crypto';
import worker from '../src/index';
import { resetDatabase } from '../src/routes/testing';
import { adminSuite } from './suite-admin';
import { cutSuite } from './suite-cut';
import { syncSuite } from './suite-sync';
import { writesSuite } from './suite-writes';

interface TestEnv {
  DB: D1Database;
  ENVIRONMENT: string;
  ALLOW_TEST_RESET: string;
  TEST_MIGRATIONS: D1Migration[];
}
const bindings = env as unknown as TestEnv;
const db: D1Like = bindings.DB;

beforeAll(async () => {
  await applyD1Migrations(bindings.DB, bindings.TEST_MIGRATIONS);
});

describe('Workers runtime + D1', () => {
  // First, while the database is exactly as the migrations left it.
  it('the Worker entry answers and the migrations seed the same tiers a reset does', async () => {
    const seeded = await db.prepare('SELECT * FROM price_tiers ORDER BY code').all();
    const meta = await db.prepare('SELECT key, value FROM meta ORDER BY key').all();
    await resetDatabase(db);
    expect((await db.prepare('SELECT * FROM price_tiers ORDER BY code').all()).results).toEqual(
      seeded.results,
    );
    expect((await db.prepare('SELECT key, value FROM meta ORDER BY key').all()).results).toEqual(
      meta.results,
    );

    const response = await worker.fetch(new Request('https://caixa.test/api/health'), bindings);
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(await response.json()).toMatchObject({ ok: true, environment: 'local' });
    const missing = await worker.fetch(new Request('https://caixa.test/api/nope'), bindings);
    expect(missing.status).toBe(404);
  });

  syncSuite(() => db);
  adminSuite(() => db);
  cutSuite(() => db);
  // Only here: the D1 of the Workers runtime reports rows_written, node:sqlite does not.
  writesSuite(() => db);

  it('hashes a password with the full number of PBKDF2 iterations inside the runtime', async () => {
    const hash = await hashPassword('uma senha comprida');
    expect(hash).toContain(`$${PBKDF2_ITERATIONS}$`);
    expect(await verifyPassword('uma senha comprida', hash)).toBe(true);
  });
});
