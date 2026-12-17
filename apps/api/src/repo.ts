// Queries shared by more than one route.
import {
  emptyTerminalTotals,
  summaryFromTotals,
  type ClosingCounts,
  type DaySummary,
  type LateTotals,
  type TerminalTotals,
} from '@charity-bazaar-pos/domain/closing';
import {
  DEFAULT_CONTACTS,
  DEFAULT_STORE_NAME,
  DEFAULT_TAG_SIZE,
  CONTACT_WINDOW_MS,
  type SaleBundle,
  type ServerCashDay,
  type SharedSettings,
  type TerminalStatus,
} from '@charity-bazaar-pos/domain/sync';
import { EMPTY_SUPPORT } from '@charity-bazaar-pos/domain/support';
import type {
  CashDay,
  CashMovementType,
  PaymentMethod,
  PriceTier,
  Terminal,
} from '@charity-bazaar-pos/domain/types';
import { SEQ, rowsOf, type D1Like, type D1Result, type D1Statement } from './d1';
import {
  TERMINAL_COLUMNS,
  dayFromRow,
  itemFromRow,
  paymentFromRow,
  saleFromRow,
  statusFromRow,
  terminalFromRow,
  tierFromRow,
  type DayRow,
  type ItemRow,
  type OpeningRow,
  type PaymentRow,
  type SaleRow,
  type ContactWindow,
  type TerminalRow,
  type TierRow,
} from './rows';

export async function readMeta(db: D1Like): Promise<{ seq: number; configSeq: number }> {
  const result = await db.prepare('SELECT key, value FROM meta').all<MetaRow>();
  return metaFrom(result.results);
}

export interface MetaRow {
  key: string;
  value: number;
}

export function metaFrom(rows: readonly MetaRow[]): { seq: number; configSeq: number } {
  const valueOf = (key: string): number => rows.find((row) => row.key === key)?.value ?? 0;
  return { seq: valueOf('seq'), configSeq: valueOf('config_seq') };
}

// ---- Contact of the terminals ---------------------------------------------------

/**
 * Somebody is looking at how the terminals stand (closing screen, panel): open
 * the contact window, or keep it open. While it is open the terminals write
 * their contact (auth.ts); outside it a sync cycle with nothing new writes
 * nothing. At most one row a minute while somebody keeps looking, two when it opens.
 * Read the answer with `contactFrom`.
 */
export function contactWindowStatements(db: D1Like, now: string): D1Statement[] {
  const nowMs = Date.parse(now);
  return [
    db
      .prepare(
        `UPDATE meta SET value = ?1
         WHERE key = 'contact_since' AND (SELECT value FROM meta WHERE key = 'contact_until') < ?1`,
      )
      .bind(nowMs),
    db
      .prepare("UPDATE meta SET value = ?1 WHERE key = 'contact_until' AND value < ?2")
      .bind(nowMs + CONTACT_WINDOW_MS, nowMs + CONTACT_WINDOW_MS / 2),
    db.prepare("SELECT value FROM meta WHERE key = 'contact_since'"),
  ];
}

/** `results` are the answers to `contactWindowStatements`, in order. */
export function contactFrom(
  results: readonly (D1Result | undefined)[],
  now: string,
): ContactWindow {
  const since = rowsOf<{ value: number }>(results[2])[0]?.value ?? 0;
  return { openedAt: since > 0 ? new Date(since).toISOString() : null, now };
}

/** Whoever is asking is in contact right now, whatever the row says. */
export function callerInContact(
  row: TerminalRow,
  caller: TerminalRow | null,
  now: string,
): TerminalRow {
  return caller?.id === row.id ? { ...row, last_seen_at: now } : row;
}

// ---- Settings ------------------------------------------------------------------

export const SETTING_KEYS = {
  pinHash: 'pin_hash',
  storeName: 'store_name',
  contacts: 'contacts',
  tagSize: 'tag_size',
  support: 'support',
  /** Secret: never selected by the queries below and never part of a backup. */
  adminPassword: 'admin_password',
} as const;

const SHARED_KEYS = [
  SETTING_KEYS.pinHash,
  SETTING_KEYS.storeName,
  SETTING_KEYS.contacts,
  SETTING_KEYS.tagSize,
  SETTING_KEYS.support,
]
  .map((key) => `'${key}'`)
  .join(', ');

export interface SettingRow {
  key: string;
  value: string;
}

function parseJson<T>(text: string | undefined, fallback: T): T {
  if (text === undefined) return fallback;
  try {
    return { ...fallback, ...(JSON.parse(text) as Partial<T>) };
  } catch {
    return fallback;
  }
}

export function sharedSettings(rows: readonly SettingRow[]): SharedSettings {
  const valueOf = (key: string): string | undefined => rows.find((row) => row.key === key)?.value;
  const tag = parseJson(valueOf(SETTING_KEYS.tagSize), DEFAULT_TAG_SIZE);
  return {
    pinHash: valueOf(SETTING_KEYS.pinHash) ?? '',
    storeName: valueOf(SETTING_KEYS.storeName) || DEFAULT_STORE_NAME,
    contacts: parseJson(valueOf(SETTING_KEYS.contacts), DEFAULT_CONTACTS),
    tagWidthMm: tag.widthMm,
    tagHeightMm: tag.heightMm,
    support: parseJson(valueOf(SETTING_KEYS.support), EMPTY_SUPPORT),
  };
}

export function setSettingStatement(
  db: D1Like,
  key: string,
  value: string,
  now: string,
): D1Statement {
  return db
    .prepare(
      `INSERT INTO settings (key, value, updated_at) VALUES (?1, ?2, ?3)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    )
    .bind(key, value, now);
}

// ---- Configuration (tiers, terminals, settings) -----------------------------------

export interface ServerConfig {
  tiers: PriceTier[];
  terminalRows: TerminalRow[];
  terminals: Terminal[];
  settings: SharedSettings;
}

/** Three statements, to be put in a batch; read the answer with `configFrom`. */
export function configStatements(db: D1Like): D1Statement[] {
  return [
    db.prepare('SELECT * FROM price_tiers ORDER BY sort_order, code'),
    db.prepare(`SELECT ${TERMINAL_COLUMNS} FROM terminals ORDER BY length(short_code), short_code`),
    db.prepare(`SELECT key, value FROM settings WHERE key IN (${SHARED_KEYS})`),
  ];
}

export function configFrom(results: readonly D1Result[], offset = 0): ServerConfig {
  const terminalRows = rowsOf<TerminalRow>(results[offset + 1]);
  return {
    tiers: rowsOf<TierRow>(results[offset]).map(tierFromRow),
    terminalRows,
    terminals: terminalRows.map(terminalFromRow),
    settings: sharedSettings(rowsOf<SettingRow>(results[offset + 2])),
  };
}

// ---- Cash days ------------------------------------------------------------------

/** `ids` is a JSON array of cash day ids. */
export function openingsStatement(db: D1Like, ids: string): D1Statement {
  return db
    .prepare(
      `SELECT o.cash_day_id, o.terminal_id, t.short_code AS terminal_code, o.opened_by,
              o.opened_at, o.opening_float_cents
       FROM cash_day_openings o JOIN terminals t ON t.id = o.terminal_id
       WHERE o.cash_day_id IN (SELECT value FROM json_each(?1))
       ORDER BY o.received_at, o.op_id`,
    )
    .bind(ids);
}

/**
 * Terminals that matter to a day. Every active one, because a computer without
 * internet since before the opening may be selling; and one that was removed
 * during the day while it still had something to send.
 */
export function participantsStatement(db: D1Like, day: Pick<DayRow, 'received_at'>): D1Statement {
  return db
    .prepare(
      `SELECT ${TERMINAL_COLUMNS} FROM terminals
       WHERE active = 1 OR (pending_count > 0 AND last_seen_at >= ?1)
       ORDER BY length(short_code), short_code`,
    )
    .bind(day.received_at);
}

/** Same as participantsStatement, by the day's id: goes in the same trip that reads the day. */
export function participantsOfDayStatement(db: D1Like, dayId: string): D1Statement {
  return db
    .prepare(
      `SELECT ${TERMINAL_COLUMNS} FROM terminals
       WHERE active = 1
          OR (pending_count > 0
              AND last_seen_at >= (SELECT received_at FROM cash_days WHERE id = ?1))
       ORDER BY length(short_code), short_code`,
    )
    .bind(dayId);
}

export function statusesFrom(
  result: D1Result | undefined,
  day: Pick<DayRow, 'received_at'>,
  contact: ContactWindow | null = null,
  caller: TerminalRow | null = null,
): TerminalStatus[] {
  return rowsOf<TerminalRow>(result).map((row) =>
    statusFromRow(
      contact ? callerInContact(row, caller, contact.now) : row,
      day.received_at,
      contact,
    ),
  );
}

interface SaleTotalsRow {
  cash_day_id: string;
  terminal_id: string;
  terminal_code: string;
  sales_count: number;
  items_count: number;
  gross_cents: number;
  cancelled_count: number;
  cancelled_cents: number;
  late_count: number;
  late_cents: number;
  late_cancelled: number;
}

interface PaymentTotalsRow {
  cash_day_id: string;
  terminal_id: string;
  method: PaymentMethod;
  amount_cents: number;
  change_cents: number;
}

interface MovementTotalsRow {
  cash_day_id: string;
  terminal_id: string;
  terminal_code: string;
  type: CashMovementType;
  movements_count: number;
  amount_cents: number;
  late_count: number;
}

export interface TotalsRows {
  sales: SaleTotalsRow[];
  payments: PaymentTotalsRow[];
  movements: MovementTotalsRow[];
}

/**
 * The totals of the given days (`ids` is a JSON array), added up by the
 * database: a few lines per terminal come back, with 10 sales or with 1,000.
 * Adding here would cost processing time of the request (10 ms on the free plan).
 */
export function totalsStatements(db: D1Like, ids: string): D1Statement[] {
  const inDays = 'IN (SELECT value FROM json_each(?1))';
  const sumIf = (condition: string, value: string): string =>
    `SUM(CASE WHEN ${condition} THEN ${value} ELSE 0 END)`;
  const completed = "status = 'completed'";
  const cancelled = "status = 'cancelled'";
  return [
    db
      .prepare(
        `SELECT cash_day_id, terminal_id, terminal_code,
                ${sumIf(completed, '1')} AS sales_count,
                ${sumIf(completed, 'item_count')} AS items_count,
                ${sumIf(completed, 'total_cents')} AS gross_cents,
                ${sumIf(cancelled, '1')} AS cancelled_count,
                ${sumIf(cancelled, 'total_cents')} AS cancelled_cents,
                ${sumIf(`${completed} AND late_after_close = 1`, '1')} AS late_count,
                ${sumIf(`${completed} AND late_after_close = 1`, 'total_cents')} AS late_cents,
                ${sumIf(`${cancelled} AND late_after_close = 1`, '1')} AS late_cancelled
         FROM sales WHERE cash_day_id ${inDays}
         GROUP BY cash_day_id, terminal_id, terminal_code`,
      )
      .bind(ids),
    db
      .prepare(
        `SELECT s.cash_day_id, s.terminal_id, p.method, SUM(p.amount_cents) AS amount_cents,
                SUM(COALESCE(p.change_cents, 0)) AS change_cents
         FROM sales s JOIN payments p ON p.sale_id = s.id
         WHERE s.cash_day_id ${inDays} AND s.status = 'completed'
         GROUP BY s.cash_day_id, s.terminal_id, p.method`,
      )
      .bind(ids),
    db
      .prepare(
        `SELECT cash_day_id, terminal_id, terminal_code, type, COUNT(*) AS movements_count,
                SUM(amount_cents) AS amount_cents, SUM(late_after_close) AS late_count
         FROM cash_movements WHERE cash_day_id ${inDays}
         GROUP BY cash_day_id, terminal_id, terminal_code, type`,
      )
      .bind(ids),
  ];
}

export function totalsFrom(results: readonly D1Result[], offset = 0): TotalsRows {
  return {
    sales: rowsOf<SaleTotalsRow>(results[offset]),
    payments: rowsOf<PaymentTotalsRow>(results[offset + 1]),
    movements: rowsOf<MovementTotalsRow>(results[offset + 2]),
  };
}

/** Sales of a day with their items and payments, oldest first, one page after the given sale. */
export async function salesPage(
  db: D1Like,
  dayId: string,
  after: { createdAt: string; id: string } | null,
  size: number,
): Promise<{ sales: SaleBundle[]; hasMore: boolean }> {
  const page = (columns: string, limit: number): string =>
    `SELECT ${columns} FROM sales WHERE cash_day_id = ?1 AND (created_at, id) > (?2, ?3)
     ORDER BY created_at, id LIMIT ${limit}`;
  const bound = (sql: string): D1Statement =>
    db.prepare(sql).bind(dayId, after?.createdAt ?? '', after?.id ?? '');
  const [sales, items, payments] = await db.batch([
    bound(page('*', size + 1)),
    bound(
      `SELECT * FROM sale_items WHERE sale_id IN (${page('id', size)}) ORDER BY sale_id, position`,
    ),
    bound(
      `SELECT * FROM payments WHERE sale_id IN (${page('id', size)}) ORDER BY sale_id, position`,
    ),
  ]);
  const rows = rowsOf<SaleRow>(sales);
  return {
    sales: bundlesFrom({
      sales: rows.slice(0, size),
      items: rowsOf<ItemRow>(items),
      payments: rowsOf<PaymentRow>(payments),
    }),
    hasMore: rows.length > size,
  };
}

/** The consolidated summary; the rules of the closing are the ones the terminals use. */
export function summarize(day: CashDay, rows: TotalsRows, counts?: ClosingCounts): DaySummary {
  const perTerminal = new Map<string, TerminalTotals>();
  const totalsOf = (row: { terminal_id: string; terminal_code: string }): TerminalTotals => {
    let totals = perTerminal.get(row.terminal_id);
    if (!totals) {
      totals = emptyTerminalTotals(row.terminal_id, row.terminal_code);
      perTerminal.set(row.terminal_id, totals);
    }
    return totals;
  };
  const late: LateTotals = { salesCount: 0, grossCents: 0, cancelledCount: 0, movementsCount: 0 };

  for (const row of rows.sales) {
    if (row.cash_day_id !== day.id) continue;
    const totals = totalsOf(row);
    totals.salesCount += row.sales_count;
    totals.itemsCount += row.items_count;
    totals.grossCents += row.gross_cents;
    totals.cancelledCount += row.cancelled_count;
    totals.cancelledCents += row.cancelled_cents;
    late.salesCount += row.late_count;
    late.grossCents += row.late_cents;
    late.cancelledCount += row.late_cancelled;
  }
  for (const row of rows.payments) {
    // A payment only exists with its sale, so the terminal is already there.
    const totals = perTerminal.get(row.terminal_id);
    if (row.cash_day_id !== day.id || !totals) continue;
    totals.byMethod[row.method] += row.amount_cents;
    totals.changeGivenCents += row.change_cents;
  }
  for (const row of rows.movements) {
    if (row.cash_day_id !== day.id) continue;
    const totals = totalsOf(row);
    if (row.type === 'withdrawal') {
      totals.withdrawalsCount += row.movements_count;
      totals.withdrawalsCents += row.amount_cents;
    } else {
      totals.depositsCount += row.movements_count;
      totals.depositsCents += row.amount_cents;
    }
    late.movementsCount += row.late_count;
  }
  return summaryFromTotals(day, [...perTerminal.values()], late, counts);
}

/** Days without a stored summary are computed again in lots of this size, one lot per request. */
export const SUMMARIES_PER_REQUEST = 5;

/**
 * Is the summary of this day worth keeping? Yes when it was closed or when it
 * was forgotten open; today's changes with every sale.
 */
export function keepsSummary(row: Pick<DayRow, 'id' | 'closed_at'>, todayId: string): boolean {
  return row.closed_at !== null || row.id < todayId;
}

/**
 * Summary of each day. It is written in `closing_summary` at the closing; a
 * sale, movement or cancellation that arrives later erases it (sync.ts) and it
 * is computed and kept again here, only for the days that lack it.
 */
export async function daySummaries(
  db: D1Like,
  rows: readonly DayRow[],
  todayId: string,
): Promise<Map<string, DaySummary>> {
  const summaries = new Map<string, DaySummary>();
  const missing: DayRow[] = [];
  for (const row of rows) {
    if (row.closing_summary !== null) {
      try {
        summaries.set(row.id, JSON.parse(row.closing_summary) as DaySummary);
        continue;
      } catch {
        // fall through and compute it again
      }
    }
    missing.push(row);
  }
  if (missing.length === 0) return summaries;

  const results = await db.batch([
    db.prepare("SELECT value FROM meta WHERE key = 'seq'"),
    ...totalsStatements(db, JSON.stringify(missing.map((row) => row.id))),
  ]);
  const seq = rowsOf<{ value: number }>(results[0])[0]?.value ?? 0;
  const totals = totalsFrom(results, 1);
  const keep: D1Statement[] = [];
  for (const row of missing) {
    const summary = summarize(dayFromRow(row), totals);
    summaries.set(row.id, summary);
    if (keepsSummary(row, todayId)) {
      // Kept only if nothing was written since the totals were read, and only for
      // the state of the day they were computed for (open or closed).
      keep.push(
        db
          .prepare(
            `UPDATE cash_days SET closing_summary = ?1
             WHERE id = ?2 AND closed_at IS ?3 AND ${SEQ} = ?4`,
          )
          .bind(JSON.stringify(summary), row.id, row.closed_at, seq),
      );
    }
  }
  if (keep.length > 0) await db.batch(keep);
  return summaries;
}

/** Computes the summaries of the given days that have none, and keeps them. */
export async function missingSummaries(
  db: D1Like,
  ids: readonly string[],
  todayId: string,
): Promise<Map<string, DaySummary>> {
  if (ids.length === 0) return new Map();
  const rows = await db
    .prepare(
      `SELECT * FROM cash_days
       WHERE closing_summary IS NULL AND id IN (SELECT value FROM json_each(?1))`,
    )
    .bind(JSON.stringify(ids))
    .all<DayRow>();
  return daySummaries(db, rows.results, todayId);
}

export function bundlesFrom(records: {
  sales: readonly SaleRow[];
  items: readonly ItemRow[];
  payments: readonly PaymentRow[];
}): SaleBundle[] {
  const items = new Map<string, ItemRow[]>();
  for (const row of records.items) {
    const list = items.get(row.sale_id);
    if (list) list.push(row);
    else items.set(row.sale_id, [row]);
  }
  const payments = new Map<string, PaymentRow[]>();
  for (const row of records.payments) {
    const list = payments.get(row.sale_id);
    if (list) list.push(row);
    else payments.set(row.sale_id, [row]);
  }
  return records.sales.map((row) => ({
    sale: saleFromRow(row),
    items: (items.get(row.id) ?? []).map(itemFromRow),
    payments: (payments.get(row.id) ?? []).map(paymentFromRow),
  }));
}

export function daysFrom(
  rows: readonly DayRow[],
  openings: readonly OpeningRow[],
): ServerCashDay[] {
  return rows.map((row) => dayFromRow(row, openings));
}
