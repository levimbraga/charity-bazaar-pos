// Simulates a busy afternoon: 50 random sales (fixed seed) through the real
// repositories, 3 cancellations, then closes the session and compares every
// total with an independent calculation kept by the test itself.
import { beforeEach, describe, expect, it } from 'vitest';
import { at, resetDb } from '../test/db';
import { addCustom, addTier, cartTotal, emptyCart } from '@caixa/domain/cart';
import { addPayment, canFinalize, remaining } from '@caixa/domain/payment';
import type { Cart, PaymentMethod, PriceTier } from '@caixa/domain/v1/types';
import {
  cancelSale,
  checkOpenSessionIntegrity,
  finalizeSale,
  getSessionSalesData,
} from './repo/salesRepo';
import { closeSession, openSession } from './repo/sessionsRepo';
import { listTiers } from './repo/tiersRepo';

/** Small deterministic PRNG (mulberry32). */
function prng(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SEED = 20261215;
const OPENING_FLOAT = 10_000;
const BILLS = [200, 500, 1000, 2000, 5000, 10000, 20000];

interface Expected {
  saleId: string;
  total: number;
  pieces: number;
  byMethod: Record<PaymentMethod, number>;
  change: number;
  cancelled: boolean;
}

describe('simulation of 50 sales', () => {
  let tiers: PriceTier[];
  beforeEach(async () => {
    await resetDb();
    tiers = await listTiers();
  });

  it('closes the session with no difference and every total matching', async () => {
    const random = prng(SEED);
    const int = (min: number, max: number) => min + Math.floor(random() * (max - min + 1));
    const pick = <T>(list: readonly T[]): T => list[int(0, list.length - 1)] as T;

    const session = await openSession(
      { registerName: 'Caixa 1', operatorName: 'Simulação', openingFloatCents: OPENING_FLOAT },
      at(0),
    );

    const expected: Expected[] = [];
    const scenarios = new Set<string>();
    let lineSeq = 0;

    for (let n = 1; n <= 50; n++) {
      // --- items: 1 to 12 pieces, tiers and custom amounts ---------------------
      let cart: Cart = emptyCart();
      let total = 0;
      const pieces = int(1, 12);
      for (let i = 0; i < pieces; i++) {
        if (random() < 0.2) {
          const price = int(1, 80) * 50; // R$ 0,50 to R$ 40,00
          cart = addCustom(cart, price, `l${++lineSeq}`);
          total += price;
        } else {
          const tier = pick(tiers);
          cart = addTier(cart, tier, `l${++lineSeq}`);
          total += tier.priceCents;
        }
      }
      expect(cartTotal(cart)).toBe(total);

      // --- payment: every method, splits and change ---------------------------
      const byMethod: Record<PaymentMethod, number> = { cash: 0, debit: 0, credit: 0, pix: 0 };
      let change = 0;
      const payCash = (received: number) => {
        const due = remaining(cart);
        cart = addPayment(cart, { method: 'cash', receivedCents: received });
        byMethod.cash += Math.min(received, due);
        change += Math.max(0, received - due);
      };
      const payOther = (method: Exclude<PaymentMethod, 'cash'>, amount?: number) => {
        const due = remaining(cart);
        cart = addPayment(cart, { method, amountCents: amount });
        byMethod[method] += amount ?? due;
      };
      /** A plausible amount handed over: exact, or the next bill(s) above. */
      const cashFor = (due: number) => {
        if (random() < 0.3) return due;
        const bill = pick(BILLS);
        return Math.ceil(due / bill) * bill;
      };

      const scenario = pick([
        'cash',
        'cash',
        'cash',
        'debit',
        'credit',
        'pix',
        'pix+cash',
        'cash+debit',
        'pix+credit',
        'three-way',
      ] as const);
      scenarios.add(scenario);
      const part = () => (total > 100 ? int(1, Math.floor(total / 100) - 1) * 100 : 0);
      switch (scenario) {
        case 'cash':
          payCash(cashFor(total));
          break;
        case 'debit':
        case 'credit':
        case 'pix':
          payOther(scenario);
          break;
        case 'pix+cash': {
          const pix = part();
          if (pix > 0) payOther('pix', pix);
          payCash(cashFor(remaining(cart)));
          break;
        }
        case 'cash+debit': {
          const cash = part();
          if (cash > 0) payCash(cash); // less than the total: partial cash, no change
          payOther('debit');
          break;
        }
        case 'pix+credit': {
          const pix = part();
          if (pix > 0) payOther('pix', pix);
          payOther('credit');
          break;
        }
        case 'three-way': {
          const first = part();
          if (first > 0) payOther('pix', first);
          const due = remaining(cart);
          const second = due > 100 ? int(1, Math.floor(due / 100) - 1) * 100 : 0;
          if (second > 0) payOther('debit', second);
          payCash(cashFor(remaining(cart)));
          break;
        }
      }
      expect(canFinalize(cart)).toBe(true);

      const sale = await finalizeSale(cart, at(n * 60_000));
      expect(sale.number).toBe(n);
      expect(sale.totalCents).toBe(total);
      expected.push({ saleId: sale.id, total, pieces, byMethod, change, cancelled: false });
    }

    // the fixed seed must exercise every scenario, otherwise the test proves less than it claims
    expect(scenarios.size).toBe(8);
    expect(expected.some((e) => e.change > 0)).toBe(true);

    // --- 3 cancellations ------------------------------------------------------
    const toCancel = new Set<number>();
    while (toCancel.size < 3) toCancel.add(int(0, expected.length - 1));
    for (const index of toCancel) {
      const entry = expected[index]!;
      await cancelSale(entry.saleId, 'Cliente desistiu', at(51 * 60_000));
      entry.cancelled = true;
    }

    // --- independent totals ---------------------------------------------------
    const kept = expected.filter((e) => !e.cancelled);
    const dropped = expected.filter((e) => e.cancelled);
    const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
    const methodTotal = (method: PaymentMethod) => sum(kept.map((e) => e.byMethod[method]));
    const expectedCash = OPENING_FLOAT + methodTotal('cash');

    expect(await checkOpenSessionIntegrity()).toEqual([]);

    const { summary } = await closeSession({ countedCashCents: expectedCash }, at(60 * 60_000));

    expect(summary.salesCount).toBe(47);
    expect(summary.cancelledCount).toBe(3);
    expect(summary.grossCents).toBe(sum(kept.map((e) => e.total)));
    expect(summary.itemsCount).toBe(sum(kept.map((e) => e.pieces)));
    expect(summary.cancelledCents).toBe(sum(dropped.map((e) => e.total)));
    expect(summary.byMethod).toEqual({
      cash: methodTotal('cash'),
      debit: methodTotal('debit'),
      credit: methodTotal('credit'),
      pix: methodTotal('pix'),
    });
    expect(summary.changeGivenCents).toBe(sum(kept.map((e) => e.change)));
    expect(summary.expectedCashCents).toBe(expectedCash);
    expect(summary.differenceCents).toBe(0);
    expect(summary.differenceLevel).toBe('ok');
    // every real is accounted for by exactly one payment method
    expect(sum(Object.values(summary.byMethod))).toBe(summary.grossCents);

    // --- and the stored records agree with the test's own bookkeeping -----------
    const stored = await getSessionSalesData(session.id);
    expect(stored.sales).toHaveLength(50);
    expect(stored.sales.map((s) => s.number)).toEqual(Array.from({ length: 50 }, (_, i) => i + 1));
    for (const entry of expected) {
      const sale = stored.sales.find((s) => s.id === entry.saleId)!;
      expect(sale.status).toBe(entry.cancelled ? 'cancelled' : 'completed');
      const paid = stored.payments.filter((p) => p.saleId === sale.id);
      expect(sum(paid.map((p) => p.amountCents))).toBe(entry.total);
      expect(sum(paid.map((p) => p.changeCents ?? 0))).toBe(entry.change);
      const items = stored.items.filter((i) => i.saleId === sale.id);
      expect(sum(items.map((i) => i.priceCents * i.qty))).toBe(entry.total);
      expect(sum(items.map((i) => i.qty))).toBe(entry.pieces);
    }
  });
});
