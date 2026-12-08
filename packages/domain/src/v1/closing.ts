import { sumCents } from '../money';
import type { CashSession, Cents, Payment, PaymentMethod, Sale, SaleItem, UUID } from './types';

/** Up to this absolute difference the drawer is "almost right" (amber). */
export const SMALL_DIFF_CENTS: Cents = 500;

export type DifferenceLevel = 'ok' | 'small' | 'large';

export interface SessionSummary {
  /** Completed sales only. */
  salesCount: number;
  itemsCount: number;
  grossCents: Cents;
  byMethod: Record<PaymentMethod, Cents>;
  /** Change handed back on completed sales (informative; already netted out of cash). */
  changeGivenCents: Cents;
  cancelledCount: number;
  cancelledCents: Cents;
  openingFloatCents: Cents;
  /** Opening float + cash sales (cash amounts are already net of change). */
  expectedCashCents: Cents;
  countedCashCents: Cents | null;
  /** counted - expected; null while nothing was counted. Negative = cash missing. */
  differenceCents: number | null;
  differenceLevel: DifferenceLevel | null;
}

export function differenceLevel(differenceCents: number): DifferenceLevel {
  if (differenceCents === 0) return 'ok';
  return Math.abs(differenceCents) <= SMALL_DIFF_CENTS ? 'small' : 'large';
}

/**
 * Totals of a cash session. Cancelled sales stay out of every total.
 * `countedCashCents` overrides the value stored in the session (live preview
 * while the operator is typing the count).
 */
export function summarizeSession(
  session: CashSession,
  sales: readonly Sale[],
  items: readonly SaleItem[],
  payments: readonly Payment[],
  countedCashCents: Cents | null = session.countedCashCents,
): SessionSummary {
  const sessionSales = sales.filter((sale) => sale.sessionId === session.id);
  const completed = sessionSales.filter((sale) => sale.status === 'completed');
  const cancelled = sessionSales.filter((sale) => sale.status === 'cancelled');
  const completedIds = new Set<UUID>(completed.map((sale) => sale.id));

  const byMethod: Record<PaymentMethod, Cents> = { cash: 0, debit: 0, credit: 0, pix: 0 };
  let changeGivenCents = 0;
  for (const payment of payments) {
    if (!completedIds.has(payment.saleId)) continue;
    byMethod[payment.method] = sumCents([byMethod[payment.method], payment.amountCents]);
    changeGivenCents = sumCents([changeGivenCents, payment.changeCents ?? 0]);
  }

  const itemsCount = items
    .filter((item) => completedIds.has(item.saleId))
    .reduce((count, item) => count + item.qty, 0);

  const expectedCashCents = sumCents([session.openingFloatCents, byMethod.cash]);
  const differenceCents = countedCashCents === null ? null : countedCashCents - expectedCashCents;

  return {
    salesCount: completed.length,
    itemsCount,
    grossCents: sumCents(completed.map((sale) => sale.totalCents)),
    byMethod,
    changeGivenCents,
    cancelledCount: cancelled.length,
    cancelledCents: sumCents(cancelled.map((sale) => sale.totalCents)),
    openingFloatCents: session.openingFloatCents,
    expectedCashCents,
    countedCashCents,
    differenceCents,
    differenceLevel: differenceCents === null ? null : differenceLevel(differenceCents),
  };
}

export type IntegrityProblem =
  | 'payments_total'
  | 'items_total'
  | 'item_count'
  /** Change or "received" on a card/Pix payment, or cash whose numbers do not add up. */
  | 'payment_change'
  /** "cancelled" without a cancellation time, or the other way round. */
  | 'status'
  /** Two sales with the same number in the same cash session. */
  | 'duplicate_number'
  /** An item or payment that belongs to no sale (saleNumber is 0). */
  | 'orphan';

export interface IntegrityIssue {
  saleId: UUID;
  saleNumber: number;
  problem: IntegrityProblem;
}

function paymentChangeOk(payment: Payment): boolean {
  if (payment.method !== 'cash') {
    return payment.receivedCents === null && payment.changeCents === null;
  }
  const { receivedCents, changeCents } = payment;
  if (receivedCents === null || changeCents === null) return false;
  return changeCents >= 0 && receivedCents - changeCents === payment.amountCents;
}

/**
 * Consistency check of stored sales (spec 7.6): payments and items add up to
 * the total, itemCount matches, change only exists on cash and adds up, the
 * status agrees with the cancellation time, numbers are unique per session and
 * no item or payment is left without its sale. Reports, never fixes.
 */
export function checkSalesIntegrity(
  sales: readonly Sale[],
  items: readonly SaleItem[],
  payments: readonly Payment[],
): IntegrityIssue[] {
  const itemsTotal = new Map<UUID, number>();
  const itemsQty = new Map<UUID, number>();
  for (const item of items) {
    itemsTotal.set(item.saleId, (itemsTotal.get(item.saleId) ?? 0) + item.priceCents * item.qty);
    itemsQty.set(item.saleId, (itemsQty.get(item.saleId) ?? 0) + item.qty);
  }
  const paymentsTotal = new Map<UUID, number>();
  const badChange = new Set<UUID>();
  for (const payment of payments) {
    paymentsTotal.set(
      payment.saleId,
      (paymentsTotal.get(payment.saleId) ?? 0) + payment.amountCents,
    );
    if (!paymentChangeOk(payment)) badChange.add(payment.saleId);
  }

  const issues: IntegrityIssue[] = [];
  const numbersSeen = new Set<string>();
  const saleIds = new Set<UUID>();
  for (const sale of sales) {
    saleIds.add(sale.id);
    const base = { saleId: sale.id, saleNumber: sale.number };
    if ((paymentsTotal.get(sale.id) ?? 0) !== sale.totalCents) {
      issues.push({ ...base, problem: 'payments_total' });
    }
    if ((itemsTotal.get(sale.id) ?? 0) !== sale.totalCents) {
      issues.push({ ...base, problem: 'items_total' });
    }
    if ((itemsQty.get(sale.id) ?? 0) !== sale.itemCount) {
      issues.push({ ...base, problem: 'item_count' });
    }
    if (badChange.has(sale.id)) issues.push({ ...base, problem: 'payment_change' });
    if ((sale.status === 'cancelled') !== (sale.cancelledAt !== null)) {
      issues.push({ ...base, problem: 'status' });
    }
    const numberKey = `${sale.sessionId}#${sale.number}`;
    if (numbersSeen.has(numberKey)) issues.push({ ...base, problem: 'duplicate_number' });
    numbersSeen.add(numberKey);
  }
  const orphans = new Set<UUID>();
  for (const child of [...items, ...payments]) {
    if (!saleIds.has(child.saleId)) orphans.add(child.saleId);
  }
  for (const saleId of orphans) issues.push({ saleId, saleNumber: 0, problem: 'orphan' });
  return issues;
}
