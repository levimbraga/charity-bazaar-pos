import { describe, expect, it } from 'vitest';
import {
  DAY_ID,
  T0,
  makeDay,
  makeItem,
  makeMovement,
  makePayment,
  makeSale,
} from './test/factories';
import { SMALL_DIFF_CENTS, checkSalesIntegrity, differenceLevel, summarizeDay } from './closing';
import type { CashMovement, Payment, Sale, SaleItem } from './types';

const day = makeDay({ openingFloatCents: 5000 });

function sale(
  id: string,
  totalCents: number,
  qty: number,
  payments: Payment[],
  overrides: Partial<Sale> = {},
): { sale: Sale; items: SaleItem[]; payments: Payment[] } {
  return {
    sale: makeSale({ id, totalCents, itemCount: qty, ...overrides }),
    items: [makeItem({ saleId: id, priceCents: totalCents / qty, qty })],
    payments,
  };
}

const cash = (id: string, amount: number, received = amount) =>
  makePayment(id, 'cash', amount, { receivedCents: received, changeCents: received - amount });

function summarize(
  entries: ReturnType<typeof sale>[],
  movements: CashMovement[] = [],
  counted: number | null = null,
) {
  return summarizeDay(
    day,
    entries.map((e) => e.sale),
    entries.flatMap((e) => e.items),
    entries.flatMap((e) => e.payments),
    movements,
    { countedCashCents: counted, cardMachineTotals: [], pixCheckedCents: null },
  );
}

describe('summarizeDay', () => {
  it('day without sales', () => {
    expect(summarize([])).toEqual({
      dayId: DAY_ID,
      salesCount: 0,
      itemsCount: 0,
      grossCents: 0,
      byMethod: { cash: 0, debit: 0, credit: 0, pix: 0 },
      changeGivenCents: 0,
      cancelledCount: 0,
      cancelledCents: 0,
      withdrawalsCount: 0,
      withdrawalsCents: 0,
      depositsCount: 0,
      depositsCents: 0,
      openingFloatCents: 5000,
      cash: { expectedCents: 5000, informedCents: null, differenceCents: null, level: null },
      card: { expectedCents: 0, informedCents: null, differenceCents: null, level: null },
      pix: { expectedCents: 0, informedCents: null, differenceCents: null, level: null },
      cardMachineTotals: [],
      byTerminal: [],
      late: { salesCount: 0, grossCents: 0, cancelledCount: 0, movementsCount: 0 },
    });
  });

  it('cash only', () => {
    const s = summarize([
      sale('a', 2000, 2, [cash('a', 2000)]),
      sale('b', 1500, 3, [cash('b', 1500)]),
    ]);
    expect(s.salesCount).toBe(2);
    expect(s.itemsCount).toBe(5);
    expect(s.grossCents).toBe(3500);
    expect(s.byMethod).toEqual({ cash: 3500, debit: 0, credit: 0, pix: 0 });
    expect(s.cash.expectedCents).toBe(8500);
  });

  it('mixed methods, including a split sale', () => {
    const s = summarize([
      sale('a', 1000, 1, [makePayment('a', 'debit', 1000)]),
      sale('b', 2000, 2, [makePayment('b', 'credit', 2000)]),
      sale('c', 3000, 3, [makePayment('c', 'pix', 1000), cash('c', 2000)]),
    ]);
    expect(s.byMethod).toEqual({ cash: 2000, debit: 1000, credit: 2000, pix: 1000 });
    expect(s.grossCents).toBe(6000);
    expect(s.byMethod.cash + s.byMethod.debit + s.byMethod.credit + s.byMethod.pix).toBe(
      s.grossCents,
    );
    expect(s.cash.expectedCents).toBe(7000);
    expect(s.card.expectedCents).toBe(3000);
    expect(s.pix.expectedCents).toBe(1000);
  });

  it('change is already netted out of the expected cash', () => {
    const s = summarize([sale('a', 3700, 1, [cash('a', 3700, 5000)])]);
    expect(s.byMethod.cash).toBe(3700);
    expect(s.changeGivenCents).toBe(1300);
    expect(s.cash.expectedCents).toBe(5000 + 3700);
  });

  it('cancelled sales stay out of every total', () => {
    const s = summarize([
      sale('a', 1000, 1, [cash('a', 1000, 2000)]),
      sale('b', 9000, 9, [cash('b', 9000, 10000)], {
        status: 'cancelled',
        cancelReason: 'Valor errado',
        cancelledAt: T0,
      }),
    ]);
    expect(s.salesCount).toBe(1);
    expect(s.itemsCount).toBe(1);
    expect(s.grossCents).toBe(1000);
    expect(s.byMethod.cash).toBe(1000);
    expect(s.changeGivenCents).toBe(1000);
    expect(s.cancelledCount).toBe(1);
    expect(s.cancelledCents).toBe(9000);
    expect(s.cash.expectedCents).toBe(6000);
  });

  it('ignores sales and movements of other days', () => {
    const other = sale('z', 7000, 1, [cash('z', 7000)], { cashDayId: 'day-2026-12-14' });
    const s = summarize([other], [makeMovement({ cashDayId: 'day-2026-12-14' })]);
    expect(s.grossCents).toBe(0);
    expect(s.cash.expectedCents).toBe(5000);
    expect(s.byTerminal).toEqual([]);
  });

  it('withdrawals leave the drawer, deposits enter it', () => {
    const s = summarize(
      [sale('a', 10000, 1, [cash('a', 10000)])],
      [
        makeMovement({ type: 'withdrawal', amountCents: 8000 }),
        makeMovement({ type: 'withdrawal', amountCents: 1000 }),
        makeMovement({ type: 'deposit', amountCents: 2000 }),
      ],
    );
    expect(s.withdrawalsCount).toBe(2);
    expect(s.withdrawalsCents).toBe(9000);
    expect(s.depositsCount).toBe(1);
    expect(s.depositsCents).toBe(2000);
    // 5000 float + 10000 cash + 2000 deposit - 9000 withdrawals
    expect(s.cash.expectedCents).toBe(8000);
    // movements never count as revenue
    expect(s.grossCents).toBe(10000);
  });

  it('more withdrawn than the drawer held gives a negative expected amount instead of failing', () => {
    const s = summarize([], [makeMovement({ type: 'withdrawal', amountCents: 6000 })], 0);
    expect(s.cash.expectedCents).toBe(-1000);
    expect(s.cash.differenceCents).toBe(1000);
  });

  it('consolidates every terminal and also gives the totals of each one', () => {
    const s = summarize(
      [
        sale('a', 1000, 1, [cash('a', 1000)]),
        sale('b', 2000, 2, [makePayment('b', 'debit', 2000)], {
          terminalId: 'term-b',
          terminalCode: 'B',
        }),
        sale('c', 3000, 3, [makePayment('c', 'pix', 3000)], {
          terminalId: 'term-c',
          terminalCode: 'C',
        }),
        sale('d', 500, 1, [cash('d', 500)], {
          terminalId: 'term-b',
          terminalCode: 'B',
          status: 'cancelled',
          cancelledAt: T0,
          cancelReason: 'Cliente desistiu',
        }),
      ],
      [
        makeMovement({
          terminalId: 'term-c',
          terminalCode: 'C',
          type: 'deposit',
          amountCents: 700,
        }),
      ],
    );
    expect(s.salesCount).toBe(3);
    expect(s.grossCents).toBe(6000);
    expect(s.byTerminal.map((t) => t.terminalCode)).toEqual(['A', 'B', 'C']);
    const [a, b, c] = s.byTerminal;
    expect(a).toMatchObject({ salesCount: 1, grossCents: 1000, itemsCount: 1 });
    expect(a?.byMethod.cash).toBe(1000);
    expect(b).toMatchObject({
      salesCount: 1,
      grossCents: 2000,
      cancelledCount: 1,
      cancelledCents: 500,
    });
    expect(b?.byMethod.debit).toBe(2000);
    expect(c).toMatchObject({
      salesCount: 1,
      grossCents: 3000,
      depositsCount: 1,
      depositsCents: 700,
    });
    // the parts add up to the whole
    expect(s.byTerminal.reduce((sum, t) => sum + t.grossCents, 0)).toBe(s.grossCents);
    expect(s.byTerminal.reduce((sum, t) => sum + t.itemsCount, 0)).toBe(s.itemsCount);
  });

  it('difference: ok, small and large; sign shows missing or extra cash', () => {
    const entries = [sale('a', 1000, 1, [cash('a', 1000)])]; // expected 6000
    expect(summarize(entries, [], 6000).cash).toMatchObject({ differenceCents: 0, level: 'ok' });
    expect(summarize(entries, [], 6500).cash).toMatchObject({
      differenceCents: 500,
      level: 'small',
    });
    expect(summarize(entries, [], 5500).cash).toMatchObject({
      differenceCents: -500,
      level: 'small',
    });
    expect(summarize(entries, [], 6501).cash).toMatchObject({
      differenceCents: 501,
      level: 'large',
    });
    expect(summarize(entries, [], 0).cash).toMatchObject({
      differenceCents: -6000,
      level: 'large',
    });
  });

  it('blind count: what is typed never changes what is expected', () => {
    const entries = [
      sale('a', 1000, 1, [cash('a', 1000)]),
      sale('b', 800, 1, [makePayment('b', 'pix', 800)]),
    ];
    const before = summarize(entries);
    for (const counted of [0, 6000, 123456]) {
      const after = summarize(entries, [], counted);
      expect(after.cash.expectedCents).toBe(before.cash.expectedCents);
      expect({ ...after, cash: before.cash }).toEqual(before);
    }
  });

  it('card machines: one or more totals are added up and compared with debit + credit', () => {
    const entries = [
      sale('a', 1000, 1, [makePayment('a', 'debit', 1000)]),
      sale('b', 2500, 1, [makePayment('b', 'credit', 2500)]),
    ];
    const sales = entries.map((e) => e.sale);
    const items = entries.flatMap((e) => e.items);
    const payments = entries.flatMap((e) => e.payments);
    const one = summarizeDay(day, sales, items, payments, [], {
      countedCashCents: null,
      cardMachineTotals: [{ label: 'Maquininha 1', totalCents: 3500 }],
      pixCheckedCents: null,
    });
    expect(one.card).toEqual({
      expectedCents: 3500,
      informedCents: 3500,
      differenceCents: 0,
      level: 'ok',
    });
    const two = summarizeDay(day, sales, items, payments, [], {
      countedCashCents: null,
      cardMachineTotals: [
        { label: 'Azul', totalCents: 2000 },
        { label: 'Verde', totalCents: 1000 },
      ],
      pixCheckedCents: null,
    });
    expect(two.card).toMatchObject({ informedCents: 3000, differenceCents: -500, level: 'small' });
    expect(two.cardMachineTotals).toHaveLength(2);
    // no machine informed is "not informed", not "zero"
    expect(summarize(entries).card).toMatchObject({ informedCents: null, differenceCents: null });
  });

  it('Pix is optional: compared only when informed', () => {
    const entries = [sale('a', 1500, 1, [makePayment('a', 'pix', 1500)])];
    expect(summarize(entries).pix).toMatchObject({ expectedCents: 1500, differenceCents: null });
    const checked = summarizeDay(
      day,
      entries.map((e) => e.sale),
      entries.flatMap((e) => e.items),
      entries.flatMap((e) => e.payments),
      [],
      { countedCashCents: null, cardMachineTotals: [], pixCheckedCents: 1000 },
    );
    expect(checked.pix).toMatchObject({
      informedCents: 1000,
      differenceCents: -500,
      level: 'small',
    });
  });

  it('records that arrived after the closing are inside the totals and counted apart', () => {
    const s = summarize(
      [
        sale('a', 1000, 1, [cash('a', 1000)]),
        sale('b', 3000, 2, [cash('b', 3000)], { lateAfterClose: true }),
        sale('c', 700, 1, [cash('c', 700)], {
          lateAfterClose: true,
          status: 'cancelled',
          cancelledAt: T0,
          cancelReason: 'Valor errado',
        }),
      ],
      [makeMovement({ lateAfterClose: true, type: 'deposit', amountCents: 100 })],
    );
    expect(s.salesCount).toBe(2);
    expect(s.grossCents).toBe(4000);
    expect(s.cash.expectedCents).toBe(5000 + 4000 + 100);
    expect(s.late).toEqual({
      salesCount: 1,
      grossCents: 3000,
      cancelledCount: 1,
      movementsCount: 1,
    });
  });

  it('uses the amounts stored in a closed day by default', () => {
    const closed = makeDay({
      openingFloatCents: 1000,
      closedAt: T0,
      countedCashCents: 1200,
      cardMachineTotals: [{ label: 'Maquininha 1', totalCents: 0 }],
      pixCheckedCents: 0,
    });
    const s = summarizeDay(closed, [], [], [], []);
    expect(s.cash).toMatchObject({ informedCents: 1200, differenceCents: 200, level: 'small' });
    expect(s.card).toMatchObject({ informedCents: 0, differenceCents: 0, level: 'ok' });
    expect(s.pix).toMatchObject({ informedCents: 0, differenceCents: 0, level: 'ok' });
  });

  it('differenceLevel thresholds', () => {
    expect(differenceLevel(0)).toBe('ok');
    expect(differenceLevel(1)).toBe('small');
    expect(differenceLevel(-SMALL_DIFF_CENTS)).toBe('small');
    expect(differenceLevel(SMALL_DIFF_CENTS + 1)).toBe('large');
    expect(differenceLevel(-SMALL_DIFF_CENTS - 1)).toBe('large');
  });
});

describe('checkSalesIntegrity', () => {
  it('no issues for consistent sales', () => {
    const e = sale('a', 3000, 3, [makePayment('a', 'pix', 1000), makePayment('a', 'debit', 2000)]);
    expect(checkSalesIntegrity([e.sale], e.items, e.payments)).toEqual([]);
  });

  it('reports each kind of problem without fixing anything', () => {
    const e = sale('a', 3000, 3, [makePayment('a', 'pix', 1000)]);
    expect(checkSalesIntegrity([e.sale], e.items, e.payments)).toEqual([
      { saleId: 'a', saleNumber: 1, problem: 'payments_total' },
    ]);
    const wrongItems = [makeItem({ saleId: 'a', priceCents: 1000, qty: 2 })];
    expect(
      checkSalesIntegrity([e.sale], wrongItems, [makePayment('a', 'pix', 3000)]).map(
        (i) => i.problem,
      ),
    ).toEqual(['items_total', 'item_count']);
    expect(checkSalesIntegrity([e.sale], [], []).map((i) => i.problem)).toEqual([
      'payments_total',
      'items_total',
      'item_count',
    ]);
  });

  // Blind spots found by the independent review.
  it('change only exists on cash and has to add up', () => {
    const ok = sale('a', 2000, 2, [
      makePayment('a', 'cash', 2000, { receivedCents: 5000, changeCents: 3000 }),
    ]);
    expect(checkSalesIntegrity([ok.sale], ok.items, ok.payments)).toEqual([]);

    const problems = (payment: ReturnType<typeof makePayment>) =>
      checkSalesIntegrity([ok.sale], ok.items, [payment]).map((issue) => issue.problem);
    expect(
      problems(makePayment('a', 'pix', 2000, { receivedCents: 5000, changeCents: 3000 })),
    ).toEqual(['payment_change']);
    expect(problems(makePayment('a', 'cash', 2000))).toEqual(['payment_change']);
    expect(
      problems(makePayment('a', 'cash', 2000, { receivedCents: 1000, changeCents: 0 })),
    ).toEqual(['payment_change']);
    expect(
      problems(makePayment('a', 'cash', 2000, { receivedCents: 5000, changeCents: 100 })),
    ).toEqual(['payment_change']);
  });

  it('status has to agree with the cancellation time', () => {
    const e = sale('a', 1000, 1, [makePayment('a', 'pix', 1000)]);
    const problems = (changes: Partial<typeof e.sale>) =>
      checkSalesIntegrity([{ ...e.sale, ...changes }], e.items, e.payments).map((i) => i.problem);
    expect(problems({ status: 'cancelled', cancelledAt: null })).toEqual(['status']);
    expect(problems({ status: 'completed', cancelledAt: e.sale.createdAt })).toEqual(['status']);
    expect(problems({ status: 'cancelled', cancelledAt: e.sale.createdAt })).toEqual([]);
  });

  it('finds repeated sale numbers and children without a sale', () => {
    const a = sale('a', 1000, 1, [makePayment('a', 'pix', 1000)]);
    const b = sale('b', 1000, 1, [makePayment('b', 'pix', 1000)]);
    const sameNumber = { ...b.sale, number: a.sale.number };
    expect(
      checkSalesIntegrity(
        [a.sale, sameNumber],
        [...a.items, ...b.items],
        [...a.payments, ...b.payments],
      ),
    ).toEqual([{ saleId: 'b', saleNumber: a.sale.number, problem: 'duplicate_number' }]);
    expect(
      checkSalesIntegrity([a.sale], a.items, [...a.payments, makePayment('ghost', 'pix', 500)]),
    ).toEqual([{ saleId: 'ghost', saleNumber: 0, problem: 'orphan' }]);
  });
});
