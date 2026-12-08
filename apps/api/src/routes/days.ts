// State, preview and closing of a cash day. Used by the terminals and by the admin panel.
import { validateClosingInput } from '@caixa/domain/cashDay';
import type { DaySummary } from '@caixa/domain/closing';
import { cashDayIdFor, isCashDayId } from '@caixa/domain/dates';
import { ClosingSchema } from '@caixa/domain/schemas';
import { closeBlockers, type ServerCashDay, type TerminalStatus } from '@caixa/domain/sync';
import type { ISODateTime } from '@caixa/domain/types';
import { Hono } from 'hono';
import * as v from 'valibot';
import { actorOf, requireTerminalOrAdmin } from '../auth';
import { SEQ, auditStatement, bumpSeq, rowsOf, type D1Like } from '../d1';
import type { AppEnv } from '../env';
import { fail, readBody } from '../http';
import {
  daySummaries,
  openingsStatement,
  participantsStatement,
  recordStatements,
  recordsFrom,
  statusesFrom,
  summarize,
} from '../repo';
import { dayFromRow, type DayRow, type OpeningRow } from '../rows';

export interface DayStatusResponse {
  day: ServerCashDay;
  terminals: TerminalStatus[];
  serverTime: ISODateTime;
}

export interface DaySummaryResponse extends DayStatusResponse {
  summary: DaySummary;
}

/** What is typed at closing, before confirming: the differences are shown from it. */
const PreviewSchema = v.pick(ClosingSchema, [
  'countedCashCents',
  'cardMachineTotals',
  'pixCheckedCents',
]);

async function loadDay(
  db: D1Like,
  id: string,
): Promise<{ row: DayRow; openings: OpeningRow[]; terminals: TerminalStatus[] } | null> {
  const row = await db.prepare('SELECT * FROM cash_days WHERE id = ?1').bind(id).first<DayRow>();
  if (!row) return null;
  const [openings, participants] = await db.batch([
    openingsStatement(db, JSON.stringify([id])),
    participantsStatement(db, row),
  ]);
  return {
    row,
    openings: rowsOf<OpeningRow>(openings),
    terminals: statusesFrom(participants),
  };
}

export const days = new Hono<AppEnv>();
days.use('*', requireTerminalOrAdmin);

days.get('/:id/status', async (c) => {
  const id = c.req.param('id');
  if (!isCashDayId(id)) return fail(c, 400, 'invalid', { detail: 'day id' });
  const loaded = await loadDay(c.env.DB, id);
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
  const loaded = await loadDay(db, id);
  if (!loaded) return fail(c, 404, 'unknown_day');
  const day = dayFromRow(loaded.row, loaded.openings);
  const records = recordsFrom(await db.batch(recordStatements(db, JSON.stringify([id]), false)));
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

  const loaded = await loadDay(db, id);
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
  const [, closed] = await db.batch([
    bumpSeq(db),
    // The guard makes the transition one-way even if two people confirm together.
    db
      .prepare(
        `UPDATE cash_days SET closed_at = ?1, closed_by = ?2, closed_by_terminal_id = ?3,
                counted_cash_cents = ?4, card_machine_totals = ?5, pix_checked_cents = ?6,
                closing_notes = ?7, recounts = ?8, forced_close = ?9, closing_summary = NULL,
                server_seq = ${SEQ}
         WHERE id = ?10 AND closed_at IS NULL`,
      )
      .bind(
        now,
        input.closedBy,
        terminal?.id ?? null,
        input.countedCashCents,
        JSON.stringify(input.cardMachineTotals),
        input.pixCheckedCents,
        input.closingNotes,
        input.recounts,
        blockers.length > 0 ? 1 : 0,
        id,
      ),
  ]);
  const fresh = await db.prepare('SELECT * FROM cash_days WHERE id = ?1').bind(id).first<DayRow>();
  if (!fresh) return fail(c, 404, 'unknown_day');
  if ((closed?.meta.changes ?? 0) === 0) {
    return fail(c, 409, 'already_closed', { day: dayFromRow(fresh, loaded.openings) });
  }

  // Computed after the closing: whatever arrives from now on is marked as late.
  const summary = (await daySummaries(db, [fresh])).get(id) as DaySummary;
  await auditStatement(db, now, actorOf(c), 'day.closed', {
    dayId: id,
    closedBy: input.closedBy,
    forced: blockers.length > 0,
    pendingTerminals: blockers.map((status) => status.shortCode),
    grossCents: summary.grossCents,
    expectedCashCents: summary.cash.expectedCents,
    countedCashCents: input.countedCashCents,
    cashDifferenceCents: summary.cash.differenceCents,
    recounts: input.recounts,
  }).run();

  const response: DaySummaryResponse = {
    day: dayFromRow(fresh, loaded.openings),
    terminals: loaded.terminals,
    summary,
    serverTime: now,
  };
  return c.json(response);
});
