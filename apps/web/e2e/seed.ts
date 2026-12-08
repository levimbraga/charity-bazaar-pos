// Days that already happened, written straight into the test server the way a
// computer of the cash register would have sent them. Used by the screenshots
// of the panel, which need a month that looks like a real one.
import { server } from './fixtures';

type Method = 'cash' | 'debit' | 'credit' | 'pix';

let counter = 0;
const id = (prefix: string) => `${prefix}-seed-${String(++counter).padStart(8, '0')}`;

/** 'YYYY-MM-DD' in the bazaar's time zone, `daysAgo` days before today. */
export function dayKey(daysAgo: number): string {
  const date = new Date(Date.now() - daysAgo * 24 * 60 * 60 * 1000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(date);
}

export const dayIdOf = (key: string) => `day-${key}`;

function saleOp(dayId: string, number: number, prices: number[], method: Method, at: string) {
  const total = prices.reduce((sum, price) => sum + price, 0);
  return {
    opId: id('op'),
    type: 'sale.create',
    sale: {
      id: id('sale'),
      cashDayId: dayId,
      number,
      operatorName: number % 2 === 0 ? 'Cida' : 'Maria',
      totalCents: total,
      itemCount: prices.length,
      createdAt: at,
    },
    items: prices.map((priceCents, position) => ({
      id: id('item'),
      tierId: null,
      label: `R$ ${priceCents / 100}`,
      priceCents,
      qty: 1,
      position,
    })),
    payments: [
      {
        id: id('pay'),
        method,
        amountCents: total,
        receivedCents: method === 'cash' ? total : null,
        changeCents: method === 'cash' ? 0 : null,
        position: 0,
      },
    ],
  };
}

export interface SeedDay {
  daysAgo: number;
  /** One sale each: [pieces in cents, method]. */
  sales: [number[], Method][];
  /** Left out: the day stays open (forgotten, or today). */
  close?: { countedCashCents: number | null; notes?: string };
}

const FLOAT_CENTS = 5000;

/** Links one computer through the API and sends the given days. Returns its token. */
export async function seedDays(terminalName: string, days: SeedDay[]): Promise<string> {
  const api = server();
  const { token } = await api.call<{ token: string }>('POST', '/api/pair', {
    data: { code: await api.pairingCode(), name: terminalName },
  });
  for (const day of days) {
    const key = dayKey(day.daysAgo);
    const dayId = dayIdOf(key);
    // Today's day opened a little while ago; the others at 9 in the morning (12:00 UTC).
    const openedAt =
      day.daysAgo === 0
        ? new Date(Date.now() - 20 * 60 * 1000).toISOString()
        : `${key}T12:00:00.000Z`;
    const ops = [
      {
        opId: id('op'),
        type: 'day.open',
        dayId,
        openingFloatCents: FLOAT_CENTS,
        openedBy: 'Maria',
        openedAt,
      },
      ...day.sales.map(([prices, method], index) =>
        saleOp(
          dayId,
          index + 1,
          prices,
          method,
          new Date(Date.parse(openedAt) + (index + 1) * 60 * 1000).toISOString(),
        ),
      ),
    ];
    await api.call('POST', '/api/sync/push', {
      token,
      data: { ops, pending: 0, clientTime: new Date().toISOString() },
    });
    if (day.close) {
      await api.call('POST', `/api/days/${dayId}/close`, {
        data: {
          countedCashCents: day.close.countedCashCents,
          cardMachineTotals: [],
          pixCheckedCents: null,
          closingNotes: day.close.notes ?? '',
          closedBy: 'Maria',
          recounts: 0,
          force: true,
        },
      });
    }
  }
  return token;
}

const cash = (sales: SeedDay['sales']) =>
  FLOAT_CENTS +
  sales
    .filter(([, method]) => method === 'cash')
    .reduce((sum, [prices]) => sum + prices.reduce((a, b) => a + b, 0), 0);

/** About two weeks of a small bazaar: closed days, one forgotten open, and today going on. */
export async function seedBusyMonth(): Promise<void> {
  const busy: SeedDay['sales'] = [
    [[1000, 500, 500], 'cash'],
    [[3000, 2000], 'pix'],
    [[1500], 'debit'],
    [[2000, 1000, 1000], 'credit'],
    [[500, 500], 'cash'],
    [[3000], 'pix'],
  ];
  const calm: SeedDay['sales'] = [
    [[1000, 1000], 'cash'],
    [[1500, 500], 'pix'],
    [[2000], 'debit'],
  ];
  await seedDays('Caixa 1', [
    { daysAgo: 38, sales: calm, close: { countedCashCents: cash(calm) } },
    { daysAgo: 35, sales: busy, close: { countedCashCents: cash(busy) } },
    { daysAgo: 6, sales: busy, close: { countedCashCents: cash(busy) } },
    {
      daysAgo: 4,
      sales: calm,
      close: { countedCashCents: cash(calm) - 500, notes: 'Faltou troco no fim do dia.' },
    },
    { daysAgo: 3, sales: busy, close: { countedCashCents: cash(busy) + 200 } },
    { daysAgo: 1, sales: calm },
    { daysAgo: 0, sales: busy.slice(0, 4) },
  ]);
}
