// State, preview and closing of a cash day. Used by the terminals and by the admin panel.
import { validateClosingInput } from '@caixa/domain/cashDay';
import { addDays, cashDayIdFor, dayKeyOfCashDay, isCashDayId } from '@caixa/domain/dates';
import { ClosingSchema } from '@caixa/domain/schemas';
import {
  PULL_RECENT_DAYS,
  closeBlockers,
  type DayStatusResponse,
  type DaySummaryResponse,
  type TerminalStatus,
} from '@caixa/domain/sync';
import { Hono } from 'hono';
import * as v from 'valibot';
import { actorOf, requireTerminalOrAdmin } from '../auth';
import { SEQ, bumpSeq, rowsOf } from '../d1';
import type { AppEnv } from '../env';
import { fail, readBody, type Ctx } from '../http';
import {
  openingsStatement,
  participantsStatement,
  recordStatements,
  recordsFrom,
  statusesFrom,
  summarize,
} from '../repo';
import { dayFromRow, type DayRow, type OpeningRow } from '../rows';

export type { DayStatusResponse, DaySummaryResponse };

/** What is typed at closing, before confirming: the differences are shown from it. */
const PreviewSchema = v.pick(ClosingSchema, [
  'countedCashCents',
  'cardMachineTotals',
  'pixCheckedCents',
]);

/** Tries to close before telling the person that sales keep arriving. */
const CLOSE_ROUNDS = 3;

/**
 * Null when the day does not exist or is none of a terminal's business: like in
 * the pull, only the panel reads days closed more than a few days ago.
 */
async function loadDay(
  c: Ctx,
  id: string,
): Promise<{ row: DayRow; openings: OpeningRow[]; terminals: TerminalStatus[] } | null> {
  const db = c.env.DB;
  const row = await db.prepare('SELECT * FROM cash_days WHERE id = ?1').bind(id).first<DayRow>();
  if (!row) return null;
  if (c.get('terminal') !== null && row.closed_at !== null) {
    const today = dayKeyOfCashDay(cashDayIdFor(c.get('now')));
    if (row.day_key < addDays(today, -PULL_RECENT_DAYS)) return null;
  }
  const [openings, participants] = await db.batch([
    openingsStatement(db, JSON.stringify([id])),
    participantsStatement(db, row),
  ]);
  return {
    row,
    openings: rowsOf<OpeningRow>(openings),
    terminals: statusesFrom(participants, row),
  };
}

export const days = new Hono<AppEnv>();
days.use('*', requireTerminalOrAdmin);

days.get('/:id/status', async (c) => {
  const id = c.req.param('id');
  if (!isCashDayId(id)) return fail(c, 400, 'invalid', { detail: 'day id' });
  const loaded = await loadDay(c, id);
  if (!loaded) return fail(c, 404, 'unknown_day');
  const response: DayStatusResponse = {
    day: dayFromRow(loaded.row, loaded.openings),
    terminals: loaded.terminals,
    serverTime: c.get('now'),
  };
  return c.json(response);
});

days.post('/:id/preview', async (c) => {
  const id = c.req.param('id');
  if (!isCashDayId(id)) return fail(c, 400, 'invalid', { detail: 'day id' });
  const body = await readBody(c, PreviewSchema);
  if (!body.ok) return body.response;
  const db = c.env.DB;
  const loaded = await loadDay(c, id);
  if (!loaded) return fail(c, 404, 'unknown_day');
  const day = dayFromRow(loaded.row, loaded.openings);
  const records = recordsFrom(await db.batch(recordStatements(db, JSON.stringify([id]))));
  const response: DaySummaryResponse = {
    day,
    terminals: loaded.terminals,
    // A closed day shows what was recorded at closing, not what is typed now.
    summary: day.closedAt === null ? summarize(day, records, body.value) : summarize(day, records),
    serverTime: c.get('now'),
  };
  return c.json(response);
});

days.post('/:id/close', async (c) => {
  const id = c.req.param('id');
  if (!isCashDayId(id)) return fail(c, 400, 'invalid', { detail: 'day id' });
  const body = await readBody(c, ClosingSchema);
  if (!body.ok) return body.response;
  const input = validateClosingInput(body.value);
  const db = c.env.DB;
  const now = c.get('now');

  // A day that has not started cannot be over: it would never reopen.
  if (id > cashDayIdFor(now)) return fail(c, 400, 'future_day');
  const loaded = await loadDay(c, id);
  if (!loaded) return fail(c, 404, 'unknown_day');
  if (loaded.row.closed_at !== null) {
    return fail(c, 409, 'already_closed', { day: dayFromRow(loaded.row, loaded.openings) });
  }
  // Only a day forgotten open (before today) may be closed without counting the drawer.
  if (input.countedCashCents === null && id >= cashDayIdFor(now)) {
    return fail(c, 400, 'count_required');
  }
  const blockers = closeBlockers(loaded.terminals, now);
  if (blockers.length > 0 && !body.value.force) {
    return fail(c, 409, 'terminals_pending', { terminals: loaded.terminals });
  }

  const terminal = c.get('terminal');
  const closedRow: DayRow = {
    ...loaded.row,
    closed_at: now,
    closed_by: input.closedBy,
    closed_by_terminal_id: terminal?.id ?? null,
    counted_cash_cents: input.countedCashCents,
    card_machine_totals: JSON.stringify(input.cardMachineTotals),
    pix_checked_cents: input.pixCheckedCents,
    closing_notes: input.closingNotes,
    recounts: input.recounts,
    forced_close: blockers.length > 0 ? 1 : 0,
  };
  const day = dayFromRow(closedRow, loaded.openings);

  // Read, add up and close only if nothing was written in between. The day, its
  // summary and the log entry are written together or not at all.
  for (let round = 0; round < CLOSE_ROUNDS; round += 1) {
    const read = await db.batch([
      db.prepare("SELECT value FROM meta WHERE key = 'seq'"),
      ...recordStatements(db, JSON.stringify([id])),
    ]);
    const seq = rowsOf<{ value: number }>(read[0])[0]?.value ?? 0;
    const summary = summarize(day, recordsFrom(read, 1));
    const { seen } = body.value;
    if (
      seen &&
      (seen.grossCents !== summary.grossCents ||
        seen.expectedCashCents !== summary.cash.expectedCents ||
        seen.salesCount !== summary.salesCount)
    ) {
      return fail(c, 409, 'totals_changed');
    }
    const [, closed] = await db.batch([
      bumpSeq(db),
      // The guards make the transition one-way even if two people confirm together.
      db
        .prepare(
          `UPDATE cash_days SET closed_at = ?1, closed_by = ?2, closed_by_terminal_id = ?3,
                  counted_cash_cents = ?4, card_machine_totals = ?5, pix_checked_cents = ?6,
                  closing_notes = ?7, recounts = ?8, forced_close = ?9, closing_summary = ?10,
                  server_seq = ${SEQ}
           WHERE id = ?11 AND closed_at IS NULL AND ${SEQ} = ?12`,
        )
        .bind(
          closedRow.closed_at,
          closedRow.closed_by,
          closedRow.closed_by_terminal_id,
          closedRow.counted_cash_cents,
          closedRow.card_machine_totals,
          closedRow.pix_checked_cents,
          closedRow.closing_notes,
          closedRow.recounts,
          closedRow.forced_close,
          JSON.stringify(summary),
          id,
          seq + 1,
        ),
      db
        .prepare(
          `INSERT INTO audit_log (at, actor, action, detail)
           SELECT ?1, ?2, 'day.closed', ?3
           WHERE EXISTS (SELECT 1 FROM cash_days
                         WHERE id = ?4 AND closed_at IS NOT NULL AND server_seq = ${SEQ})`,
        )
        .bind(
          now,
          actorOf(c),
          JSON.stringify({
            dayId: id,
            closedBy: input.closedBy,
            forced: blockers.length > 0,
            pendingTerminals: blockers.map((status) => status.shortCode),
            grossCents: summary.grossCents,
            expectedCashCents: summary.cash.expectedCents,
            countedCashCents: input.countedCashCents,
            cashDifferenceCents: summary.cash.differenceCents,
            recounts: input.recounts,
          }),
          id,
        ),
    ]);
    if ((closed?.meta.changes ?? 0) > 0) {
      const response: DaySummaryResponse = {
        day,
        terminals: loaded.terminals,
        summary,
        serverTime: now,
      };
      return c.json(response);
    }
    const fresh = await loadDay(c, id);
    if (fresh && fresh.row.closed_at !== null) {
      return fail(c, 409, 'already_closed', { day: dayFromRow(fresh.row, fresh.openings) });
    }
  }
  // The other computers kept selling through every round: look at the totals again.
  return fail(c, 409, 'totals_changed');
});
