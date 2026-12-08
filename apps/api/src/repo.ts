// Queries shared by more than one route.
import { summarizeDay, type ClosingCounts, type DaySummary } from '@caixa/domain/closing';
import {
  DEFAULT_CONTACTS,
  DEFAULT_TAG_SIZE,
  type SaleBundle,
  type ServerCashDay,
  type SharedSettings,
  type TerminalStatus,
} from '@caixa/domain/sync';
import type { CashDay, Payment, PriceTier, Terminal } from '@caixa/domain/types';
import { SEQ, rowsOf, type D1Like, type D1Result, type D1Statement } from './d1';
import {
  TERMINAL_COLUMNS,
  dayFromRow,
  itemFromRow,
  movementFromRow,
  paymentFromRow,
  saleFromRow,
  statusFromRow,
  terminalFromRow,
  tierFromRow,
  type DayRow,
  type ItemRow,
  type MovementRow,
  type OpeningRow,
  type PaymentRow,
  type SaleRow,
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

// ---- Settings ------------------------------------------------------------------

export const SETTING_KEYS = {
  pinHash: 'pin_hash',
  contacts: 'contacts',
  tagSize: 'tag_size',
  /** Secret: never selected by the queries below and never part of a backup. */
  adminPassword: 'admin_password',
} as const;

const SHARED_KEYS = `'${SETTING_KEYS.pinHash}', '${SETTING_KEYS.contacts}', '${SETTING_KEYS.tagSize}'`;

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
    contacts: parseJson(valueOf(SETTING_KEYS.contacts), DEFAULT_CONTACTS),
    tagWidthMm: tag.widthMm,
    tagHeightMm: tag.heightMm,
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

export function statusesFrom(
  result: D1Result | undefined,
  day: Pick<DayRow, 'received_at'>,
): TerminalStatus[] {
  return rowsOf<TerminalRow>(result).map((row) => statusFromRow(row, day.received_at));
}

/** What the totals need of each sale: the rest would only cost reading time (10 ms of CPU per request). */
type SaleTotalsRow = Pick<
  SaleRow,
  | 'id'
  | 'cash_day_id'
  | 'terminal_id'
  | 'terminal_code'
  | 'total_cents'
  | 'item_count'
  | 'status'
  | 'late_after_close'
>;
type PaymentTotalsRow = Pick<PaymentRow, 'sale_id' | 'method' | 'amount_cents' | 'change_cents'>;

export interface DayRecords {
  sales: SaleTotalsRow[];
  payments: PaymentTotalsRow[];
  movements: MovementRow[];
}

/** Statements that read what the totals of the given days need (`ids` is a JSON array). */
export function recordStatements(db: D1Like, ids: string): D1Statement[] {
  const inDays = 'IN (SELECT value FROM json_each(?1))';
  return [
    db
      .prepare(
        `SELECT id, cash_day_id, terminal_id, terminal_code, total_cents, item_count, status,
                late_after_close
         FROM sales WHERE cash_day_id ${inDays} ORDER BY created_at, id`,
      )
      .bind(ids),
    db
      .prepare(
        `SELECT p.sale_id, p.method, p.amount_cents, p.change_cents
         FROM payments p JOIN sales s ON s.id = p.sale_id
         WHERE s.cash_day_id ${inDays} AND s.status = 'completed'`,
      )
      .bind(ids),
    db
      .prepare(`SELECT * FROM cash_movements WHERE cash_day_id ${inDays} ORDER BY created_at, id`)
      .bind(ids),
  ];
}

export function recordsFrom(results: readonly D1Result[], offset = 0): DayRecords {
  return {
    sales: rowsOf<SaleTotalsRow>(results[offset]),
    payments: rowsOf<PaymentTotalsRow>(results[offset + 1]),
    movements: rowsOf<MovementRow>(results[offset + 2]),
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

/** The consolidated summary, with the same function the terminals use. */
export function summarize(day: CashDay, records: DayRecords, counts?: ClosingCounts): DaySummary {
  const sales = records.sales
    .filter((row) => row.cash_day_id === day.id)
    .map((row) => saleFromRow(row as SaleRow));
  const ids = new Set(sales.map((sale) => sale.id));
  const payments: Payment[] = records.payments
    .filter((row) => ids.has(row.sale_id))
    .map((row) => ({
      ...paymentFromRow(row as PaymentRow),
      saleId: row.sale_id,
      createdAt: '',
      updatedAt: '',
      syncedAt: null,
    }));
  const movements = records.movements
    .filter((row) => row.cash_day_id === day.id)
    .map(movementFromRow);
  return counts === undefined
    ? summarizeDay(day, sales, payments, movements)
    : summarizeDay(day, sales, payments, movements, counts);
}

/**
 * Summary of each day. A closed day keeps its summary in `closing_summary`;
 * a late sale, movement or cancellation erases it (sync.ts) and it is
 * computed again here. Open days are always computed from the records.
 */
export async function daySummaries(
  db: D1Like,
  rows: readonly DayRow[],
): Promise<Map<string, DaySummary>> {
  const summaries = new Map<string, DaySummary>();
  const missing: DayRow[] = [];
  for (const row of rows) {
    if (row.closed_at !== null && row.closing_summary !== null) {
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

  const ids = JSON.stringify(missing.map((row) => row.id));
  const results = await db.batch([
    db.prepare("SELECT value FROM meta WHERE key = 'seq'"),
    ...recordStatements(db, ids),
  ]);
  const seq = rowsOf<{ value: number }>(results[0])[0]?.value ?? 0;
  const records = recordsFrom(results, 1);
  const cache: D1Statement[] = [];
  for (const row of missing) {
    const summary = summarize(dayFromRow(row), records);
    summaries.set(row.id, summary);
    if (row.closed_at !== null) {
      // Kept only if nothing was written since the records were read.
      cache.push(
        db
          .prepare(
            `UPDATE cash_days SET closing_summary = ?1
             WHERE id = ?2 AND closed_at IS NOT NULL AND ${SEQ} = ?3`,
          )
          .bind(JSON.stringify(summary), row.id, seq),
      );
    }
  }
  if (cache.length > 0) await db.batch(cache);
  return summaries;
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
