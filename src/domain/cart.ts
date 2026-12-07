import { CartLimitError, InvalidAmountError } from './errors';
import { isCents, sumCents } from './money';
import type { Cart, CartLine, Cents, PriceTier } from './types';

export const MAX_LINE_QTY = 999;
export const MAX_LINES = 200;
export const CUSTOM_LABEL = 'Avulso';
export const MAX_CUSTOM_LABEL_LENGTH = 30;

export function emptyCart(): Cart {
  return { lines: [], payments: [] };
}

export function isCartEmpty(cart: Cart): boolean {
  return cart.lines.length === 0;
}

/** Any change to the lines changes the total, so partial payments are dropped. */
function withLines(lines: CartLine[]): Cart {
  return { lines, payments: [] };
}

function findLine(cart: Cart, lineId: string): CartLine | undefined {
  return cart.lines.find((line) => line.lineId === lineId);
}

/**
 * Adds one piece of a price tier. Same tier (and same frozen price) increments
 * the existing line; otherwise a new line goes on **top** of the list.
 */
export function addTier(
  cart: Cart,
  tier: Pick<PriceTier, 'id' | 'label' | 'priceCents'>,
  newLineId: string,
): Cart {
  const existing = cart.lines.find(
    (line) => line.tierId === tier.id && line.priceCents === tier.priceCents,
  );
  if (existing) return incrementLine(cart, existing.lineId);
  if (!isCents(tier.priceCents) || tier.priceCents <= 0) {
    throw new InvalidAmountError('tier price must be > 0');
  }
  if (cart.lines.length >= MAX_LINES) throw new CartLimitError('lines');
  const line: CartLine = {
    lineId: newLineId,
    tierId: tier.id,
    label: tier.label,
    priceCents: tier.priceCents,
    qty: 1,
  };
  return withLines([line, ...cart.lines]);
}

/** Custom amount ("avulso"): always a new line. */
export function addCustom(cart: Cart, priceCents: Cents, newLineId: string, label?: string): Cart {
  if (!isCents(priceCents) || priceCents <= 0) {
    throw new InvalidAmountError('custom price must be > 0');
  }
  if (cart.lines.length >= MAX_LINES) throw new CartLimitError('lines');
  const cleanLabel = (label ?? '').trim().slice(0, MAX_CUSTOM_LABEL_LENGTH);
  const line: CartLine = {
    lineId: newLineId,
    tierId: null,
    label: cleanLabel === '' ? CUSTOM_LABEL : cleanLabel,
    priceCents,
    qty: 1,
  };
  return withLines([line, ...cart.lines]);
}

export function incrementLine(cart: Cart, lineId: string): Cart {
  const target = findLine(cart, lineId);
  if (!target) return cart;
  if (target.qty >= MAX_LINE_QTY) throw new CartLimitError('qty');
  return withLines(
    cart.lines.map((line) => (line.lineId === lineId ? { ...line, qty: line.qty + 1 } : line)),
  );
}

/** Decrements; reaching 0 removes the line. */
export function decrementLine(cart: Cart, lineId: string): Cart {
  const target = findLine(cart, lineId);
  if (!target) return cart;
  if (target.qty <= 1) return removeLine(cart, lineId);
  return withLines(
    cart.lines.map((line) => (line.lineId === lineId ? { ...line, qty: line.qty - 1 } : line)),
  );
}

export function removeLine(cart: Cart, lineId: string): Cart {
  if (!findLine(cart, lineId)) return cart;
  return withLines(cart.lines.filter((line) => line.lineId !== lineId));
}

export function clearCart(): Cart {
  return emptyCart();
}

export function lineSubtotal(line: CartLine): Cents {
  return line.priceCents * line.qty;
}

export function cartTotal(cart: Cart): Cents {
  return sumCents(cart.lines.map(lineSubtotal));
}

export function cartItemCount(cart: Cart): number {
  return cart.lines.reduce((count, line) => count + line.qty, 0);
}
