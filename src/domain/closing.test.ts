import { describe, expect, it } from 'vitest';
import { makeItem, makePayment, makeSale, makeSession } from '../test/factories';
import {
  SMALL_DIFF_CENTS,
  checkSalesIntegrity,
  differenceLevel,
  summarizeSession,
} from './closing';
import type { Payment, Sale, SaleItem } from './types';

const session = makeSession({ id: 's1', openingFloatCents: 5000 });

function sale(
  id: string,
  totalCents: number,
  qty: number,
  payments: Payment[],
  overrides: Partial<Sale> = {},
): { sale: Sale; items: SaleItem[]; payments: Payment[] } {
  return {
    sale: makeSale({ id, sessionId: 's1', totalCents, itemCount: qty, ...overrides }),
    items: [makeItem({ saleId: id, priceCents: totalCents / qty, qty })],
    payments,
  };
}

function summarize(entries: ReturnType<typeof sale>[], counted: number | null = null) {
  return summarizeSession(
    session,
    entries.map((e) => e.sale),
    entries.flatMap((e) => e.items),
    entries.flatMap((e) => e.payments),
    counted,
  );
}

describe('summarizeSession', () => {
  it('session without sales', () => {
    expect(summarize([])).toEqual({
      salesCount: 0,
      itemsCount: 0,
      grossCents: 0,
      byMethod: { cash: 0, debit: 0, credit: 0, pix: 0 },
      changeGivenCents: 0,
      cancelledCount: 0,
      cancelledCents: 0,
      openingFloatCents: 5000,
      expectedCashCents: 5000,
      countedCashCents: null,
      differenceCents: null,
      differenceLevel: null,
    });
  });

  it('cash only', () => {
    const s = summarize([
      sale('a', 2000, 2, [makePayment('a', 'cash', 2000, { receivedCents: 2000, changeCents: 0 })]),
      sale('b', 1500, 3, [makePayment('b', 'cash', 1500, { receivedCents: 1500, changeCents: 0 })]),
    ]);
    expect(s.salesCount).toBe(2);
    expect(s.itemsCount).toBe(5);
    expect(s.grossCents).toBe(3500);
    expect(s.byMethod).toEqual({ cash: 3500, debit: 0, credit: 0, pix: 0 });
    expect(s.expectedCashCents).toBe(8500);
  });

  it('mixed methods, including a split sale', () => {
    const s = summarize([
      sale('a', 1000, 1, [makePayment('a', 'debit', 1000)]),
      sale('b', 2000, 2, [makePayment('b', 'credit', 2000)]),
      sale('c', 3000, 3, [
        makePayment('c', 'pix', 1000),
        makePayment('c', 'cash', 2000, { receivedCents: 2000, changeCents: 0 }),
      ]),
    ]);
    expect(s.byMethod).toEqual({ cash: 2000, debit: 1000, credit: 2000, pix: 1000 });
    expect(s.grossCents).toBe(6000);
    expect(s.byMethod.cash + s.byMethod.debit + s.byMethod.credit + s.byMethod.pix).toBe(
      s.grossCents,
    );
    expect(s.expectedCashCents).toBe(7000);
  });

  it('change is already netted out of the expected cash', () => {
    const s = summarize([
      sale('a', 3700, 1, [
        makePayment('a', 'cash', 3700, { receivedCents: 5000, changeCents: 1300 }),
      ]),
    ]);
    expect(s.byMethod.cash).toBe(3700);
    expect(s.changeGivenCents).toBe(1300);
    expect(s.expectedCashCents).toBe(5000 + 3700);
  });

  it('cancelled sales stay out of every total', () => {
    const s = summarize([
      sale('a', 1000, 1, [
        makePayment('a', 'cash', 1000, { receivedCents: 2000, changeCents: 1000 }),
      ]),
      sale(
        'b',
        9000,
        9,
        [makePayment('b', 'cash', 9000, { receivedCents: 10000, changeCents: 1000 })],
        { status: 'cancelled', cancelReason: 'Valor errado', cancelledAt: session.openedAt },
      ),
    ]);
    expect(s.salesCount).toBe(1);
    expect(s.itemsCount).toBe(1);
    expect(s.grossCents).toBe(1000);
    expect(s.byMethod.cash).toBe(1000);
    expect(s.changeGivenCents).toBe(1000);
    expect(s.cancelledCount).toBe(1);
    expect(s.cancelledCents).toBe(9000);
    expect(s.expectedCashCents).toBe(6000);
  });

  it('ignores sales of other sessions', () => {
    const other = sale('z', 7000, 1, [makePayment('z', 'cash', 7000)], { sessionId: 'other' });
    expect(summarize([other]).grossCents).toBe(0);
    expect(summarize([other]).expectedCashCents).toBe(5000);
  });

  it('difference: ok, small and large; sign shows missing or extra cash', () => {
    const entries = [sale('a', 1000, 1, [makePayment('a', 'cash', 1000)])]; // expected 6000
    expect(summarize(entries, 6000)).toMatchObject({ differenceCents: 0, differenceLevel: 'ok' });
    expect(summarize(entries, 6500)).toMatchObject({
      differenceCents: 500,
      differenceLevel: 'small',
    });
    expect(summarize(entries, 5500)).toMatchObject({
      differenceCents: -500,
      differenceLevel: 'small',
    });
    expect(summarize(entries, 6501)).toMatchObject({
      differenceCents: 501,
      differenceLevel: 'large',
    });
    expect(summarize(entries, 0)).toMatchObject({
      differenceCents: -6000,
      differenceLevel: 'large',
    });
  });

  it('uses the counted cash stored in a closed session by default', () => {
    const closed = makeSession({ id: 's1', openingFloatCents: 1000, countedCashCents: 1200 });
    const s = summarizeSession(closed, [], [], []);
    expect(s).toMatchObject({
      countedCashCents: 1200,
      differenceCents: 200,
      differenceLevel: 'small',
    });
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
    const sameNumber = { ...b.sale, sessionId: a.sale.sessionId, number: a.sale.number };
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
