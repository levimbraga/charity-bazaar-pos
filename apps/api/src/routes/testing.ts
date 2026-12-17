// Helpers for automated tests. They only answer in the local environment
// with ALLOW_TEST_RESET=1 (wrangler dev and the test runners); anywhere else
// the routes do not exist.
import { Hono } from 'hono';
import { PBKDF2_MIN_ITERATIONS, hashPassword } from '../crypto';
import type { D1Like } from '../d1';
import { isTestMode, type AppEnv } from '../env';
import { fail, readJson } from '../http';
import { SETTING_KEYS, setSettingStatement } from '../repo';

/** The same five tiers of migrations/0002 (a test compares the two). */
const OFFICIAL_TIERS: readonly [string, number, string][] = [
  ['BZ001', 500, 'blue'],
  ['BZ002', 1000, 'red'],
  ['BZ003', 1500, 'green'],
  ['BZ004', 2000, 'purple'],
  ['BZ005', 3000, 'orange'],
];
const SEEDED_AT = '2026-12-01T00:00:00.000Z';

/** Back to the state right after the migrations: no data, the official tiers. */
export async function resetDatabase(db: D1Like): Promise<void> {
  const tables = [
    'sale_items',
    'payments',
    'sales',
    'cash_movements',
    'cash_day_openings',
    'cash_days',
    'pairing_codes',
    'terminals',
    'admin_sessions',
    'login_attempts',
    'audit_log',
    'settings',
    'price_tiers',
  ];
  await db.batch([
    ...tables.map((table) => db.prepare(`DELETE FROM ${table}`)),
    db.prepare("UPDATE meta SET value = 1 WHERE key IN ('seq', 'config_seq')"),
    db.prepare("UPDATE meta SET value = 0 WHERE key IN ('contact_since', 'contact_until')"),
    ...OFFICIAL_TIERS.map(([code, priceCents, color], index) =>
      db
        .prepare(
          `INSERT INTO price_tiers (id, code, label, price_cents, color_key, active, sort_order,
                                    is_example, created_at, updated_at, server_seq)
           VALUES (?1, ?2, ?3, ?4, ?5, 1, ?6, 0, ?7, ?7, 1)`,
        )
        .bind(
          `tier-${code.toLowerCase()}`,
          code,
          `R$ ${priceCents / 100}`,
          priceCents,
          color,
          index + 1,
          SEEDED_AT,
        ),
    ),
  ]);
}

export const testing = new Hono<AppEnv>();

testing.use('*', async (c, next) => {
  if (!isTestMode(c.env, c.req.url)) return fail(c, 404, 'not_found');
  await next();
});

/** Empties the database; `adminPassword` leaves the admin panel ready to log in. */
testing.post('/reset', async (c) => {
  const json = await readJson(c);
  const password = json.ok
    ? (json.value as { adminPassword?: unknown } | null)?.adminPassword
    : undefined;
  await resetDatabase(c.env.DB);
  if (typeof password === 'string' && password !== '') {
    await setSettingStatement(
      c.env.DB,
      SETTING_KEYS.adminPassword,
      await hashPassword(password, PBKDF2_MIN_ITERATIONS),
      c.get('now'),
    ).run();
  }
  return c.json({ ok: true });
});
