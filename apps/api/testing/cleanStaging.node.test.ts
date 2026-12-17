// The command that erases what the automatic test left in staging: it must take
// everything the test made, nothing a person made, and never reach production.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CLEAN_SQL, TEST_NAME, assertStagingOnly } from '../scripts/clean-staging.mjs';
import { DAY, cancelOp, makeApi, movementOp, newId, openOp, saleOp } from '../test/harness';
import { createSqliteD1, type SqliteD1 } from './sqliteD1';

const ID = '3f2b8c1e-5a6d-4c7b-9e0f-1a2b3c4d5e6f';
const STAGING_ID = '7c1d2e3f-4a5b-4c6d-8e9f-0a1b2c3d4e5f';
const id = (name: string, value: string, text: string) =>
  text.replace(new RegExp(`("database_name": "${name}",\\s*"database_id": ")[^"]*`), `$1${value}`);
/** wrangler.local.jsonc as the person who publishes fills it: the template with the staging id. */
const config = id(
  'caixa-bazar-staging',
  STAGING_ID,
  readFileSync(new URL('../wrangler.example.jsonc', import.meta.url), 'utf8'),
);

const count = (db: SqliteD1, table: string) =>
  (db.raw.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;
const clean = (db: SqliteD1) => db.raw.exec(`BEGIN;${CLEAN_SQL.join(';')};COMMIT;`);
const DATA = ['sales', 'sale_items', 'payments', 'cash_movements', 'cash_day_openings'];

describe('clean:staging', () => {
  it('only knows staging', () => {
    expect(() => assertStagingOnly([], config)).not.toThrow();
    for (const args of [['production'], ['--env', 'production'], ['staging']]) {
      expect(() => assertStagingOnly(args, config)).toThrow('pnpm clean:staging');
    }
    const same = id('caixa-bazar-production', ID, id('caixa-bazar-staging', ID, config));
    expect(() => assertStagingOnly([], same)).toThrow('mesmo banco');
    expect(() => assertStagingOnly([], id('caixa-bazar-staging', 'PREENCHER', config))).toThrow(
      'Falta o número do banco',
    );
    // The command given to Wrangler names the environment: nothing decides it at run time.
    const script = readFileSync(new URL('../scripts/clean-staging.mjs', import.meta.url), 'utf8');
    expect(script).toContain("'caixa-bazar-staging', '--env', 'staging'");
  });

  it('takes the computers of the test, their sales and their day, and leaves the tiers', async () => {
    const db = createSqliteD1();
    const api = makeApi(db);
    await api.reset();
    const tiers = db.raw.prepare('SELECT * FROM price_tiers ORDER BY id').all();
    const one = await api.pair(`${TEST_NAME} 1`);
    const two = await api.pair(`${TEST_NAME} 2`);
    const sale = newId('sale');
    await api.push(one.token, [openOp(), saleOp({ id: sale }), movementOp('withdrawal', 500)]);
    await api.push(two.token, [openOp(), saleOp(), cancelOp(sale)]);
    expect(count(db, 'sales')).toBe(2);

    clean(db);
    for (const table of [...DATA, 'cash_days', 'terminals', 'pairing_codes']) {
      expect(count(db, table), table).toBe(0);
    }
    expect(db.raw.prepare('SELECT * FROM price_tiers ORDER BY id').all()).toEqual(tiers);
    expect((await api.pull(one.token)).status).toBe(401);
    // Running it again changes nothing more.
    clean(db);
    expect(count(db, 'price_tiers')).toBe(5);
  });

  it('never touches what a person did, not even in the day the test opened', async () => {
    const db = createSqliteD1();
    const api = makeApi(db);
    await api.reset();
    const robot = await api.pair(`${TEST_NAME} 1`);
    const person = await api.pair('Caixa 1');
    await api.push(robot.token, [openOp(), saleOp({ prices: [500] })]);
    await api.push(person.token, [saleOp({ prices: [3000] }), movementOp('withdrawal', 500)]);

    clean(db);
    expect(count(db, 'terminals')).toBe(1);
    expect(count(db, 'sales')).toBe(1);
    expect(count(db, 'cash_movements')).toBe(1);
    const status = await api.call('GET', `/api/days/${DAY}/status`, { token: person.token });
    expect(status.status).toBe(200);
    // It learns that the other computer is gone.
    const pulled = await api.pull(person.token);
    expect(pulled.body.config.terminals).toHaveLength(1);
  });
});
