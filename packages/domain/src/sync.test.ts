import { describe, expect, it } from 'vitest';
import {
  TERMINAL_STALE_MS,
  canCancel,
  closeBlockers,
  recordsFromBundle,
  saleBundleProblems,
  saleCreateOp,
  sameSale,
  terminalReadiness,
  toWireMovement,
  toWireSale,
  type SaleCreateOp,
  type TerminalStatus,
} from './sync';
import { T0, makeItem, makeMovement, makePayment, makeSale } from './test/factories';

const at = (ms: number) => new Date(Date.parse(T0) + ms).toISOString();

function status(overrides: Partial<TerminalStatus> = {}): TerminalStatus {
  return {
    terminalId: 'term-a',
    name: 'Caixa 1',
    shortCode: 'A',
    lastSeenAt: T0,
    pendingCount: 0,
    leftAt: null,
    active: true,
    absent: false,
    ...overrides,
  };
}

describe('terminalReadiness', () => {
  it('ready: nothing to send and in contact just now', () => {
    expect(terminalReadiness(status(), at(20_000))).toBe('ready');
    expect(terminalReadiness(status(), at(TERMINAL_STALE_MS))).toBe('ready');
  });

  it('pending: it said it still has operations to send', () => {
    expect(terminalReadiness(status({ pendingCount: 4 }), at(1_000))).toBe('pending');
    // pending wins even when the terminal left cleanly afterwards
    expect(terminalReadiness(status({ pendingCount: 4, leftAt: at(5) }), at(1_000))).toBe(
      'pending',
    );
  });

  it('stale: no contact for a while, we cannot know what it holds', () => {
    expect(terminalReadiness(status(), at(TERMINAL_STALE_MS + 1))).toBe('stale');
    expect(terminalReadiness(status({ lastSeenAt: null }), at(0))).toBe('stale');
  });

  it('checking: asked to report a moment ago; it blocks a plain closing until it answers', () => {
    const asked = status({ checking: true, lastSeenAt: at(-3 * 3_600_000) });
    expect(terminalReadiness(asked, at(0))).toBe('checking');
    expect(terminalReadiness({ ...asked, pendingCount: 2 }, at(0))).toBe('pending');
    expect(closeBlockers([asked, status()], at(1_000))).toEqual([asked]);
  });

  it('a terminal that closed the app with everything sent stays ready', () => {
    const left = status({ leftAt: at(1_000), lastSeenAt: at(1_000) });
    expect(terminalReadiness(left, at(3 * 3_600_000))).toBe('ready');
    // it came back after leaving: the old goodbye no longer counts
    const back = status({ leftAt: at(1_000), lastSeenAt: at(60_000) });
    expect(terminalReadiness(back, at(3 * 3_600_000))).toBe('stale');
  });

  it('absent: no contact on this day, even after leaving cleanly the day before', () => {
    const left = status({ leftAt: at(1_000), lastSeenAt: at(1_000), absent: true });
    expect(terminalReadiness(left, at(3 * 3_600_000))).toBe('absent');
    // what it said it still had to send matters more
    expect(terminalReadiness({ ...left, pendingCount: 2 }, at(0))).toBe('pending');
    // a question for the person, not a closing with something pending
    expect(closeBlockers([left], at(3 * 3_600_000))).toEqual([]);
  });

  it('closeBlockers lists who is not ready', () => {
    const all = [
      status({ terminalId: 'a' }),
      status({ terminalId: 'b', lastSeenAt: at(-20_000) }),
      status({ terminalId: 'c', pendingCount: 4, lastSeenAt: at(-360_000) }),
      status({ terminalId: 'd', lastSeenAt: at(-600_000) }),
    ];
    expect(closeBlockers(all, at(0)).map((s) => s.terminalId)).toEqual(['c', 'd']);
    expect(closeBlockers([], at(0))).toEqual([]);
  });
});

function op(change: (op: SaleCreateOp) => void = () => {}): SaleCreateOp {
  const sale = makeSale({ id: 'sale-0001', totalCents: 3700, itemCount: 4, number: 3 });
  const created = saleCreateOp(
    'op-000001',
    sale,
    [
      makeItem({ id: 'item-0002', saleId: sale.id, priceCents: 1000, qty: 1, position: 1 }),
      makeItem({ id: 'item-0001', saleId: sale.id, priceCents: 900, qty: 3, position: 0 }),
    ],
    [
      {
        ...makePayment(sale.id, 'cash', 2700, { receivedCents: 5000, changeCents: 2300 }),
        position: 1,
      },
      { ...makePayment(sale.id, 'pix', 1000), position: 0 },
    ],
  );
  change(created);
  return created;
}

describe('sale on the wire', () => {
  it('travels whole, ordered, and without what the server decides (terminal, status)', () => {
    const created = op();
    expect(created.type).toBe('sale.create');
    expect(created.sale).toEqual({
      id: 'sale-0001',
      cashDayId: 'day-2026-12-15',
      number: 3,
      operatorName: 'Maria',
      totalCents: 3700,
      itemCount: 4,
      createdAt: T0,
    });
    expect(created.items.map((item) => item.position)).toEqual([0, 1]);
    expect(created.payments.map((payment) => payment.method)).toEqual(['pix', 'cash']);
    expect(Object.keys(created.items[0] ?? {})).toEqual([
      'id',
      'tierId',
      'label',
      'priceCents',
      'qty',
      'position',
    ]);
  });

  it('a consistent sale has no problems', () => {
    expect(saleBundleProblems(op())).toEqual([]);
  });

  it('reports payments, items, piece count and change that do not add up', () => {
    expect(saleBundleProblems(op((o) => (o.sale.totalCents = 3800)))).toEqual([
      'payments_total',
      'items_total',
    ]);
    expect(saleBundleProblems(op((o) => o.payments.pop()))).toEqual(['payments_total']);
    expect(saleBundleProblems(op((o) => o.items.pop()))).toEqual(['items_total', 'item_count']);
    expect(saleBundleProblems(op((o) => (o.sale.itemCount = 9)))).toEqual(['item_count']);
    expect(
      saleBundleProblems(
        op((o) => {
          const cash = o.payments[1];
          if (cash) cash.changeCents = 1;
        }),
      ),
    ).toEqual(['payment_change']);
    expect(
      saleBundleProblems(
        op((o) => {
          const pix = o.payments[0];
          if (pix) pix.changeCents = 0;
        }),
      ),
    ).toEqual(['payment_change']);
  });

  it('comes back from the server as local records linked to the sale', () => {
    const created = op();
    const sale = makeSale({ id: 'sale-0001', syncedAt: at(5_000), updatedAt: at(2_000) });
    const records = recordsFromBundle({ sale, items: created.items, payments: created.payments });
    expect(records.sale).toBe(sale);
    expect(records.items).toHaveLength(2);
    expect(records.items[0]).toMatchObject({
      saleId: 'sale-0001',
      createdAt: sale.createdAt,
      syncedAt: at(5_000),
    });
    expect(records.payments[1]).toMatchObject({
      saleId: 'sale-0001',
      method: 'cash',
      changeCents: 2300,
    });
  });

  it('a resend of the same sale is recognised; a different sale under the same id is not', () => {
    const stored = makeSale({ id: 'sale-0001', totalCents: 3700, itemCount: 4, number: 3 });
    expect(sameSale(stored, toWireSale(stored))).toBe(true);
    expect(sameSale(stored, { ...toWireSale(stored), totalCents: 100 })).toBe(false);
    expect(sameSale(stored, { ...toWireSale(stored), number: 4 })).toBe(false);
    expect(sameSale(stored, { ...toWireSale(stored), cashDayId: 'day-2026-12-16' })).toBe(false);
  });

  it('one-way transition: only a completed sale can be cancelled', () => {
    expect(canCancel({ status: 'completed' })).toBe(true);
    expect(canCancel({ status: 'cancelled' })).toBe(false);
  });

  it('a movement travels without what the server decides', () => {
    expect(toWireMovement(makeMovement({ id: 'mov-00001' }))).toEqual({
      id: 'mov-00001',
      cashDayId: 'day-2026-12-15',
      type: 'withdrawal',
      amountCents: 5000,
      reason: 'Depósito no banco',
      operatorName: 'Maria',
      createdAt: T0,
    });
  });
});
