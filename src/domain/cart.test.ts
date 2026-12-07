import { describe, expect, it } from 'vitest';
import { makeTier } from '../test/factories';
import {
  CUSTOM_LABEL,
  MAX_LINES,
  MAX_LINE_QTY,
  addCustom,
  addTier,
  cartItemCount,
  cartTotal,
  clearCart,
  decrementLine,
  emptyCart,
  incrementLine,
  isCartEmpty,
  removeLine,
} from './cart';
import { CartLimitError, InvalidAmountError } from './errors';
import { addPayment } from './payment';
import type { Cart } from './types';

const t10 = makeTier({ id: 't10', label: 'R$ 10', priceCents: 1000 });
const t5 = makeTier({ id: 't5', label: 'R$ 5', priceCents: 500, code: 'BZ002' });

describe('addTier', () => {
  it('creates a line on top of the list', () => {
    let cart = addTier(emptyCart(), t10, 'a');
    cart = addTier(cart, t5, 'b');
    expect(cart.lines.map((l) => l.lineId)).toEqual(['b', 'a']);
    expect(cart.lines[0]).toEqual({
      lineId: 'b',
      tierId: 't5',
      label: 'R$ 5',
      priceCents: 500,
      qty: 1,
    });
  });

  it('increments the existing line of the same tier', () => {
    let cart = addTier(emptyCart(), t10, 'a');
    cart = addTier(cart, t5, 'b');
    cart = addTier(cart, t10, 'c');
    expect(cart.lines).toHaveLength(2);
    expect(cart.lines.find((l) => l.tierId === 't10')?.qty).toBe(2);
    // order is kept
    expect(cart.lines.map((l) => l.lineId)).toEqual(['b', 'a']);
  });

  it('does not merge when the tier price changed in the meantime', () => {
    let cart = addTier(emptyCart(), t10, 'a');
    cart = addTier(cart, { ...t10, priceCents: 1200, label: 'R$ 12' }, 'b');
    expect(cart.lines).toHaveLength(2);
    expect(cartTotal(cart)).toBe(2200);
  });

  it('rejects a tier without a valid price', () => {
    expect(() => addTier(emptyCart(), { ...t10, priceCents: 0 }, 'a')).toThrow(InvalidAmountError);
    expect(() => addTier(emptyCart(), { ...t10, priceCents: 10.5 }, 'a')).toThrow(
      InvalidAmountError,
    );
  });

  it('does not mutate the previous cart', () => {
    const before = addTier(emptyCart(), t10, 'a');
    const snapshot = structuredClone(before);
    addTier(before, t10, 'b');
    expect(before).toEqual(snapshot);
  });
});

describe('addCustom', () => {
  it('always creates a new line, even with the same price', () => {
    let cart = addCustom(emptyCart(), 1200, 'a');
    cart = addCustom(cart, 1200, 'b');
    expect(cart.lines).toHaveLength(2);
    expect(cart.lines.every((l) => l.tierId === null && l.label === CUSTOM_LABEL)).toBe(true);
  });

  it('uses the description when given, trimmed to 30 characters', () => {
    const cart = addCustom(emptyCart(), 1200, 'a', `  ${'x'.repeat(40)}  `);
    expect(cart.lines[0]?.label).toBe('x'.repeat(30));
    expect(addCustom(emptyCart(), 1200, 'a', '   ').lines[0]?.label).toBe(CUSTOM_LABEL);
  });

  it.each([0, -100, 1.5, Number.NaN])('rejects price %s', (price) => {
    expect(() => addCustom(emptyCart(), price, 'a')).toThrow(InvalidAmountError);
  });
});

describe('quantities', () => {
  it('increments, decrements and removes at zero', () => {
    let cart = addTier(emptyCart(), t10, 'a');
    cart = incrementLine(cart, 'a');
    cart = incrementLine(cart, 'a');
    expect(cart.lines[0]?.qty).toBe(3);
    cart = decrementLine(cart, 'a');
    cart = decrementLine(cart, 'a');
    expect(cart.lines[0]?.qty).toBe(1);
    cart = decrementLine(cart, 'a');
    expect(isCartEmpty(cart)).toBe(true);
  });

  it('removeLine and clearCart', () => {
    let cart = addTier(emptyCart(), t10, 'a');
    cart = addTier(cart, t5, 'b');
    cart = removeLine(cart, 'a');
    expect(cart.lines.map((l) => l.lineId)).toEqual(['b']);
    expect(clearCart()).toEqual({ lines: [], payments: [] });
  });

  it('ignores unknown lines', () => {
    const cart = addTier(emptyCart(), t10, 'a');
    expect(incrementLine(cart, 'zzz')).toBe(cart);
    expect(decrementLine(cart, 'zzz')).toBe(cart);
    expect(removeLine(cart, 'zzz')).toBe(cart);
  });
});

describe('totals', () => {
  it('total = sum(price x qty); count = sum(qty)', () => {
    let cart = addTier(emptyCart(), t10, 'a');
    cart = addTier(cart, t10, 'x');
    cart = addTier(cart, t5, 'b');
    cart = addCustom(cart, 1200, 'c');
    expect(cartTotal(cart)).toBe(3700);
    expect(cartItemCount(cart)).toBe(4);
    expect(cartTotal(emptyCart())).toBe(0);
    expect(cartItemCount(emptyCart())).toBe(0);
  });
});

describe('any change to the lines drops partial payments', () => {
  const paid = (): Cart =>
    addPayment(addTier(addTier(emptyCart(), t10, 'a'), t5, 'b'), {
      method: 'pix',
      amountCents: 500,
    });

  it.each([
    ['addTier', (c: Cart) => addTier(c, t5, 'n')],
    ['addCustom', (c: Cart) => addCustom(c, 100, 'n')],
    ['incrementLine', (c: Cart) => incrementLine(c, 'a')],
    ['decrementLine', (c: Cart) => decrementLine(c, 'a')],
    ['removeLine', (c: Cart) => removeLine(c, 'a')],
  ])('%s', (_name, change) => {
    const cart = paid();
    expect(cart.payments).toHaveLength(1);
    expect(change(cart).payments).toEqual([]);
  });
});

describe('limits', () => {
  it(`at most ${MAX_LINE_QTY} per line`, () => {
    let cart = addTier(emptyCart(), t10, 'a');
    for (let i = 1; i < MAX_LINE_QTY; i++) cart = incrementLine(cart, 'a');
    expect(cart.lines[0]?.qty).toBe(MAX_LINE_QTY);
    expect(() => incrementLine(cart, 'a')).toThrow(CartLimitError);
    expect(() => addTier(cart, t10, 'b')).toThrow(CartLimitError);
  });

  it(`at most ${MAX_LINES} lines`, () => {
    let cart = emptyCart();
    for (let i = 0; i < MAX_LINES; i++) cart = addCustom(cart, 100, `l${i}`);
    expect(cart.lines).toHaveLength(MAX_LINES);
    expect(() => addCustom(cart, 100, 'extra')).toThrow(CartLimitError);
    expect(() => addTier(cart, t10, 'extra')).toThrow(CartLimitError);
  });
});
