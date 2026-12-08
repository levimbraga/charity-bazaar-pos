// Queries shared by more than one route.
import { summarizeDay, type ClosingCounts, type DaySummary } from '@caixa/domain/closing';
import type {
  SaleBundle,
  ServerCashDay,
  SharedSettings,
  TagContacts,
  TerminalStatus,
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

/** Printed on the back of the tag. Editable in the admin panel. */
export const DEFAULT_CONTACTS: TagContacts = {
  whatsapp: '(11) 90000-0000',
  facebook: 'Seu Bazar',
  instagram: 'seu.bazar',
};
/** Size of the bazaar's current tag (docs/referencia/tag-atual.pdf). */
export const DEFAULT_TAG_SIZE = { widthMm: 49.8, heightMm: 84.9 };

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
 * Terminals that take part in a day: those that opened it and those in contact
 * since it was opened. An inactive terminal cannot send anything any more.
 */
export function participantsStatement(
  db: D1Like,
  day: Pick<DayRow, 'id' | 'received_at'>,
): D1Statement {
  return db
    .prepare(
      `SELECT ${TERMINAL_COLUMNS} FROM terminals
       WHERE active = 1
         AND (last_seen_at >= ?1
              OR id IN (SELECT terminal_id FROM cash_day_openings WHERE cash_day_id = ?2))
       ORDER BY length(short_code), short_code`,
    )
    .bind(day.received_at, day.id);
}

export function statusesFrom(result: D1Result | undefined): TerminalStatus[] {
  return rowsOf<TerminalRow>(result).map(statusFromRow);
}

export interface DayRecords {
  sales: SaleRow[];
  payments: PaymentRow[];
  movements: MovementRow[];
  items: ItemRow[];
}

/** Statements that read everything of the given days (`ids` is a JSON array). */
export function recordStatements(db: D1Like, ids: string, withItems: boolean): D1Statement[] {
  const inDays = 'IN (SELECT value FROM json_each(?1))';
  const statements = [
    db.prepare(`SELECT * FROM sales WHERE cash_day_id ${inDays} ORDER BY created_at, id`).bind(ids),
    db
      .prepare(
        `SELECT p.* FROM payments p JOIN sales s ON s.id = p.sale_id
         WHERE s.cash_day_id ${inDays} ORDER BY p.sale_id, p.position`,
      )
      .bind(ids),
    db
      .prepare(`SELECT * FROM cash_movements WHERE cash_day_id ${inDays} ORDER BY created_at, id`)
      .bind(ids),
  ];
  if (withItems) {
    statements.push(
      db
        .prepare(
          `SELECT i.* FROM sale_items i JOIN sales s ON s.id = i.sale_id
           WHERE s.cash_day_id ${inDays} ORDER BY i.sale_id, i.position`,
        )
        .bind(ids),
    );
  }
  return statements;
}

export function recordsFrom(results: readonly D1Result[], offset = 0): DayRecords {
  return {
    sales: rowsOf<SaleRow>(results[offset]),
    payments: rowsOf<PaymentRow>(results[offset + 1]),
    movements: rowsOf<MovementRow>(results[offset + 2]),
    items: rowsOf<ItemRow>(results[offset + 3]),
  };
}

/** The consolidated summary, with the same function the terminals use. */
export function summarize(
  day: CashDay,
  records: Pick<DayRecords, 'sales' | 'payments' | 'movements'>,
  counts?: ClosingCounts,
): DaySummary {
  const sales = records.sales.filter((row) => row.cash_day_id === day.id).map(saleFromRow);
  const ids = new Set(sales.map((sale) => sale.id));
  const payments: Payment[] = records.payments
    .filter((row) => ids.has(row.sale_id))
    .map((row) => ({
      ...paymentFromRow(row),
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
    ...recordStatements(db, ids, false),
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

export function bundlesFrom(records: DayRecords): SaleBundle[] {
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
