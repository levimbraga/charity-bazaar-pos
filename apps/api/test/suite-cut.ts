// Closing the day and pairing, cut in the middle and repeated.
//
// For every trip to the database the request makes, the request is cut there
// (before the trip runs, and after it ran with the answer lost). The result must
// always be one of two: done right, or untouched. Then the same request is sent
// again and must finish the job without doing anything twice.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { D1Like } from '../src/d1';
import { cutDb, type CutWhen } from './cut';
import { CLOSING, DAY, makeApi, movementOp, openOp, saleOp, type Api } from './harness';

const WHEN: readonly CutWhen[] = ['before', 'after'];
/** More trips than any of these requests makes: the loops stop well before. */
const MAX_TRIPS = 20;

async function rows(db: D1Like, sql: string): Promise<unknown[]> {
  return (await db.prepare(sql).all()).results;
}

export function cutSuite(getDb: () => D1Like): void {
  let api: Api;
  beforeEach(async () => {
    api = makeApi(getDb());
    await api.reset();
    // The app logs the cut as an unexpected error; that is the point here.
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('closing the day, cut and repeated', () => {
    const REQUEST_ID = 'close-request-0001';

    async function dayWithSales() {
      const a = await api.pair('Caixa 1');
      const b = await api.pair('Caixa 2');
      await api.push(a.token, [
        openOp(),
        saleOp({ number: 1, prices: [1000, 500], method: 'cash', received: 2000 }),
        saleOp({ number: 2, prices: [3000], method: 'debit' }),
        movementOp('withdrawal', 4000),
      ]);
      await api.push(b.token, [
        saleOp({ number: 1, prices: [2000], method: 'pix' }),
        movementOp('deposit', 2000, { reason: 'troco trazido' }),
      ]);
      return a.token;
    }

    /** What closing changes: the day and its log entry. Sales and movements must not move. */
    async function closingState() {
      return {
        day: await rows(
          api.db,
          `SELECT closed_at, closed_by, counted_cash_cents, closing_summary, closing_request_id
           FROM cash_days WHERE id = '${DAY}'`,
        ),
        log: await rows(api.db, "SELECT detail FROM audit_log WHERE action = 'day.closed'"),
        sales: await rows(api.db, 'SELECT * FROM sales ORDER BY id'),
        movements: await rows(api.db, 'SELECT * FROM cash_movements ORDER BY id'),
      };
    }

    const body = { ...CLOSING, countedCashCents: 3_500, requestId: REQUEST_ID };

    it('a cut at any point leaves the day open as before or closed whole, and the retry closes it once', async () => {
      // The whole request once, without a cut: how many trips it makes and what it answers.
      const token = await dayWithSales();
      const counter = cutDb(api.db, 0, 'before');
      const reference = await api.call('POST', `/api/days/${DAY}/close`, {
        token,
        body,
        env: { DB: counter },
      });
      expect(reference.status).toBe(200);
      const trips = counter.trips;
      expect(trips).toBeGreaterThanOrEqual(2);
      expect(trips).toBeLessThan(MAX_TRIPS);

      let leftOpen = 0;
      let leftClosed = 0;
      for (const when of WHEN) {
        for (let at = 1; at <= trips; at += 1) {
          await api.reset();
          const dayToken = await dayWithSales();
          const before = await closingState();

          const cut = cutDb(api.db, at, when);
          const first = await api.call('POST', `/api/days/${DAY}/close`, {
            token: dayToken,
            body,
            env: { DB: cut },
          });
          expect(cut.cut, `${when} trip ${at}`).toBe(true);
          expect(first.status, `${when} trip ${at}`).toBe(500);

          const after = await closingState();
          expect(after.sales).toEqual(before.sales);
          expect(after.movements).toEqual(before.movements);
          if (after.log.length === 0) {
            // Untouched: still open, nothing recorded.
            expect(after, `${when} trip ${at}`).toEqual(before);
            leftOpen += 1;
          } else {
            // Closed whole: the day, its summary and exactly one log entry.
            const [day] = after.day as [Record<string, unknown>];
            expect(day.closed_at).not.toBeNull();
            expect(day.closing_request_id).toBe(REQUEST_ID);
            expect(JSON.parse(day.closing_summary as string)).toMatchObject({
              grossCents: reference.body.summary.grossCents,
            });
            expect(after.log).toHaveLength(1);
            leftClosed += 1;
          }

          // The terminal tries again, twice: closed once, the same answer each time.
          for (let repeat = 0; repeat < 2; repeat += 1) {
            const again = await api.call('POST', `/api/days/${DAY}/close`, {
              token: dayToken,
              body,
            });
            expect(again.status, `${when} trip ${at}, repeat ${repeat}`).toBe(200);
            expect(again.body.day.closedAt).not.toBeNull();
            expect(again.body.summary).toMatchObject({
              grossCents: reference.body.summary.grossCents,
              salesCount: reference.body.summary.salesCount,
              cash: {
                expectedCents: reference.body.summary.cash.expectedCents,
                informedCents: 3_500,
              },
            });
          }
          const final = await closingState();
          expect(final.log).toHaveLength(1);
          expect(final.sales).toEqual(before.sales);
        }
      }
      // Both outcomes really happen: cut before the write, and after it.
      expect(leftOpen).toBeGreaterThan(0);
      expect(leftClosed).toBeGreaterThan(0);
    });

    it('another request does not get the closing of the first one', async () => {
      const token = await dayWithSales();
      const first = await api.call('POST', `/api/days/${DAY}/close`, { token, body });
      expect(first.status).toBe(200);
      const other = await api.call('POST', `/api/days/${DAY}/close`, {
        token,
        body: { ...body, requestId: 'close-request-0002' },
      });
      expect(other).toMatchObject({ status: 409, body: { error: 'already_closed' } });
      const withoutId = await api.call('POST', `/api/days/${DAY}/close`, {
        token,
        body: { ...CLOSING, countedCashCents: 3_500 },
      });
      expect(withoutId).toMatchObject({ status: 409, body: { error: 'already_closed' } });
    });

    it('a repeat answers with the totals as they are now, sales that came late included', async () => {
      const token = await dayWithSales();
      expect((await api.call('POST', `/api/days/${DAY}/close`, { token, body })).status).toBe(200);
      await api.push(token, [saleOp({ number: 3, prices: [500], method: 'cash' })]);
      const again = await api.call('POST', `/api/days/${DAY}/close`, { token, body });
      expect(again.status).toBe(200);
      expect(again.body.summary.late.salesCount).toBe(1);
      const log = await rows(api.db, "SELECT detail FROM audit_log WHERE action = 'day.closed'");
      expect(log).toHaveLength(1);
    });
  });

  describe('pairing, cut and repeated', () => {
    const TOKEN = 'A'.repeat(42) + 'B';

    async function newCode(): Promise<string> {
      const cookie = await api.login();
      const created = await api.call('POST', '/api/admin/pairing-codes', { cookie });
      return created.body.code as string;
    }

    async function pairingState() {
      return {
        terminals: await rows(api.db, 'SELECT id, name, short_code, token_hash FROM terminals'),
        codes: await rows(api.db, 'SELECT used_at, used_by_terminal_id FROM pairing_codes'),
        log: await rows(api.db, "SELECT actor FROM audit_log WHERE action = 'terminal.paired'"),
      };
    }

    it('a cut at any point leaves the code unused or the terminal whole, and the retry pairs once', async () => {
      const code = await newCode();
      const counter = cutDb(api.db, 0, 'before');
      const reference = await api.call('POST', '/api/pair', {
        body: { code, name: 'Caixa 1', token: TOKEN },
        env: { DB: counter },
      });
      expect(reference.status).toBe(200);
      expect(reference.body.token).toBe(TOKEN);
      const trips = counter.trips;
      expect(trips).toBe(2);

      let leftUnused = 0;
      let leftPaired = 0;
      for (const when of WHEN) {
        for (let at = 1; at <= trips; at += 1) {
          await api.reset();
          const fresh = await newCode();
          const before = await pairingState();

          const cut = cutDb(api.db, at, when);
          const first = await api.call('POST', '/api/pair', {
            body: { code: fresh, name: 'Caixa 1', token: TOKEN },
            env: { DB: cut },
          });
          expect(cut.cut, `${when} trip ${at}`).toBe(true);
          expect(first.status, `${when} trip ${at}`).toBe(500);

          const after = await pairingState();
          if (after.terminals.length === 0) {
            expect(after, `${when} trip ${at}`).toEqual(before);
            leftUnused += 1;
          } else {
            const [terminal] = after.terminals as [Record<string, unknown>];
            const [used] = after.codes as [Record<string, unknown>];
            expect(used.used_by_terminal_id).toBe(terminal.id);
            expect(after.log).toEqual([{ actor: terminal.id }]);
            leftPaired += 1;
          }

          const answers = [];
          for (let repeat = 0; repeat < 2; repeat += 1) {
            const again = await api.call('POST', '/api/pair', {
              body: { code: fresh, name: 'Caixa 1', token: TOKEN },
            });
            expect(again.status, `${when} trip ${at}, repeat ${repeat}`).toBe(200);
            answers.push(again.body);
          }
          expect(answers[1]).toEqual(answers[0]);
          expect(answers[0]).toMatchObject({
            token: TOKEN,
            terminal: { name: 'Caixa 1', shortCode: 'A', active: true },
          });
          const final = await pairingState();
          expect(final.terminals).toHaveLength(1);
          expect(final.log).toHaveLength(1);
          // The token works.
          expect((await api.pull(TOKEN)).status).toBe(200);
        }
      }
      expect(leftUnused).toBeGreaterThan(0);
      expect(leftPaired).toBeGreaterThan(0);
    });

    it('a used code with another token is still refused', async () => {
      const code = await newCode();
      const first = await api.call('POST', '/api/pair', {
        body: { code, name: 'Caixa 1', token: TOKEN },
      });
      expect(first.status).toBe(200);
      const thief = await api.call('POST', '/api/pair', {
        body: { code, name: 'Caixa 9', token: 'C'.repeat(43) },
      });
      expect(thief).toMatchObject({ status: 400, body: { error: 'invalid_code' } });
      const serverMade = await api.call('POST', '/api/pair', { body: { code, name: 'Caixa 9' } });
      expect(serverMade).toMatchObject({ status: 400, body: { error: 'invalid_code' } });
    });

    it('a repeat after the terminal was switched off does not bring it back', async () => {
      const code = await newCode();
      const first = await api.call('POST', '/api/pair', {
        body: { code, name: 'Caixa 1', token: TOKEN },
      });
      const cookie = await api.login();
      const off = await api.call('PATCH', `/api/admin/terminals/${first.body.terminal.id}`, {
        cookie,
        body: { active: false },
      });
      expect(off.status).toBe(200);
      const again = await api.call('POST', '/api/pair', {
        body: { code, name: 'Caixa 1', token: TOKEN },
      });
      expect(again).toMatchObject({ status: 400, body: { error: 'invalid_code' } });
    });

    it('refuses a token that is not 256 random bits in URL-safe text', async () => {
      const code = await newCode();
      for (const token of ['short', 'A'.repeat(44), `${'A'.repeat(42)}=`]) {
        const answer = await api.call('POST', '/api/pair', {
          body: { code, name: 'Caixa 1', token },
        });
        expect(answer.status, token).toBe(400);
      }
    });
  });
}
