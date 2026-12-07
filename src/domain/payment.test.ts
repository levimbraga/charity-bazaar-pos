import { describe, expect, it } from 'vitest';
import { makeTier } from '../test/factories';
import { addCustom, addTier, emptyCart } from './cart';
import { AlreadyPaidError, InvalidPaymentError } from './errors';
import {
  addPayment,
  canFinalize,
  cashSuggestions,
  clearPayments,
  paidTotal,
  previewCash,
  receiveCash,
  remaining,
  remainingBeforeCash,
  removePayment,
  totalChange,
} from './payment';
import type { Cart } from './types';

/** Cart worth R$ 37,00: 2 x R$ 10 + R$ 5 + custom R$ 12. */
function cart37(): Cart {
  const t10 = makeTier({ id: 't10', priceCents: 1000 });
  const t5 = makeTier({ id: 't5', priceCents: 500 });
  let cart = addTier(emptyCart(), t10, 'a');
  cart = addTier(cart, t10, 'a2');
  cart = addTier(cart, t5, 'b');
  return addCustom(cart, 1200, 'c');
}

describe('cash', () => {
  it('cash only, with change', () => {
    const cart = addPayment(cart37(), { method: 'cash', receivedCents: 5000 });
    expect(cart.payments).toEqual([
      { method: 'cash', amountCents: 3700, receivedCents: 5000, changeCents: 1300 },
    ]);
    expect(remaining(cart)).toBe(0);
    expect(totalChange(cart)).toBe(1300);
    expect(canFinalize(cart)).toBe(true);
  });

  it('exact cash has no change', () => {
    const cart = addPayment(cart37(), { method: 'cash', receivedCents: 3700 });
    expect(cart.payments[0]).toMatchObject({ amountCents: 3700, changeCents: 0 });
    expect(totalChange(cart)).toBe(0);
    expect(canFinalize(cart)).toBe(true);
  });

  it('insufficient cash becomes a partial payment', () => {
    const cart = addPayment(cart37(), { method: 'cash', receivedCents: 2000 });
    expect(cart.payments[0]).toEqual({
      method: 'cash',
      amountCents: 2000,
      receivedCents: 2000,
      changeCents: 0,
    });
    expect(remaining(cart)).toBe(1700);
    expect(canFinalize(cart)).toBe(false);
  });

  it.each([0, -1, 10.5, undefined])('rejects received = %s', (receivedCents) => {
    expect(() => addPayment(cart37(), { method: 'cash', receivedCents })).toThrow(
      InvalidPaymentError,
    );
  });

  it('previewCash', () => {
    expect(previewCash(3700, 5000)).toEqual({
      amountCents: 3700,
      changeCents: 1300,
      missingCents: 0,
    });
    expect(previewCash(3700, 3700)).toEqual({ amountCents: 3700, changeCents: 0, missingCents: 0 });
    expect(previewCash(3700, 2000)).toEqual({
      amountCents: 2000,
      changeCents: 0,
      missingCents: 1700,
    });
  });
});

describe('card and Pix', () => {
  it.each(['debit', 'credit', 'pix'] as const)('%s defaults to the remaining amount', (method) => {
    const cart = addPayment(cart37(), { method });
    expect(cart.payments).toEqual([
      { method, amountCents: 3700, receivedCents: null, changeCents: null },
    ]);
    expect(canFinalize(cart)).toBe(true);
    expect(totalChange(cart)).toBe(0);
  });

  it('debit above the remaining amount is an error', () => {
    expect(() => addPayment(cart37(), { method: 'debit', amountCents: 3701 })).toThrow(
      InvalidPaymentError,
    );
  });

  it.each([0, -5, 1.5])('rejects amount %s', (amountCents) => {
    expect(() => addPayment(cart37(), { method: 'pix', amountCents })).toThrow(InvalidPaymentError);
  });
});

describe('split payments', () => {
  it('Pix + cash with change', () => {
    let cart = addPayment(cart37(), { method: 'pix', amountCents: 1000 });
    expect(remaining(cart)).toBe(2700);
    expect(canFinalize(cart)).toBe(false);
    cart = addPayment(cart, { method: 'cash', receivedCents: 5000 });
    expect(cart.payments[1]).toEqual({
      method: 'cash',
      amountCents: 2700,
      receivedCents: 5000,
      changeCents: 2300,
    });
    expect(paidTotal(cart)).toBe(3700);
    expect(totalChange(cart)).toBe(2300);
    expect(canFinalize(cart)).toBe(true);
  });

  it('partial cash + debit for the rest', () => {
    let cart = addPayment(cart37(), { method: 'cash', receivedCents: 2000 });
    cart = addPayment(cart, { method: 'debit' });
    expect(cart.payments.map((p) => p.amountCents)).toEqual([2000, 1700]);
    expect(canFinalize(cart)).toBe(true);
  });

  it('a payment after the sale is fully paid is an error', () => {
    const cart = addPayment(cart37(), { method: 'credit' });
    expect(() => addPayment(cart, { method: 'pix' })).toThrow(AlreadyPaidError);
    expect(() => addPayment(cart, { method: 'cash', receivedCents: 100 })).toThrow(
      AlreadyPaidError,
    );
    expect(() => addPayment(emptyCart(), { method: 'pix' })).toThrow(AlreadyPaidError);
  });

  it('removePayment and clearPayments', () => {
    let cart = addPayment(cart37(), { method: 'pix', amountCents: 1000 });
    cart = addPayment(cart, { method: 'debit', amountCents: 700 });
    cart = removePayment(cart, 0);
    expect(cart.payments.map((p) => p.method)).toEqual(['debit']);
    expect(removePayment(cart, 5)).toBe(cart);
    expect(removePayment(cart, -1)).toBe(cart);
    expect(clearPayments(cart).payments).toEqual([]);
    const untouched = cart37();
    expect(clearPayments(untouched)).toBe(untouched);
  });

  // Review finding: the cash line kept "change 30" after the debit before it was removed.
  it('removing a payment works the cash out again', () => {
    let cart = addPayment(cart37(), { method: 'debit', amountCents: 2000 });
    cart = addPayment(cart, { method: 'cash', receivedCents: 5000 }); // covers 17, change 33
    expect(totalChange(cart)).toBe(3300);
    cart = removePayment(cart, 0);
    expect(cart.payments).toEqual([
      { method: 'cash', amountCents: 3700, receivedCents: 5000, changeCents: 1300 },
    ]);
    expect(canFinalize(cart)).toBe(true);
  });

  it('removing a payment can leave the cash short, never with phantom change', () => {
    let cart = addPayment(cart37(), { method: 'pix', amountCents: 3000 });
    cart = addPayment(cart, { method: 'cash', receivedCents: 1000 }); // covers 7, change 3
    cart = removePayment(cart, 0);
    expect(cart.payments).toEqual([
      { method: 'cash', amountCents: 1000, receivedCents: 1000, changeCents: 0 },
    ]);
    expect(remaining(cart)).toBe(2700);
  });
});

// UX review finding: "10" typed for "100", then "100", used to give change for 110.
describe('receiveCash: the cash is handed over once', () => {
  it('a second cash amount replaces the first instead of adding to it', () => {
    const short = receiveCash(cart37(), 1000);
    expect(remaining(short)).toBe(2700);
    const fixed = receiveCash(short, 10000);
    expect(fixed.payments).toEqual([
      { method: 'cash', amountCents: 3700, receivedCents: 10000, changeCents: 6300 },
    ]);
    expect(totalChange(fixed)).toBe(6300);
    expect(canFinalize(fixed)).toBe(true);
  });

  it('keeps cards and Pix and works the cash out against what they leave', () => {
    const withPix = addPayment(cart37(), { method: 'pix', amountCents: 2000 });
    const withCash = receiveCash(receiveCash(withPix, 500), 5000);
    expect(withCash.payments).toEqual([
      { method: 'pix', amountCents: 2000, receivedCents: null, changeCents: null },
      { method: 'cash', amountCents: 1700, receivedCents: 5000, changeCents: 3300 },
    ]);
    expect(remainingBeforeCash(withCash)).toBe(1700);
    expect(remainingBeforeCash(cart37())).toBe(3700);
  });

  it('refuses cash when the cards already cover the sale, and invalid amounts', () => {
    const paid = addPayment(cart37(), { method: 'debit' });
    expect(() => receiveCash(paid, 1000)).toThrow(AlreadyPaidError);
    expect(() => receiveCash(cart37(), 0)).toThrow(InvalidPaymentError);
  });
});

describe('canFinalize', () => {
  it('needs at least one line', () => {
    expect(canFinalize(emptyCart())).toBe(false);
  });

  it('needs the full amount paid', () => {
    expect(canFinalize(cart37())).toBe(false);
    expect(canFinalize(addPayment(cart37(), { method: 'pix', amountCents: 3699 }))).toBe(false);
    expect(canFinalize(addPayment(cart37(), { method: 'pix' }))).toBe(true);
  });

  it('refuses corrupted drafts', () => {
    const base = cart37();
    const zeroPayment: Cart = {
      lines: base.lines,
      payments: [
        { method: 'pix', amountCents: 3700, receivedCents: null, changeCents: null },
        { method: 'debit', amountCents: 0, receivedCents: null, changeCents: null },
      ],
    };
    expect(canFinalize(zeroPayment)).toBe(false);
    const overpaid: Cart = {
      lines: base.lines,
      payments: [{ method: 'pix', amountCents: 4000, receivedCents: null, changeCents: null }],
    };
    expect(remaining(overpaid)).toBe(-300);
    expect(canFinalize(overpaid)).toBe(false);
    const badLine: Cart = {
      lines: [{ lineId: 'x', tierId: null, label: 'x', priceCents: 0, qty: 1 }],
      payments: [],
    };
    expect(canFinalize(badLine)).toBe(false);
  });
});

describe('cashSuggestions', () => {
  it.each([
    [300, [300, 500, 1000, 2000, 5000]],
    [3700, [3700, 4000, 5000, 10000, 20000]],
    [5000, [5000, 10000, 20000]],
    [18000, [18000, 20000]],
    [25000, [25000]],
    [1000, [1000, 2000, 5000, 10000, 20000]],
    [1250, [1250, 1500, 2000, 5000, 10000]],
    [50, [50, 500, 1000, 2000, 5000]],
  ])('R$ %i cents -> %j', (remainingCents, expected) => {
    expect(cashSuggestions(remainingCents)).toEqual(expected);
  });

  it('nothing to suggest when nothing is due', () => {
    expect(cashSuggestions(0)).toEqual([]);
    expect(cashSuggestions(-100)).toEqual([]);
  });

  it('always unique, ascending, at most 5, starting at the exact amount', () => {
    for (let cents = 1; cents <= 30000; cents += 37) {
      const s = cashSuggestions(cents);
      expect(s[0]).toBe(cents);
      expect(s.length).toBeLessThanOrEqual(5);
      expect(new Set(s).size).toBe(s.length);
      expect([...s].sort((a, b) => a - b)).toEqual(s);
    }
  });
});
