// Push (terminal -> server) and pull (server -> terminal).
import {
  addDays,
  cashDayIdFor,
  dayKeyOfCashDay,
  localDayKey,
  BAZAAR_TIME_ZONE,
} from '@charity-bazaar-pos/domain/dates';
import { PENDING_MAX, parsePushEnvelope, parseSyncOp } from '@charity-bazaar-pos/domain/schemas';
import {
  LATE_CANCEL_DAYS,
  LATE_RECORD_DAYS,
  NEXT_DAY_TOLERANCE_MS,
  PULL_MAX_ROWS,
  PULL_RECENT_DAYS,
  PUSH_MAX_BYTES,
  saleBundleProblems,
  sameSale,
  type OpResult,
  type PullConfig,
  type ClosedBefore,
  type PullResponse,
  type PushResponse,
  type RejectReason,
  type SyncOp,
  type WireMovement,
} from '@charity-bazaar-pos/domain/sync';
import type { Sale } from '@charity-bazaar-pos/domain/types';
import { Hono } from 'hono';
import { requireTerminal } from '../auth';
import { SEQ, bumpSeq, rowsOf, type D1Statement } from '../d1';
import type { AppEnv } from '../env';
import { fail, readJson } from '../http';
import {
  SUMMARIES_PER_REQUEST,
  bundlesFrom,
  configFrom,
  configStatements,
  daysFrom,
  missingSummaries,
} from '../repo';
import {
  movementFromRow,
  saleFromRow,
  terminalFromRow,
  type DayRow,
  type ItemRow,
  type MovementRow,
  type OpeningRow,
  type PaymentRow,
  type SaleRow,
  type TerminalRow,
} from '../rows';

/** A push that writes something also records the contact, at most this often. */
export const CONTACT_ON_SEND_MS = 5 * 60_000;

export const sync = new Hono<AppEnv>();
sync.use('*', requireTerminal);

const field = (name: string): string => `json_extract(j.value, '$.${name}')`;
const isClosed = (dayId: string): string =>
  `(SELECT d.closed_at IS NOT NULL FROM cash_days d WHERE d.id = ${dayId})`;

function opIdOf(raw: unknown): string {
  const id = (raw as { opId?: unknown } | null)?.opId;
  return typeof id === 'string' ? id.slice(0, 64) : '';
}

function sameMovement(stored: MovementRow, incoming: WireMovement): boolean {
  return (
    stored.cash_day_id === incoming.cashDayId &&
    stored.type === incoming.type &&
    stored.amount_cents === incoming.amountCents &&
    stored.reason === incoming.reason &&
    stored.created_at === incoming.createdAt
  );
}

function hasRepeatedPosition(rows: readonly { position: number }[]): boolean {
  return new Set(rows.map((row) => row.position)).size !== rows.length;
}

/**
 * Applies a batch of operations. Three database calls whatever the size:
 * the authentication, one read of what the operations refer to and one write
 * (a transaction). Everything is keyed by ids created on the terminal, so
 * sending the same batch twice changes nothing.
 */
sync.post('/push', async (c) => {
  const terminal = c.get('terminal') as TerminalRow;
  const now = c.get('now');
  const db = c.env.DB;

  const json = await readJson(c, PUSH_MAX_BYTES);
  if (!json.ok) return json.response;
  const envelope = parsePushEnvelope(json.value);
  if (!envelope.ok) return fail(c, 400, 'invalid', { detail: envelope.detail });

  const results: OpResult[] = [];
  const valid: { index: number; op: SyncOp }[] = [];
  envelope.value.ops.forEach((raw, index) => {
    const parsed = parseSyncOp(raw);
    if (parsed.ok) {
      valid.push({ index, op: parsed.value });
    } else {
      results[index] = {
        opId: opIdOf(raw),
        status: 'rejected',
        reason: 'invalid',
        detail: parsed.detail,
      };
    }
  });

  // What the operations refer to, as the server has it now.
  const dayIds = new Set<string>();
  const saleIds = new Set<string>();
  const movementIds = new Set<string>();
  for (const { op } of valid) {
    if (op.type === 'day.open') dayIds.add(op.dayId);
    else if (op.type === 'sale.create') {
      dayIds.add(op.sale.cashDayId);
      saleIds.add(op.sale.id);
    } else if (op.type === 'sale.cancel') saleIds.add(op.saleId);
    else {
      dayIds.add(op.movement.cashDayId);
      movementIds.add(op.movement.id);
    }
  }
  /** Days the server has (or is about to have), and whether each one is closed. */
  const knownDays = new Map<string, boolean>();
  const sales = new Map<string, Sale>();
  const movements = new Map<string, MovementRow>();
  if (valid.length > 0) {
    const inList = 'IN (SELECT value FROM json_each(?1))';
    const [dayRows, saleRows, movementRows] = await db.batch([
      db
        .prepare(
          `SELECT id, closed_at FROM cash_days WHERE id ${inList}
           OR id IN (SELECT cash_day_id FROM sales
                     WHERE id IN (SELECT value FROM json_each(?2)))`,
        )
        .bind(JSON.stringify([...dayIds]), JSON.stringify([...saleIds])),
      db.prepare(`SELECT * FROM sales WHERE id ${inList}`).bind(JSON.stringify([...saleIds])),
      db
        .prepare(`SELECT * FROM cash_movements WHERE id ${inList}`)
        .bind(JSON.stringify([...movementIds])),
    ]);
    for (const row of rowsOf<Pick<DayRow, 'id' | 'closed_at'>>(dayRows)) {
      knownDays.set(row.id, row.closed_at !== null);
    }
    for (const row of rowsOf<SaleRow>(saleRows)) sales.set(row.id, saleFromRow(row));
    for (const row of rowsOf<MovementRow>(movementRows)) movements.set(row.id, row);
  }

  const today = dayKeyOfCashDay(cashDayIdFor(now));
  const latestDay = localDayKey(
    new Date(Date.parse(now) + NEXT_DAY_TOLERANCE_MS).toISOString(),
    BAZAAR_TIME_ZONE,
  );
  const olderThan = (dayId: string, days: number): boolean =>
    dayKeyOfCashDay(dayId) < addDays(today, -days);
  /** A day closed long ago: what a terminal may still change in it has an end. */
  const isHistory = (dayId: string, days: number): boolean =>
    knownDays.get(dayId) === true && olderThan(dayId, days);
  const newDays: object[] = [];
  const openings: object[] = [];
  const newSales: object[] = [];
  const newItems: object[] = [];
  const newPayments: object[] = [];
  const cancels: object[] = [];
  const newMovements: object[] = [];
  /** Days that received something: the stored summary, if there is one, is stale. */
  const touchedDays = new Set<string>();

  for (const { index, op } of valid) {
    const ok = (): void => void (results[index] = { opId: op.opId, status: 'ok' });
    const reject = (reason: RejectReason, detail: string) =>
      void (results[index] = { opId: op.opId, status: 'rejected', reason, detail });

    if (op.type === 'day.open') {
      if (dayKeyOfCashDay(op.dayId) > latestDay) {
        reject('future_day', `today is ${cashDayIdFor(now)}`);
        continue;
      }
      if (olderThan(op.dayId, LATE_RECORD_DAYS)) {
        reject('old_day', `today is ${cashDayIdFor(now)}`);
        continue;
      }
      // The first opening recorded creates the day; every opening is kept.
      if (!knownDays.has(op.dayId)) {
        knownDays.set(op.dayId, false);
        newDays.push({
          id: op.dayId,
          dayKey: dayKeyOfCashDay(op.dayId),
          openingFloatCents: op.openingFloatCents,
          openedBy: op.openedBy,
          openedAt: op.openedAt,
        });
      }
      openings.push({
        opId: op.opId,
        dayId: op.dayId,
        openingFloatCents: op.openingFloatCents,
        openedBy: op.openedBy,
        openedAt: op.openedAt,
      });
      ok();
    } else if (op.type === 'sale.create') {
      const problems = saleBundleProblems(op);
      if (
        problems.length > 0 ||
        hasRepeatedPosition(op.items) ||
        hasRepeatedPosition(op.payments)
      ) {
        reject('invalid', problems.join(', ') || 'repeated position');
        continue;
      }
      const stored = sales.get(op.sale.id);
      if (stored) {
        // Whatever the terminal: a computer paired again may resend what it had already sent.
        if (sameSale(stored, op.sale)) ok();
        else {
          results[index] = {
            opId: op.opId,
            status: 'conflict',
            detail: 'a different sale already has this id',
            current: stored,
          };
        }
        continue;
      }
      if (!knownDays.has(op.sale.cashDayId)) {
        reject('unknown_day', op.sale.cashDayId);
        continue;
      }
      if (isHistory(op.sale.cashDayId, LATE_RECORD_DAYS)) {
        reject('old_day', op.sale.cashDayId);
        continue;
      }
      sales.set(op.sale.id, {
        ...op.sale,
        terminalId: terminal.id,
        terminalCode: terminal.short_code,
        status: 'completed',
        cancelledAt: null,
        cancelReason: null,
        cancelledByTerminalId: null,
        cancelledByOperator: null,
        lateAfterClose: false,
        updatedAt: now,
        syncedAt: now,
      });
      newSales.push(op.sale);
      for (const item of op.items) newItems.push({ ...item, saleId: op.sale.id });
      for (const payment of op.payments) newPayments.push({ ...payment, saleId: op.sale.id });
      touchedDays.add(op.sale.cashDayId);
      ok();
    } else if (op.type === 'sale.cancel') {
      const stored = sales.get(op.saleId);
      if (!stored) {
        reject('unknown_sale', op.saleId);
        continue;
      }
      // One way only: a second cancellation is a repeat, and the first one stays.
      if (stored.status === 'completed') {
        if (isHistory(stored.cashDayId, LATE_CANCEL_DAYS)) {
          reject('old_day', stored.cashDayId);
          continue;
        }
        stored.status = 'cancelled';
        cancels.push({
          saleId: op.saleId,
          cancelledAt: op.cancelledAt,
          reason: op.reason,
          operatorName: op.operatorName,
        });
        touchedDays.add(stored.cashDayId);
      }
      ok();
    } else {
      const stored = movements.get(op.movement.id);
      if (stored) {
        if (sameMovement(stored, op.movement)) ok();
        else {
          results[index] = {
            opId: op.opId,
            status: 'conflict',
            detail: 'a different movement already has this id',
            current: movementFromRow(stored),
          };
        }
        continue;
      }
      if (!knownDays.has(op.movement.cashDayId)) {
        reject('unknown_day', op.movement.cashDayId);
        continue;
      }
      if (isHistory(op.movement.cashDayId, LATE_RECORD_DAYS)) {
        reject('old_day', op.movement.cashDayId);
        continue;
      }
      movements.set(op.movement.id, {
        id: op.movement.id,
        cash_day_id: op.movement.cashDayId,
        terminal_id: terminal.id,
        terminal_code: terminal.short_code,
        type: op.movement.type,
        amount_cents: op.movement.amountCents,
        reason: op.movement.reason,
        operator_name: op.movement.operatorName,
        late_after_close: 0,
        created_at: op.movement.createdAt,
        received_at: now,
        server_seq: 0,
      });
      newMovements.push(op.movement);
      touchedDays.add(op.movement.cashDayId);
      ok();
    }
  }

  const statements: D1Statement[] = [];
  const hasWrites =
    newDays.length + openings.length + newSales.length + cancels.length + newMovements.length > 0;
  if (hasWrites) {
    statements.push(bumpSeq(db));
    // Late records make the stored summary of the day stale. Erased in the same
    // transaction: nobody can read the old totals once the sale is in.
    statements.push(
      db
        .prepare(
          `UPDATE cash_days SET closing_summary = NULL
           WHERE closing_summary IS NOT NULL AND id IN (SELECT value FROM json_each(?1))`,
        )
        .bind(JSON.stringify([...touchedDays])),
    );
  }
  if (newDays.length > 0) {
    statements.push(
      db
        .prepare(
          `INSERT INTO cash_days (id, day_key, opening_float_cents, opened_by, opened_at,
                                  opened_by_terminal_id, received_at, server_seq)
           SELECT ${field('id')}, ${field('dayKey')}, ${field('openingFloatCents')},
                  ${field('openedBy')}, ${field('openedAt')}, ?2, ?3, ${SEQ}
           FROM json_each(?1) AS j WHERE true
           ON CONFLICT(id) DO NOTHING`,
        )
        .bind(JSON.stringify(newDays), terminal.id, now),
    );
  }
  if (openings.length > 0) {
    const json = JSON.stringify(openings);
    statements.push(
      db
        .prepare(
          `INSERT OR IGNORE INTO cash_day_openings (op_id, cash_day_id, terminal_id,
                                                    opening_float_cents, opened_by, opened_at, received_at)
           SELECT ${field('opId')}, ${field('dayId')}, ?2, ${field('openingFloatCents')},
                  ${field('openedBy')}, ${field('openedAt')}, ?3
           FROM json_each(?1) AS j`,
        )
        .bind(json, terminal.id, now),
      // So that the other terminals receive the day again, with the new opening.
      db
        .prepare(
          `UPDATE cash_days SET server_seq = ${SEQ}
           WHERE id IN (SELECT ${field('dayId')} FROM json_each(?1) AS j)`,
        )
        .bind(json),
    );
  }
  if (newSales.length > 0) {
    statements.push(
      db
        .prepare(
          `INSERT INTO sales (id, cash_day_id, terminal_id, terminal_code, number, operator_name,
                              total_cents, item_count, status, late_after_close, created_at,
                              received_at, updated_at, server_seq)
           SELECT ${field('id')}, ${field('cashDayId')}, ?2, ?3, ${field('number')},
                  ${field('operatorName')}, ${field('totalCents')}, ${field('itemCount')},
                  'completed', ${isClosed(field('cashDayId'))}, ${field('createdAt')}, ?4, ?4, ${SEQ}
           FROM json_each(?1) AS j`,
        )
        .bind(JSON.stringify(newSales), terminal.id, terminal.short_code, now),
      db
        .prepare(
          `INSERT INTO sale_items (sale_id, position, id, tier_id, label, price_cents, qty)
           SELECT ${field('saleId')}, ${field('position')}, ${field('id')}, ${field('tierId')},
                  ${field('label')}, ${field('priceCents')}, ${field('qty')}
           FROM json_each(?1) AS j`,
        )
        .bind(JSON.stringify(newItems)),
      db
        .prepare(
          `INSERT INTO payments (sale_id, position, id, method, amount_cents, received_cents, change_cents)
           SELECT ${field('saleId')}, ${field('position')}, ${field('id')}, ${field('method')},
                  ${field('amountCents')}, ${field('receivedCents')}, ${field('changeCents')}
           FROM json_each(?1) AS j`,
        )
        .bind(JSON.stringify(newPayments)),
    );
  }
  if (newMovements.length > 0) {
    statements.push(
      db
        .prepare(
          `INSERT INTO cash_movements (id, cash_day_id, terminal_id, terminal_code, type, amount_cents,
                                       reason, operator_name, late_after_close, created_at,
                                       received_at, server_seq)
           SELECT ${field('id')}, ${field('cashDayId')}, ?2, ?3, ${field('type')},
                  ${field('amountCents')}, ${field('reason')}, ${field('operatorName')},
                  ${isClosed(field('cashDayId'))}, ${field('createdAt')}, ?4, ${SEQ}
           FROM json_each(?1) AS j`,
        )
        .bind(JSON.stringify(newMovements), terminal.id, terminal.short_code, now),
    );
  }
  if (cancels.length > 0) {
    const json = JSON.stringify(cancels);
    statements.push(
      db
        .prepare(
          `UPDATE sales SET status = 'cancelled',
                  cancelled_at = ${field('cancelledAt')},
                  cancel_reason = ${field('reason')},
                  cancelled_by_terminal_id = ?2,
                  cancelled_by_operator = ${field('operatorName')},
                  late_after_close = MAX(sales.late_after_close, ${isClosed('sales.cash_day_id')}),
                  updated_at = ?3,
                  server_seq = ${SEQ}
           FROM json_each(?1) AS j
           WHERE sales.id = ${field('saleId')} AND sales.status = 'completed'`,
        )
        .bind(json, terminal.id, now),
      db
        .prepare(
          `INSERT INTO audit_log (at, actor, action, detail)
           SELECT ?2, ?3, 'sale.cancelled', j.value FROM json_each(?1) AS j`,
        )
        .bind(json, now, terminal.id),
    );
  }
  // One statement for the terminal's own row: what it still has to send and, when it
  // sent something, the contact (at most every few minutes; the closing screen asks
  // for a fresh one through the contact window).
  const contactBefore = new Date(Date.parse(now) - CONTACT_ON_SEND_MS).toISOString();
  const touchContact =
    hasWrites && (terminal.last_seen_at === null || terminal.last_seen_at < contactBefore);
  if (envelope.value.pending !== terminal.pending_count || touchContact) {
    statements.push(
      db
        .prepare(
          `UPDATE terminals SET pending_count = ?1,
                  last_seen_at = CASE WHEN ?3 THEN ?4 ELSE last_seen_at END
           WHERE id = ?2`,
        )
        .bind(envelope.value.pending, terminal.id, touchContact ? 1 : 0, now),
    );
  }
  // If the transaction fails nothing was applied: the terminal sends it again.
  if (statements.length > 0) await db.batch(statements);

  // A sale that arrived after the closing: the summary of that day is made again now.
  const late = [...touchedDays].filter((dayId) => knownDays.get(dayId) === true);
  if (late.length > 0) {
    try {
      await missingSummaries(db, late.slice(0, SUMMARIES_PER_REQUEST), cashDayIdFor(now));
    } catch (error) {
      // The sales are safely stored, and the report computes what is missing.
      console.error(error);
    }
  }

  const response: PushResponse = { results, serverTime: now };
  return c.json(response);
});

/**
 * What changed since the cursor: configuration (only when it changed), the
 * recent cash days and the sales and movements of every terminal in them.
 */
sync.get('/pull', async (c) => {
  const terminal = c.get('terminal') as TerminalRow;
  const now = c.get('now');
  const db = c.env.DB;
  const asked = Number(c.req.query('since') ?? '0');
  if (!Number.isInteger(asked) || asked < 0) return fail(c, 400, 'invalid', { detail: 'since' });
  const pending = c.req.query('pending');
  const upTo = c.get('seq');
  // The terminal knows more than the server: the database went back to an
  // earlier point (Time Travel). Its cursor means nothing here; start over.
  const since = asked > upTo ? 0 : asked;
  const withConfig = c.get('configSeq') > since;
  // Older closed days are history: only the admin panel reads them.
  const oldest = addDays(dayKeyOfCashDay(cashDayIdFor(now)), -PULL_RECENT_DAYS);
  const recentDay = '(d.closed_at IS NULL OR d.day_key >= ?3)';
  const changedSales = `SELECT s.id FROM sales s JOIN cash_days d ON d.id = s.cash_day_id
     WHERE s.server_seq > ?1 AND s.server_seq <= ?2 AND ${recentDay}
     ORDER BY s.server_seq, s.id LIMIT ${PULL_MAX_ROWS + 1}`;

  const statements: D1Statement[] = [
    db
      .prepare(
        `SELECT d.* FROM cash_days d
         WHERE d.server_seq > ?1 AND d.server_seq <= ?2 AND ${recentDay}`,
      )
      .bind(since, upTo, oldest),
    db
      .prepare(
        `SELECT o.cash_day_id, o.terminal_id, t.short_code AS terminal_code, o.opened_by,
                o.opened_at, o.opening_float_cents
         FROM cash_day_openings o JOIN terminals t ON t.id = o.terminal_id
         WHERE o.cash_day_id IN (SELECT d.id FROM cash_days d
                                 WHERE d.server_seq > ?1 AND d.server_seq <= ?2 AND ${recentDay})
         ORDER BY o.received_at, o.op_id`,
      )
      .bind(since, upTo, oldest),
    db
      .prepare(
        `SELECT s.* FROM sales s JOIN cash_days d ON d.id = s.cash_day_id
         WHERE s.server_seq > ?1 AND s.server_seq <= ?2 AND ${recentDay}
         ORDER BY s.server_seq, s.id LIMIT ${PULL_MAX_ROWS + 1}`,
      )
      .bind(since, upTo, oldest),
    db
      .prepare(
        `SELECT i.* FROM sale_items i WHERE i.sale_id IN (${changedSales})
         ORDER BY i.sale_id, i.position`,
      )
      .bind(since, upTo, oldest),
    db
      .prepare(
        `SELECT p.* FROM payments p WHERE p.sale_id IN (${changedSales})
         ORDER BY p.sale_id, p.position`,
      )
      .bind(since, upTo, oldest),
    db
      .prepare(
        `SELECT m.* FROM cash_movements m JOIN cash_days d ON d.id = m.cash_day_id
         WHERE m.server_seq > ?1 AND m.server_seq <= ?2 AND ${recentDay}
         ORDER BY m.server_seq, m.id LIMIT ${PULL_MAX_ROWS + 1}`,
      )
      .bind(since, upTo, oldest),
  ];
  // A terminal that was off for days must learn that an old day was closed meanwhile.
  statements.push(
    db
      .prepare(
        `SELECT id, closed_at, closed_by, server_seq FROM cash_days
         WHERE ?1 > 0 AND server_seq > ?1 AND server_seq <= ?2
           AND closed_at IS NOT NULL AND day_key < ?3`,
      )
      .bind(since, upTo, oldest),
  );
  const configOffset = statements.length;
  if (withConfig) statements.push(...configStatements(db));
  if (
    pending !== undefined &&
    /^\d{1,7}$/.test(pending) &&
    Number(pending) !== terminal.pending_count
  ) {
    statements.push(
      db
        .prepare('UPDATE terminals SET pending_count = ?1 WHERE id = ?2')
        .bind(Number(pending), terminal.id),
    );
  }
  const results = await db.batch(statements);

  const dayRows = rowsOf<DayRow>(results[0]);
  const openingRows = rowsOf<OpeningRow>(results[1]);
  const saleRows = rowsOf<SaleRow>(results[2]);
  const itemRows = rowsOf<ItemRow>(results[3]);
  const paymentRows = rowsOf<PaymentRow>(results[4]);
  const movementRows = rowsOf<MovementRow>(results[5]);
  const closedRows = rowsOf<Pick<DayRow, 'id' | 'closed_at' | 'closed_by' | 'server_seq'>>(
    results[6],
  );

  // A full page stops just before the sequence number of the first row left
  // out, so rows written together (same number) are never split between pages.
  // A push writes at most 20 rows with one number (PUSH_MAX_OPS), less than a page.
  let cursor = upTo;
  const overflowSale = saleRows[PULL_MAX_ROWS];
  if (overflowSale) cursor = Math.min(cursor, overflowSale.server_seq - 1);
  const overflowMovement = movementRows[PULL_MAX_ROWS];
  if (overflowMovement) cursor = Math.min(cursor, overflowMovement.server_seq - 1);

  const keptSales = saleRows.filter((row) => row.server_seq <= cursor);
  const keptIds = new Set(keptSales.map((row) => row.id));
  let config: PullConfig | null = null;
  if (withConfig) {
    const loaded = configFrom(results, configOffset);
    config = {
      terminal: terminalFromRow(terminal),
      terminals: loaded.terminals,
      tiers: loaded.tiers,
      settings: loaded.settings,
    };
  }

  const response: PullResponse = {
    serverTime: now,
    cursor,
    hasMore: cursor < upTo,
    config,
    days: daysFrom(
      dayRows.filter((row) => row.server_seq <= cursor),
      openingRows,
    ),
    closedBefore: closedRows
      .filter((row) => row.server_seq <= cursor)
      .map((row): ClosedBefore => ({
        id: row.id,
        closedAt: row.closed_at as string,
        closedBy: row.closed_by,
      })),
    sales: bundlesFrom({
      sales: keptSales,
      items: itemRows.filter((row) => keptIds.has(row.sale_id)),
      payments: paymentRows.filter((row) => keptIds.has(row.sale_id)),
    }),
    movements: movementRows.filter((row) => row.server_seq <= cursor).map(movementFromRow),
  };
  return c.json(response);
});

/** The app is being closed: the closing screen can tell "left" from "lost contact". */
sync.post('/bye', async (c) => {
  const terminal = c.get('terminal') as TerminalRow;
  const json = await readJson(c);
  const pending = json.ok ? Number((json.value as { pending?: unknown } | null)?.pending) : NaN;
  await c.env.DB.prepare('UPDATE terminals SET left_at = ?1, pending_count = ?2 WHERE id = ?3')
    .bind(
      c.get('now'),
      Number.isInteger(pending) && pending >= 0 && pending <= PENDING_MAX
        ? pending
        : terminal.pending_count,
      terminal.id,
    )
    .run();
  return c.json({ ok: true });
});
