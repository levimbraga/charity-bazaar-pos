// The admin panel (the coordinator's phone): everything here needs the session cookie.
import { nextTierCode } from '@charity-bazaar-pos/domain/barcode';
import { validateTerminalName } from '@charity-bazaar-pos/domain/cashDay';
import type { DaySummary } from '@charity-bazaar-pos/domain/closing';
import {
  cashDayIdFor,
  isCashDayId,
  isMonthKey,
  previousMonth,
} from '@charity-bazaar-pos/domain/dates';
import { buildMonthReport, type MonthReport } from '@charity-bazaar-pos/domain/monthReport';
import {
  AdminLoginSchema,
  ChangePasswordSchema,
  SettingsUpdateSchema,
  TerminalUpdateSchema,
  TierCreateSchema,
  TierUpdateSchema,
} from '@charity-bazaar-pos/domain/schemas';
import {
  PIN_SALT,
  type SaleBundle,
  type ServerCashDay,
  type SharedSettings,
  type TerminalStatus,
} from '@charity-bazaar-pos/domain/sync';
import { defaultTierLabel, validateTierLabel } from '@charity-bazaar-pos/domain/tiers';
import type {
  CashMovement,
  ISODateTime,
  PriceTier,
  Terminal,
} from '@charity-bazaar-pos/domain/types';
import { Hono } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { ADMIN_SESSION_MS, adminCookieName, requireAdmin, sameOrigin } from '../auth';
import { hashPassword, randomDigits, randomToken, sha256Hex, verifyPassword } from '../crypto';
import {
  SEQ,
  auditStatement,
  bumpConfigSeq,
  bumpSeq,
  rowsOf,
  type D1Like,
  type D1Result,
  type D1Statement,
} from '../d1';
import { isLocal, type AppEnv } from '../env';
import { clientIp, fail, readBody } from '../http';
import { addressKey, releaseAttempt, takeAttempt } from '../limits';
import {
  SETTING_KEYS,
  SUMMARIES_PER_REQUEST,
  configFrom,
  configStatements,
  daySummaries,
  daysFrom,
  keepsSummary,
  missingSummaries,
  openingsStatement,
  contactFrom,
  contactWindowStatements,
  participantsStatement,
  salesPage,
  setSettingStatement,
  sharedSettings,
  statusesFrom,
  type SettingRow,
} from '../repo';
import {
  TERMINAL_COLUMNS,
  dayFromRow,
  movementFromRow,
  statusFromRow,
  terminalFromRow,
  tierFromRow,
  type DayRow,
  type MovementRow,
  type ContactWindow,
  type OpeningRow,
  type TerminalRow,
  type TierRow,
} from '../rows';
import { PAIRING_CODE_MS, pairingCodeHash } from './pair';

const DAY_MS = 24 * 60 * 60 * 1000;
/** Each request has 10 ms of CPU on the free plan: big answers come in pieces. */
const SALES_PER_PAGE = 100;
/** The current password must have been typed this recently to set a new one. */
const PASSWORD_CHANGE_MS = 60 * 1000;
const later = (now: string, ms: number): string => new Date(Date.parse(now) + ms).toISOString();

export interface DayWithSummary {
  day: ServerCashDay;
  summary: DaySummary;
}

export interface TodayResponse {
  serverTime: ISODateTime;
  todayId: string;
  today: DayWithSummary | null;
  /** Days before today that were left open. */
  forgotten: DayWithSummary[];
  terminals: TerminalStatus[];
}

export interface MonthResponse {
  serverTime: ISODateTime;
  report: MonthReport;
  days: DayWithSummary[];
}

/** Answer instead of the month while old totals are being computed again: ask once more. */
export interface MonthPreparing {
  preparing: number;
}

/** One day without its sales, which come in pages (GET /days/:id/sales). */
export interface DayHeadResponse extends DayWithSummary {
  serverTime: ISODateTime;
  terminals: TerminalStatus[];
  movements: CashMovement[];
}

export interface SalesPageResponse {
  sales: SaleBundle[];
  hasMore: boolean;
}

export interface AdminTerminal extends Terminal, TerminalStatus {}

export interface BackupIndexResponse {
  app: 'caixa-bazar';
  kind: 'server';
  environment: string;
  exportedAt: ISODateTime;
  tiers: PriceTier[];
  terminals: AdminTerminal[];
  /** Without the PIN: the copy is a file that gets passed around. */
  settings: Omit<SharedSettings, 'pinHash'>;
  /** Every cash day. The records of each one come from GET /api/admin/days/:id. */
  days: ServerCashDay[];
}

export interface AuditEntry {
  id: number;
  at: ISODateTime;
  actor: string;
  action: string;
  detail: unknown;
}

function adminTerminal(row: TerminalRow, contact: ContactWindow | null = null): AdminTerminal {
  return { ...terminalFromRow(row), ...statusFromRow(row, null, contact) };
}

export const admin = new Hono<AppEnv>();

// ---- Session ---------------------------------------------------------------------

admin.post('/login', async (c) => {
  if (!sameOrigin(c)) return fail(c, 403, 'bad_origin');
  const body = await readBody(c, AdminLoginSchema);
  if (!body.ok) return body.response;
  const db = c.env.DB;
  const now = c.get('now');
  const ip = clientIp(c);

  const attempt = await takeAttempt(db, 'login', ip, now, [
    db.prepare('SELECT value FROM settings WHERE key = ?1').bind(SETTING_KEYS.adminPassword),
  ]);
  if (!attempt.allowed) {
    return fail(c, 429, 'too_many_attempts', { waitMinutes: attempt.waitMinutes });
  }
  const stored = rowsOf<{ value: string }>(attempt.along[0] as D1Result)[0];
  const hash = stored?.value ?? c.env.ADMIN_PASSWORD_HASH;
  if (!hash) {
    // The password is created by `pnpm admin:set-password`, never by the app itself.
    await releaseAttempt(db, attempt.id);
    return fail(c, 503, 'admin_not_configured');
  }

  if (!(await verifyPassword(body.value.password, hash))) {
    await auditStatement(db, now, 'system', 'admin.login_failed', { ip }).run();
    return fail(c, 401, 'wrong_password', { attemptsLeft: attempt.attemptsLeft });
  }

  const token = randomToken();
  const expiresAt = later(now, ADMIN_SESSION_MS);
  await db.batch([
    db
      .prepare(
        'INSERT INTO admin_sessions (token_hash, created_at, expires_at) VALUES (?1, ?2, ?3)',
      )
      .bind(await sha256Hex(token), now, expiresAt),
    db.prepare('DELETE FROM admin_sessions WHERE expires_at <= ?1').bind(now),
    db
      .prepare("DELETE FROM login_attempts WHERE (kind = 'login' AND ip = ?1) OR at < ?2")
      .bind(addressKey(ip), later(now, -DAY_MS)),
    auditStatement(db, now, 'admin', 'admin.login', { ip }),
  ]);
  setCookie(c, adminCookieName(c.env), token, {
    httpOnly: true,
    // Always Secure when published; plain http only exists on localhost.
    secure: !isLocal(c.env) || new URL(c.req.url).protocol === 'https:',
    sameSite: 'Strict',
    path: '/',
    maxAge: ADMIN_SESSION_MS / 1000,
  });
  return c.json({ ok: true, expiresAt });
});

/**
 * The panel asks this when it opens, before the password is typed. The first trip
 * to the database after the server was idle takes about 5 ms of CPU: better here
 * than in the login, which also has the password hash (10 ms for each request).
 */
admin.get('/me', async (c, next) => {
  if (!getCookie(c, adminCookieName(c.env))) await c.env.DB.batch([c.env.DB.prepare('SELECT 1')]);
  await next();
});

admin.use('*', requireAdmin);

admin.get('/me', (c) => c.json({ ok: true, serverTime: c.get('now') }));

admin.post('/logout', async (c) => {
  const name = adminCookieName(c.env);
  const token = getCookie(c, name);
  if (token) {
    await c.env.DB.prepare('DELETE FROM admin_sessions WHERE token_hash = ?1')
      .bind(await sha256Hex(token))
      .run();
  }
  deleteCookie(c, name, { path: '/', secure: !isLocal(c.env) });
  return c.json({ ok: true });
});

/**
 * The panel logs in again with the current password right before this, so the
 * current password is checked in one place, under the same limit of attempts,
 * and no request computes two password hashes (10 ms of CPU on the free plan).
 */
admin.post('/password', async (c) => {
  const body = await readBody(c, ChangePasswordSchema);
  if (!body.ok) return body.response;
  const db = c.env.DB;
  const now = c.get('now');
  const current = await sha256Hex(getCookie(c, adminCookieName(c.env)) ?? '');
  const fresh = await db
    .prepare('SELECT 1 AS ok FROM admin_sessions WHERE token_hash = ?1 AND created_at > ?2')
    .bind(current, later(now, -PASSWORD_CHANGE_MS))
    .first();
  if (!fresh) return fail(c, 403, 'login_again');
  await db.batch([
    setSettingStatement(
      db,
      SETTING_KEYS.adminPassword,
      await hashPassword(body.value.newPassword),
      now,
    ),
    // Whoever else was logged in has to enter the new password.
    db.prepare('DELETE FROM admin_sessions WHERE token_hash <> ?1').bind(current),
    auditStatement(db, now, 'admin', 'admin.password_changed'),
  ]);
  return c.json({ ok: true });
});

// ---- Terminals ---------------------------------------------------------------------

admin.post('/pairing-codes', async (c) => {
  const db = c.env.DB;
  const now = c.get('now');
  const code = randomDigits(6);
  const expiresAt = later(now, PAIRING_CODE_MS);
  await db.batch([
    db.prepare('DELETE FROM pairing_codes WHERE expires_at < ?1').bind(later(now, -DAY_MS)),
    db
      .prepare(
        `INSERT INTO pairing_codes (code_hash, created_at, expires_at) VALUES (?1, ?2, ?3)
         ON CONFLICT(code_hash) DO UPDATE SET created_at = excluded.created_at,
           expires_at = excluded.expires_at, used_at = NULL, used_by_terminal_id = NULL`,
      )
      .bind(await pairingCodeHash(code), now, expiresAt),
    // Somebody guessing codes must not keep the coordinator from linking a computer.
    db.prepare("DELETE FROM login_attempts WHERE kind = 'pair'"),
    auditStatement(db, now, 'admin', 'pairing_code.created', { expiresAt }),
  ]);
  return c.json({ code, expiresAt });
});

admin.get('/terminals', async (c) => {
  const db = c.env.DB;
  const now = c.get('now');
  const [result, ...window] = await db.batch([
    db.prepare(`SELECT ${TERMINAL_COLUMNS} FROM terminals ORDER BY length(short_code), short_code`),
    ...contactWindowStatements(db, now),
  ]);
  const contact = contactFrom(window, now);
  return c.json({
    terminals: rowsOf<TerminalRow>(result).map((row) => adminTerminal(row, contact)),
    serverTime: now,
  });
});

admin.patch('/terminals/:id', async (c) => {
  const body = await readBody(c, TerminalUpdateSchema);
  if (!body.ok) return body.response;
  const db = c.env.DB;
  const now = c.get('now');
  const id = c.req.param('id');
  const row = await db
    .prepare(`SELECT ${TERMINAL_COLUMNS} FROM terminals WHERE id = ?1`)
    .bind(id)
    .first<TerminalRow>();
  if (!row) return fail(c, 404, 'unknown_terminal');
  const name = body.value.name === undefined ? row.name : validateTerminalName(body.value.name);
  const active = row.active === 1 && body.value.active !== false;
  const [, updated] = await db.batch([
    bumpSeq(db),
    // Removing a terminal revokes its token at once (authentication requires active = 1)
    // and for good: nothing sets `active` back to 1.
    db
      .prepare(
        `UPDATE terminals SET name = ?1, active = ?2,
                deactivated_at = CASE WHEN ?2 = 1 THEN NULL ELSE COALESCE(deactivated_at, ?3) END
         WHERE id = ?4 RETURNING ${TERMINAL_COLUMNS}`,
      )
      .bind(name, active ? 1 : 0, now, id),
    bumpConfigSeq(db),
    auditStatement(db, now, 'admin', 'terminal.updated', {
      terminalId: id,
      shortCode: row.short_code,
      name: { from: row.name, to: name },
      active: { from: row.active === 1, to: active },
    }),
  ]);
  return c.json({ terminal: adminTerminal(rowsOf<TerminalRow>(updated)[0] as TerminalRow) });
});

// ---- Price tiers --------------------------------------------------------------------

admin.get('/tiers', async (c) => {
  const result = await c.env.DB.prepare(
    'SELECT * FROM price_tiers ORDER BY sort_order, code',
  ).all<TierRow>();
  return c.json({ tiers: result.results.map(tierFromRow) });
});

admin.post('/tiers', async (c) => {
  const body = await readBody(c, TierCreateSchema);
  if (!body.ok) return body.response;
  const db = c.env.DB;
  const now = c.get('now');
  const existing = await db
    .prepare('SELECT code, sort_order FROM price_tiers')
    .all<{ code: string; sort_order: number }>();
  // Rows are never deleted, so "highest + 1" never gives a code that was used before.
  const code = nextTierCode(existing.results.map((row) => row.code));
  const sortOrder = existing.results.reduce((max, row) => Math.max(max, row.sort_order), 0) + 1;
  const label = validateTierLabel(body.value.label ?? '', body.value.priceCents);
  const id = `tier-${code.toLowerCase()}`;
  const [, inserted] = await db.batch([
    bumpSeq(db),
    // A code is unique in the table: two people creating at once cannot get the same one.
    db
      .prepare(
        `INSERT INTO price_tiers (id, code, label, price_cents, color_key, active, sort_order,
                                  is_example, created_at, updated_at, server_seq)
         VALUES (?1, ?2, ?3, ?4, ?5, 1, ?6, 0, ?7, ?7, ${SEQ}) RETURNING *`,
      )
      .bind(id, code, label, body.value.priceCents, body.value.colorKey, sortOrder, now),
    bumpConfigSeq(db),
    auditStatement(db, now, 'admin', 'tier.created', {
      code,
      label,
      priceCents: body.value.priceCents,
      colorKey: body.value.colorKey,
    }),
  ]);
  return c.json({ tier: tierFromRow(rowsOf<TierRow>(inserted)[0] as TierRow) }, 201);
});

admin.patch('/tiers/:id', async (c) => {
  const body = await readBody(c, TierUpdateSchema);
  if (!body.ok) return body.response;
  const db = c.env.DB;
  const now = c.get('now');
  const id = c.req.param('id');
  const row = await db.prepare('SELECT * FROM price_tiers WHERE id = ?1').bind(id).first<TierRow>();
  if (!row) return fail(c, 404, 'unknown_tier');
  const priceCents = body.value.priceCents ?? row.price_cents;
  // A label that was just the price follows the price; a written one is kept.
  const wasDefault = row.label === defaultTierLabel(row.price_cents);
  const label = validateTierLabel(body.value.label ?? (wasDefault ? '' : row.label), priceCents);
  const colorKey = body.value.colorKey ?? row.color_key;
  const active = body.value.active ?? row.active === 1;
  const [, updated] = await db.batch([
    bumpSeq(db),
    // The code never changes: printed tags keep working.
    db
      .prepare(
        `UPDATE price_tiers SET label = ?1, price_cents = ?2, color_key = ?3, active = ?4,
                is_example = 0, updated_at = ?5, server_seq = ${SEQ}
         WHERE id = ?6 RETURNING *`,
      )
      .bind(label, priceCents, colorKey, active ? 1 : 0, now, id),
    bumpConfigSeq(db),
    auditStatement(db, now, 'admin', 'tier.updated', {
      code: row.code,
      label: { from: row.label, to: label },
      priceCents: { from: row.price_cents, to: priceCents },
      colorKey: { from: row.color_key, to: colorKey },
      active: { from: row.active === 1, to: active },
    }),
  ]);
  return c.json({ tier: tierFromRow(rowsOf<TierRow>(updated)[0] as TierRow) });
});

// ---- Settings ---------------------------------------------------------------------

admin.get('/settings', async (c) => {
  const config = configFrom(await c.env.DB.batch(configStatements(c.env.DB)));
  return c.json({ settings: config.settings });
});

admin.put('/settings', async (c) => {
  const body = await readBody(c, SettingsUpdateSchema);
  if (!body.ok) return body.response;
  const db = c.env.DB;
  const now = c.get('now');
  const changed: string[] = [];
  const statements: D1Statement[] = [bumpSeq(db)];
  if (body.value.pin !== undefined) {
    statements.push(
      setSettingStatement(
        db,
        SETTING_KEYS.pinHash,
        await sha256Hex(PIN_SALT + body.value.pin),
        now,
      ),
    );
    changed.push('pin');
  }
  if (body.value.storeName !== undefined) {
    statements.push(setSettingStatement(db, SETTING_KEYS.storeName, body.value.storeName, now));
    changed.push('storeName');
  }
  if (body.value.contacts !== undefined) {
    statements.push(
      setSettingStatement(db, SETTING_KEYS.contacts, JSON.stringify(body.value.contacts), now),
    );
    changed.push('contacts');
  }
  if (body.value.support !== undefined) {
    statements.push(
      setSettingStatement(db, SETTING_KEYS.support, JSON.stringify(body.value.support), now),
    );
    changed.push('support');
  }
  if (body.value.tagWidthMm !== undefined || body.value.tagHeightMm !== undefined) {
    const current = configFrom(await db.batch(configStatements(db))).settings;
    statements.push(
      setSettingStatement(
        db,
        SETTING_KEYS.tagSize,
        JSON.stringify({
          widthMm: body.value.tagWidthMm ?? current.tagWidthMm,
          heightMm: body.value.tagHeightMm ?? current.tagHeightMm,
        }),
        now,
      ),
    );
    changed.push('tagSize');
  }
  if (changed.length > 0) {
    // The PIN itself is never written to the log.
    statements.push(
      bumpConfigSeq(db),
      auditStatement(db, now, 'admin', 'settings.updated', { changed }),
    );
    await db.batch(statements);
  }
  const config = configFrom(await db.batch(configStatements(db)));
  return c.json({ settings: config.settings });
});

// ---- Reports ----------------------------------------------------------------------

async function withSummaries(
  db: D1Like,
  todayId: string,
  rows: readonly DayRow[],
): Promise<DayWithSummary[]> {
  if (rows.length === 0) return [];
  const openings = await openingsStatement(
    db,
    JSON.stringify(rows.map((row) => row.id)),
  ).all<OpeningRow>();
  const summaries = await daySummaries(db, rows, todayId);
  return rows.map((row) => ({
    day: dayFromRow(row, openings.results),
    summary: summaries.get(row.id) as DaySummary,
  }));
}

admin.get('/today', async (c) => {
  const db = c.env.DB;
  const now = c.get('now');
  const todayId = cashDayIdFor(now);
  const [dayRows, terminalRows, ...window] = await db.batch([
    db
      .prepare('SELECT * FROM cash_days WHERE id = ?1 OR closed_at IS NULL ORDER BY day_key')
      .bind(todayId),
    db.prepare(`SELECT ${TERMINAL_COLUMNS} FROM terminals ORDER BY length(short_code), short_code`),
    ...contactWindowStatements(db, now),
  ]);
  const contact = contactFrom(window, now);
  const all = await withSummaries(db, todayId, rowsOf<DayRow>(dayRows));
  const response: TodayResponse = {
    serverTime: now,
    todayId,
    today: all.find((entry) => entry.day.id === todayId) ?? null,
    forgotten: all.filter((entry) => entry.day.id < todayId),
    terminals: rowsOf<TerminalRow>(terminalRows).map((row) => statusFromRow(row, null, contact)),
  };
  return c.json(response);
});

admin.get('/month', async (c) => {
  const month = c.req.query('month') ?? '';
  if (!isMonthKey(month)) return fail(c, 400, 'invalid', { detail: 'month' });
  const db = c.env.DB;
  const todayId = cashDayIdFor(c.get('now'));
  const inMonth = 'day_key >= ?1 AND day_key <= ?2';
  const range = (key: string): [string, string] => [`${key}-01`, `${key}-31`];
  const previous = previousMonth(month);
  const [current, before, name] = await db.batch([
    db.prepare(`SELECT * FROM cash_days WHERE ${inMonth} ORDER BY day_key`).bind(...range(month)),
    // Only the total of the previous month is shown: the database reads it out of the summaries.
    db
      .prepare(
        `SELECT id, closed_at, json_extract(closing_summary, '$.grossCents') AS gross_cents
         FROM cash_days WHERE ${inMonth} ORDER BY day_key`,
      )
      .bind(...range(previous)),
    db.prepare('SELECT key, value FROM settings WHERE key = ?1').bind(SETTING_KEYS.storeName),
  ]);
  const { storeName } = sharedSettings(rowsOf<SettingRow>(name));
  const rows = rowsOf<DayRow>(current);
  const rowsBefore = rowsOf<Pick<DayRow, 'id' | 'closed_at'> & { gross_cents: number | null }>(
    before,
  );

  // The report reads the summaries written at the closing. Days that lack one
  // (forgotten open, a late sale) are computed in lots, apart from the report;
  // each lot is kept, so the panel only has to ask again.
  const missingBefore = rowsBefore.filter((row) => row.gross_cents === null);
  const stale = [...rows.filter((row) => row.closing_summary === null), ...missingBefore]
    .filter((row) => keepsSummary(row, todayId))
    .map((row) => row.id);
  if (stale.length > 0) {
    const lot = stale.slice(0, SUMMARIES_PER_REQUEST);
    await missingSummaries(db, lot, todayId);
    return c.json({ preparing: stale.length - lot.length } satisfies MonthPreparing);
  }

  // Today, still open, is the only day added up here.
  const openBefore = await missingSummaries(
    db,
    missingBefore.map((row) => row.id),
    todayId,
  );
  const days = await withSummaries(db, todayId, rows);
  const response: MonthResponse = {
    serverTime: c.get('now'),
    report: buildMonthReport(
      month,
      days,
      rowsBefore.length === 0
        ? null
        : rowsBefore.reduce(
            (total, row) => total + (row.gross_cents ?? openBefore.get(row.id)?.grossCents ?? 0),
            0,
          ),
      storeName,
    ),
    days,
  };
  return c.json(response);
});

/** One day: the day screen of the panel and one piece of a full backup. The sales come apart. */
admin.get('/days/:id', async (c) => {
  const id = c.req.param('id');
  if (!isCashDayId(id)) return fail(c, 400, 'invalid', { detail: 'day id' });
  const db = c.env.DB;
  const row = await db.prepare('SELECT * FROM cash_days WHERE id = ?1').bind(id).first<DayRow>();
  if (!row) return fail(c, 404, 'unknown_day');
  const ids = JSON.stringify([id]);
  const results = await db.batch([
    openingsStatement(db, ids),
    participantsStatement(db, row),
    db
      .prepare('SELECT * FROM cash_movements WHERE cash_day_id = ?1 ORDER BY created_at, id')
      .bind(id),
  ]);
  const response: DayHeadResponse = {
    serverTime: c.get('now'),
    day: dayFromRow(row, rowsOf<OpeningRow>(results[0])),
    summary: (await daySummaries(db, [row], cashDayIdFor(c.get('now')))).get(id) as DaySummary,
    terminals: statusesFrom(results[1], row),
    movements: rowsOf<MovementRow>(results[2]).map(movementFromRow),
  };
  return c.json(response);
});

/** `afterAt` and `afterId`: the last sale of the page before. */
admin.get('/days/:id/sales', async (c) => {
  const id = c.req.param('id');
  if (!isCashDayId(id)) return fail(c, 400, 'invalid', { detail: 'day id' });
  const afterId = c.req.query('afterId');
  const createdAt = c.req.query('afterAt');
  const after =
    afterId === undefined || createdAt === undefined ? null : { id: afterId, createdAt };
  const response: SalesPageResponse = await salesPage(c.env.DB, id, after, SALES_PER_PAGE);
  return c.json(response);
});

// ---- Backup and audit -----------------------------------------------------------------

/**
 * The index of a full copy. Secrets stay on the server: no token hashes, no
 * password hash, no sessions. The panel then fetches each day and saves one file.
 */
admin.get('/backup', async (c) => {
  const db = c.env.DB;
  const results = await db.batch([
    ...configStatements(db),
    db.prepare('SELECT * FROM cash_days ORDER BY day_key'),
    db.prepare(
      `SELECT o.cash_day_id, o.terminal_id, t.short_code AS terminal_code, o.opened_by,
              o.opened_at, o.opening_float_cents
       FROM cash_day_openings o JOIN terminals t ON t.id = o.terminal_id
       ORDER BY o.received_at, o.op_id`,
    ),
  ]);
  const config = configFrom(results);
  const { pinHash: _pinHash, ...settings } = config.settings;
  const response: BackupIndexResponse = {
    app: 'caixa-bazar',
    kind: 'server',
    environment: c.env.ENVIRONMENT,
    exportedAt: c.get('now'),
    tiers: config.tiers,
    terminals: config.terminalRows.map((row) => adminTerminal(row)),
    settings,
    days: daysFrom(rowsOf<DayRow>(results[3]), rowsOf<OpeningRow>(results[4])),
  };
  await auditStatement(db, c.get('now'), 'admin', 'backup.exported').run();
  return c.json(response);
});

admin.get('/audit', async (c) => {
  const before = Number(c.req.query('before') ?? String(Number.MAX_SAFE_INTEGER));
  const limit = Math.min(
    200,
    Math.max(1, Math.trunc(Number(c.req.query('limit') ?? '100')) || 100),
  );
  if (!Number.isInteger(before)) return fail(c, 400, 'invalid', { detail: 'before' });
  const result = await c.env.DB.prepare(
    'SELECT id, at, actor, action, detail FROM audit_log WHERE id < ?1 ORDER BY id DESC LIMIT ?2',
  )
    .bind(before, limit)
    .all<{ id: number; at: string; actor: string; action: string; detail: string }>();
  const entries: AuditEntry[] = result.results.map((row) => {
    let detail: unknown = row.detail;
    try {
      detail = JSON.parse(row.detail);
    } catch {
      // keep the text
    }
    return { ...row, detail };
  });
  return c.json({
    entries,
    nextBefore: entries.length === limit ? (entries[entries.length - 1] as AuditEntry).id : null,
  });
});

export type { SettingRow };
