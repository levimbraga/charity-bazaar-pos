// Rows written to D1 by each thing the bazaar does, as D1 counts them
// (`meta.rows_written`, indexes included). The free plan allows 100,000 a day
// for the whole ACCOUNT: staging and production share it. The numbers printed
// here are the ones in the README (section "Cost") and in notes/decisions.md.
import { CONTACT_REFRESH_MS, SYNC_INTERVAL_MS } from '@charity-bazaar-pos/domain/sync';
import { beforeEach, describe, expect, it } from 'vitest';
import type { D1Like } from '../src/d1';
import { CLOSING, DAY, type Api, cancelOp, makeApi, newId, openOp, saleOp } from './harness';
import { meter, type MeteredDb } from './meter';

const DAILY_LIMIT = 100_000;
const SECOND = 1000;
const MINUTE = 60 * SECOND;

/** A day of the bazaar, for the estimate. */
export const BAZAAR_DAY = {
  sales: 300,
  terminals: 3,
  hours: 7,
  cancellations: 5,
  /** The closing screen open until everybody is "em dia". */
  closingMinutes: 10,
  /** The panel open on "Hoje" or "Computadores" during the day, all together. */
  panelMinutes: 60,
};

export interface Measured {
  openDay: number;
  joinDay: number;
  sale: number;
  /** A push that also records the contact (at most every 5 minutes per terminal). */
  saleWithContact: number;
  cancel: number;
  emptyCycle: number;
  /** A sync cycle while somebody looks at the terminals (closing screen, panel). */
  cycleWhileLooked: number;
  lookOpens: number;
  lookExtends: number;
  closeDay: number;
}

/** Rows written in a whole day, from the measured unit costs. */
export function dayEstimate(m: Measured, day = BAZAAR_DAY) {
  const cycles = day.terminals * day.hours * (3_600_000 / SYNC_INTERVAL_MS);
  // While looked at, each terminal writes about every 15 s + one cycle.
  const reportsPerMinute = MINUTE / (CONTACT_REFRESH_MS + SYNC_INTERVAL_MS / 2);
  const lookedMinutes = day.closingMinutes + day.panelMinutes;
  const contactOnSales = Math.min(day.sales, day.terminals * day.hours * 12);
  const parts = {
    'abrir o dia (1 abre, 2 entram)': m.openDay + (day.terminals - 1) * m.joinDay,
    [`${day.sales} vendas`]: day.sales * m.sale + contactOnSales * (m.saleWithContact - m.sale),
    [`${day.cancellations} cancelamentos`]: day.cancellations * m.cancel,
    [`${cycles} ciclos de sync sem novidade`]: cycles * m.emptyCycle,
    [`contato com alguém olhando (${lookedMinutes} min)`]: Math.round(
      lookedMinutes * day.terminals * reportsPerMinute * m.cycleWhileLooked +
        2 * m.lookOpens +
        lookedMinutes * m.lookExtends,
    ),
    'fechar o dia': m.closeDay,
  };
  const total = Object.values(parts).reduce((sum, value) => sum + value, 0);
  return { parts, total, percent: (100 * total) / DAILY_LIMIT };
}

export function writesSuite(getDb: () => D1Like) {
  describe('rows written to D1', () => {
    let db: MeteredDb;
    let api: Api;
    beforeEach(async () => {
      db = meter(getDb());
      api = makeApi(db);
      await api.reset();
    });

    const status = (token: string) =>
      api.call('GET', `/api/days/${DAY}/status`, { token }).then((answer) => {
        expect(answer.status).toBe(200);
        return answer;
      });
    const writes = async (run: () => Promise<unknown>): Promise<number> => {
      db.take();
      await run();
      return db.take();
    };
    const fiveItems = () => saleOp({ prices: [500, 1000, 1500, 2000, 3000], number: 1 });

    it('measures a day of the bazaar and stays far from the daily limit', async () => {
      const a = await api.pair('Caixa 1');
      const b = await api.pair('Caixa 2');
      const c = await api.pair('Caixa 3');
      api.advance(10 * MINUTE);

      const m: Partial<Measured> = {};
      m.openDay = await writes(() => api.push(a.token, [openOp()]));
      m.joinDay = await writes(() => api.push(b.token, [openOp({ openingFloatCents: 10_000 })]));
      await api.push(c.token, [openOp()]);

      // A typical sale: 5 pieces, one payment. Right after another push of the same
      // terminal (contact recorded less than 5 minutes ago), and then with the contact.
      api.advance(MINUTE);
      const sale = fiveItems();
      m.sale = await writes(() => api.push(a.token, [sale]));
      api.advance(6 * MINUTE);
      m.saleWithContact = await writes(() => api.push(a.token, [fiveItems()]));
      api.advance(MINUTE);
      m.cancel = await writes(() => api.push(b.token, [cancelOp(sale.sale.id)]));

      // Sync cycles with nothing new: nobody is looking at the terminals.
      const cursor = (await api.pull(a.token)).body.cursor as number;
      let empty = 0;
      for (let cycle = 0; cycle < 30; cycle += 1) {
        api.advance(SYNC_INTERVAL_MS);
        for (const terminal of [a, b, c]) {
          empty += await writes(() => api.pull(terminal.token, cursor));
        }
      }
      m.emptyCycle = empty / 90;

      // The closing screen opens: the terminals are asked to report.
      api.advance(MINUTE);
      m.lookOpens = await writes(() => status(a.token));
      m.cycleWhileLooked = await writes(() => api.pull(b.token, cursor));
      const again = await writes(() => api.pull(b.token, cursor));
      api.advance(70 * SECOND);
      m.lookExtends = await writes(() => status(a.token));
      await api.pull(b.token, cursor);
      await api.pull(c.token, cursor);
      m.closeDay = await writes(async () => {
        await api.call('POST', `/api/days/${DAY}/preview`, {
          token: a.token,
          body: { countedCashCents: 10_000, cardMachineTotals: [], pixCheckedCents: null },
        });
        const closed = await api.call('POST', `/api/days/${DAY}/close`, {
          token: a.token,
          body: { ...CLOSING, requestId: newId('close') },
        });
        expect(closed.status).toBe(200);
      });

      const measured = m as Measured;
      const estimate = dayEstimate(measured);
      console.log('rows_written measured:', JSON.stringify(measured));
      console.log('a day of the bazaar:', JSON.stringify(estimate.parts));
      console.log(`total ${estimate.total} rows = ${estimate.percent.toFixed(1)}% of the limit`);

      // The promise of this version: a cycle with nothing new writes nothing.
      expect(measured.emptyCycle).toBe(0);
      expect(again).toBe(0);
      expect(measured.cycleWhileLooked).toBe(1);
      // Ceilings: a change that writes more must be a decision, not an accident.
      expect(measured.sale).toBeLessThanOrEqual(20);
      expect(measured.cancel).toBeLessThanOrEqual(6);
      expect(measured.lookOpens).toBeLessThanOrEqual(2);
      // Keeping the window open, plus the contact of the terminal that is looking.
      expect(measured.lookExtends).toBeLessThanOrEqual(2);
      expect(estimate.percent).toBeLessThan(10);
    });
  });
}
