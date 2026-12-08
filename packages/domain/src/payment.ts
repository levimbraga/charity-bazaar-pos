import { cartTotal } from './cart';
import { AlreadyPaidError, InvalidPaymentError } from './errors';
import { isCents, sumCents } from './money';
import type { Cart, Cents, DraftPayment, PaymentMethod } from './types';

export function paidTotal(cart: Cart): Cents {
  return sumCents(cart.payments.map((payment) => payment.amountCents));
}

/** How much is still to be paid. (Negative only if the draft is corrupted.) */
export function remaining(cart: Cart): number {
  return cartTotal(cart) - paidTotal(cart);
}

export interface PaymentInput {
  method: PaymentMethod;
  /** Debit/credit/Pix: defaults to the remaining amount. Ignored for cash. */
  amountCents?: Cents;
  /** Cash: how much the customer handed over. */
  receivedCents?: Cents;
}

export interface CashPreview {
  amountCents: Cents;
  changeCents: Cents;
  /** Still missing after this cash (0 when it covers the remaining amount). */
  missingCents: Cents;
}

/** What a cash payment of `receivedCents` does against `remainingCents`. */
export function previewCash(remainingCents: Cents, receivedCents: Cents): CashPreview {
  if (receivedCents >= remainingCents) {
    return {
      amountCents: remainingCents,
      changeCents: receivedCents - remainingCents,
      missingCents: 0,
    };
  }
  return {
    amountCents: receivedCents,
    changeCents: 0,
    missingCents: remainingCents - receivedCents,
  };
}

export function addPayment(cart: Cart, input: PaymentInput): Cart {
  const left = remaining(cart);
  if (left <= 0) throw new AlreadyPaidError();

  let payment: DraftPayment;
  if (input.method === 'cash') {
    const received = input.receivedCents;
    if (!isCents(received) || received <= 0) {
      throw new InvalidPaymentError('cash received must be > 0');
    }
    const preview = previewCash(left, received);
    payment = {
      method: 'cash',
      amountCents: preview.amountCents,
      receivedCents: received,
      changeCents: preview.changeCents,
    };
  } else {
    const amount = input.amountCents ?? left;
    if (!isCents(amount) || amount <= 0 || amount > left) {
      throw new InvalidPaymentError('amount must be in (0, remaining]');
    }
    payment = { method: input.method, amountCents: amount, receivedCents: null, changeCents: null };
  }
  return { lines: cart.lines, payments: [...cart.payments, payment] };
}

/** What is owed once the cards and Pix already entered are taken out (cash is worked out last). */
export function remainingBeforeCash(cart: Cart): number {
  const others = cart.payments.filter((payment) => payment.method !== 'cash');
  return cartTotal(cart) - sumCents(others.map((payment) => payment.amountCents));
}

/**
 * Records the cash the customer handed over. The money is handed over once, so
 * a new amount replaces the one entered before instead of adding to it: "10"
 * typed by mistake and then "100" must give the change for 100, not for 110.
 */
export function receiveCash(cart: Cart, receivedCents: Cents): Cart {
  const others = cart.payments.filter((payment) => payment.method !== 'cash');
  return addPayment({ lines: cart.lines, payments: others }, { method: 'cash', receivedCents });
}

/**
 * Removes one payment. Cash payments are worked out again against what is now
 * owed: "debit 30 + cash 50 (change 30)" minus the debit becomes "cash 50, no
 * change", instead of keeping a change that no longer exists.
 */
export function removePayment(cart: Cart, index: number): Cart {
  if (index < 0 || index >= cart.payments.length) return cart;
  let left = cartTotal(cart);
  const payments: DraftPayment[] = [];
  for (const [position, payment] of cart.payments.entries()) {
    if (position === index) continue;
    if (payment.method === 'cash' && payment.receivedCents !== null) {
      const preview = previewCash(Math.max(left, 0), payment.receivedCents);
      payments.push({
        ...payment,
        amountCents: preview.amountCents,
        changeCents: preview.changeCents,
      });
      left -= preview.amountCents;
    } else {
      payments.push(payment);
      left -= payment.amountCents;
    }
  }
  return { lines: cart.lines, payments: payments.filter((payment) => payment.amountCents > 0) };
}

export function clearPayments(cart: Cart): Cart {
  return cart.payments.length === 0 ? cart : { lines: cart.lines, payments: [] };
}

export function canFinalize(cart: Cart): boolean {
  if (cart.lines.length === 0) return false;
  if (
    !cart.lines.every((line) => isCents(line.priceCents) && line.priceCents > 0 && line.qty >= 1)
  ) {
    return false;
  }
  if (!cart.payments.every((payment) => isCents(payment.amountCents) && payment.amountCents > 0)) {
    return false;
  }
  return cartTotal(cart) > 0 && remaining(cart) === 0;
}

/** In practice only the last cash payment has change; summed for safety. */
export function totalChange(cart: Cart): Cents {
  return sumCents(cart.payments.map((payment) => payment.changeCents ?? 0));
}

const BILLS: readonly Cents[] = [1000, 2000, 5000, 10000, 20000];
export const MAX_CASH_SUGGESTIONS = 5;

/**
 * Quick "amount received" buttons: the exact amount, the next multiple of R$ 5,
 * then the bills larger than the remaining amount. Ascending, unique, at most 5.
 * Example: R$ 37 -> [37, 40, 50, 100, 200].
 */
export function cashSuggestions(remainingCents: Cents): Cents[] {
  if (!isCents(remainingCents) || remainingCents <= 0) return [];
  const roundedToFive = Math.ceil(remainingCents / 500) * 500;
  const candidates = [remainingCents, roundedToFive, ...BILLS.filter((b) => b > remainingCents)];
  return [...new Set(candidates)].sort((a, b) => a - b).slice(0, MAX_CASH_SUGGESTIONS);
}
