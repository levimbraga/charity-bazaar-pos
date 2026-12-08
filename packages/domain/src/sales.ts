import { cartItemCount, cartTotal } from './cart';
import {
  CartEmptyError,
  InvalidCancelReasonError,
  InvalidOperatorNameError,
  PaymentMismatchError,
  SaleAlreadyCancelledError,
  UndoNotAllowedError,
} from './errors';
import { canFinalize } from './payment';
import type {
  Cart,
  CartLine,
  CashDayId,
  ISODateTime,
  Payment,
  Sale,
  SaleItem,
  SyncMeta,
  UUID,
} from './types';

export const CANCEL_REASON_MIN = 3;
export const CANCEL_REASON_MAX = 120;
export const QUICK_CANCEL_REASONS = [
  'Cliente desistiu',
  'Valor errado',
  'Forma de pagamento errada',
  'Venda duplicada',
] as const;
export const UNDO_REASON = 'Desfeita pelo operador';
/** The "Desfazer" button is visible for this long after a sale. */
export const UNDO_WINDOW_MS = 10_000;
/** The repository accepts the undo a little longer, so a click at 9.9 s never fails. */
export const UNDO_GRACE_MS = 5_000;

export const OPERATOR_NAME_MIN = 2;
export const OPERATOR_NAME_MAX = 40;
export const REGISTER_NAME_MAX = 30;

function meta(now: ISODateTime): SyncMeta {
  return { createdAt: now, updatedAt: now, syncedAt: null };
}

/** Returns the trimmed reason or throws. */
export function validateCancelReason(reason: string): string {
  const clean = reason.trim();
  if (clean.length < CANCEL_REASON_MIN || clean.length > CANCEL_REASON_MAX) {
    throw new InvalidCancelReasonError();
  }
  return clean;
}

export function validateOperatorName(name: string): string {
  const clean = name.trim().slice(0, OPERATOR_NAME_MAX);
  if (clean.length < OPERATOR_NAME_MIN) throw new InvalidOperatorNameError();
  return clean;
}

export interface SaleRecords {
  sale: Sale;
  items: SaleItem[];
  payments: Payment[];
}

/**
 * Turns a fully paid cart into the records of a sale. Labels and prices are
 * frozen here. Ids come from `newId` so this stays a pure function.
 */
export function buildSaleRecords(
  cart: Cart,
  ctx: {
    cashDayId: CashDayId;
    terminalId: UUID;
    terminalCode: string;
    operatorName: string;
    number: number;
    now: ISODateTime;
    newId: () => UUID;
  },
): SaleRecords {
  if (cart.lines.length === 0) throw new CartEmptyError();
  if (!canFinalize(cart)) throw new PaymentMismatchError();
  const saleId = ctx.newId();
  const sale: Sale = {
    id: saleId,
    cashDayId: ctx.cashDayId,
    terminalId: ctx.terminalId,
    terminalCode: ctx.terminalCode,
    number: ctx.number,
    operatorName: validateOperatorName(ctx.operatorName),
    totalCents: cartTotal(cart),
    itemCount: cartItemCount(cart),
    status: 'completed',
    cancelledAt: null,
    cancelReason: null,
    cancelledByTerminalId: null,
    cancelledByOperator: null,
    lateAfterClose: false,
    ...meta(ctx.now),
  };
  // Stored oldest-first (the cart keeps the newest line on top).
  const items: SaleItem[] = [...cart.lines].reverse().map((line, position) => ({
    id: ctx.newId(),
    saleId,
    tierId: line.tierId,
    label: line.label,
    priceCents: line.priceCents,
    qty: line.qty,
    position,
    ...meta(ctx.now),
  }));
  const payments: Payment[] = cart.payments.map((payment, position) => ({
    id: ctx.newId(),
    saleId,
    method: payment.method,
    amountCents: payment.amountCents,
    receivedCents: payment.receivedCents,
    changeCents: payment.changeCents,
    position,
    ...meta(ctx.now),
  }));
  return { sale, items, payments };
}

/** Cancelled copy of a sale. A cancelled sale can never be "uncancelled". */
export function cancelSaleRecord(
  sale: Sale,
  reason: string,
  now: ISODateTime,
  by: { terminalId: UUID; operatorName: string },
): Sale {
  if (sale.status === 'cancelled') throw new SaleAlreadyCancelledError();
  return {
    ...sale,
    status: 'cancelled',
    cancelledAt: now,
    cancelReason: validateCancelReason(reason),
    cancelledByTerminalId: by.terminalId,
    cancelledByOperator: by.operatorName,
    updatedAt: now,
  };
}

/** Undo is only for the last sale of this terminal, shortly after it was made. */
export function assertCanUndo(
  sale: Sale,
  lastSaleNumber: number,
  now: ISODateTime,
  windowMs: number = UNDO_WINDOW_MS + UNDO_GRACE_MS,
): void {
  if (sale.status === 'cancelled') throw new SaleAlreadyCancelledError();
  if (sale.number !== lastSaleNumber) throw new UndoNotAllowedError('not the last sale');
  const elapsed = Date.parse(now) - Date.parse(sale.createdAt);
  if (!(elapsed >= 0 && elapsed <= windowMs)) throw new UndoNotAllowedError('too late');
}

/** Puts the items of an undone sale back in a cart (newest on top, no payments). */
export function cartFromSaleItems(items: readonly SaleItem[], newLineId: () => string): Cart {
  const ordered = [...items].sort((a, b) => a.position - b.position);
  const lines: CartLine[] = ordered.reverse().map((item) => ({
    lineId: newLineId(),
    tierId: item.tierId,
    label: item.label,
    priceCents: item.priceCents,
    qty: item.qty,
  }));
  return { lines, payments: [] };
}
