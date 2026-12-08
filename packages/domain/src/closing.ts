import { sumCents } from './money';
import type {
  CardMachineTotal,
  CashDay,
  CashMovement,
  Cents,
  Payment,
  PaymentMethod,
  Sale,
  SaleItem,
  UUID,
} from './types';

/** Up to this absolute difference the drawer is "almost right" (amber). */
export const SMALL_DIFF_CENTS: Cents = 500;

export type DifferenceLevel = 'ok' | 'small' | 'large';

export function differenceLevel(differenceCents: number): DifferenceLevel {
  if (differenceCents === 0) return 'ok';
  return Math.abs(differenceCents) <= SMALL_DIFF_CENTS ? 'small' : 'large';
}

/** Totals of a set of sales and drawer movements. Cancelled sales stay out of every money total. */
export interface DayTotals {
  /** Completed sales only. */
  salesCount: number;
  itemsCount: number;
  grossCents: Cents;
  byMethod: Record<PaymentMethod, Cents>;
  /** Change handed back on completed sales (informative; already netted out of cash). */
  changeGivenCents: Cents;
  cancelledCount: number;
  cancelledCents: Cents;
  withdrawalsCount: number;
  withdrawalsCents: Cents;
  depositsCount: number;
  depositsCents: Cents;
}

export interface TerminalTotals extends DayTotals {
  terminalId: UUID;
  terminalCode: string;
}

/** What the system expects against what a person counted or read on a device. */
export interface ClosingCheck {
  /** Can only be negative if more was withdrawn than the drawer ever held. */
  expectedCents: number;
  /** null = not informed. */
  informedCents: Cents | null;
  /** informed - expected. Negative = missing. */
  differenceCents: number | null;
  level: DifferenceLevel | null;
}

/** Records that reached the server after the day was closed. They are in the totals, and highlighted. */
export interface LateTotals {
  salesCount: number;
  grossCents: Cents;
  cancelledCount: number;
  movementsCount: number;
}

export interface DaySummary extends DayTotals {
  dayId: string;
  openingFloatCents: Cents;
  /** Drawer: opening float + cash sales (net of change) + deposits - withdrawals, all terminals. */
  cash: ClosingCheck;
  /** Debit + credit against the card machine total(s). */
  card: ClosingCheck;
  /** Pix against what was checked on the phone or statement (optional). */
  pix: ClosingCheck;
  cardMachineTotals: CardMachineTotal[];
  byTerminal: TerminalTotals[];
  late: LateTotals;
}

/** What is typed at closing. Passing it overrides what is stored in the day (live preview). */
export interface ClosingCounts {
  countedCashCents: Cents | null;
  cardMachineTotals: readonly CardMachineTotal[];
  pixCheckedCents: Cents | null;
}

function emptyTotals(): DayTotals {
  return {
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
  };
}

function check(expectedCents: number, informedCents: Cents | null): ClosingCheck {
  const difference = informedCents === null ? null : informedCents - expectedCents;
  return {
    expectedCents,
    informedCents,
    differenceCents: difference,
    level: difference === null ? null : differenceLevel(difference),
  };
}

function addTotals(into: DayTotals, from: DayTotals): void {
  into.salesCount += from.salesCount;
  into.itemsCount += from.itemsCount;
  into.grossCents = sumCents([into.grossCents, from.grossCents]);
  for (const method of Object.keys(into.byMethod) as PaymentMethod[]) {
    into.byMethod[method] = sumCents([into.byMethod[method], from.byMethod[method]]);
  }
  into.changeGivenCents = sumCents([into.changeGivenCents, from.changeGivenCents]);
  into.cancelledCount += from.cancelledCount;
  into.cancelledCents = sumCents([into.cancelledCents, from.cancelledCents]);
  into.withdrawalsCount += from.withdrawalsCount;
  into.withdrawalsCents = sumCents([into.withdrawalsCents, from.withdrawalsCents]);
  into.depositsCount += from.depositsCount;
  into.depositsCents = sumCents([into.depositsCents, from.depositsCents]);
}

export function emptyTerminalTotals(terminalId: UUID, terminalCode: string): TerminalTotals {
  return { terminalId, terminalCode, ...emptyTotals() };
}

/**
 * The summary of a day from the totals of each terminal. Every rule of the
 * closing (what is expected, the differences) is here: the terminals get the
 * totals from `summarizeDay`, the server adds them up in the database.
 * The counted amounts never change what is expected (blind count): they only
 * produce the differences.
 */
export function summaryFromTotals(
  day: Pick<CashDay, 'id' | 'openingFloatCents'> & ClosingCounts,
  perTerminal: readonly TerminalTotals[],
  late: LateTotals,
  counts: ClosingCounts = day,
): DaySummary {
  const total = emptyTotals();
  for (const terminal of perTerminal) addTotals(total, terminal);

  const expectedCash =
    sumCents([day.openingFloatCents, total.byMethod.cash, total.depositsCents]) -
    total.withdrawalsCents;
  const machines = counts.cardMachineTotals.map((machine) => ({ ...machine }));
  const cardInformed =
    machines.length === 0 ? null : sumCents(machines.map((machine) => machine.totalCents));

  return {
    ...total,
    dayId: day.id,
    openingFloatCents: day.openingFloatCents,
    cash: check(expectedCash, counts.countedCashCents),
    card: check(sumCents([total.byMethod.debit, total.byMethod.credit]), cardInformed),
    pix: check(total.byMethod.pix, counts.pixCheckedCents),
    cardMachineTotals: machines,
    byTerminal: [...perTerminal].sort((a, b) => a.terminalCode.localeCompare(b.terminalCode)),
    late,
  };
}

/**
 * Consolidated totals of a cash day, for all terminals and per terminal.
 * Only records of this day are considered; cancelled sales stay out of every
 * money total. The number of pieces comes from `sale.itemCount`, so the items
 * are not needed.
 */
export function summarizeDay(
  day: CashDay,
  sales: readonly Sale[],
  payments: readonly Payment[],
  movements: readonly CashMovement[],
  counts: ClosingCounts = day,
): DaySummary {
  const perTerminal = new Map<UUID, TerminalTotals>();
  const totalsOf = (terminalId: UUID, terminalCode: string): TerminalTotals => {
    let totals = perTerminal.get(terminalId);
    if (!totals) {
      totals = emptyTerminalTotals(terminalId, terminalCode);
      perTerminal.set(terminalId, totals);
    }
    return totals;
  };
  const late: LateTotals = { salesCount: 0, grossCents: 0, cancelledCount: 0, movementsCount: 0 };

  const completed = new Map<UUID, TerminalTotals>();
  for (const sale of sales) {
    if (sale.cashDayId !== day.id) continue;
    const totals = totalsOf(sale.terminalId, sale.terminalCode);
    if (sale.status === 'completed') {
      completed.set(sale.id, totals);
      totals.salesCount += 1;
      totals.itemsCount += sale.itemCount;
      totals.grossCents = sumCents([totals.grossCents, sale.totalCents]);
      if (sale.lateAfterClose) {
        late.salesCount += 1;
        late.grossCents = sumCents([late.grossCents, sale.totalCents]);
      }
    } else {
      totals.cancelledCount += 1;
      totals.cancelledCents = sumCents([totals.cancelledCents, sale.totalCents]);
      if (sale.lateAfterClose) late.cancelledCount += 1;
    }
  }

  for (const payment of payments) {
    const totals = completed.get(payment.saleId);
    if (!totals) continue;
    totals.byMethod[payment.method] = sumCents([
      totals.byMethod[payment.method],
      payment.amountCents,
    ]);
    totals.changeGivenCents = sumCents([totals.changeGivenCents, payment.changeCents ?? 0]);
  }

  for (const movement of movements) {
    if (movement.cashDayId !== day.id) continue;
    const totals = totalsOf(movement.terminalId, movement.terminalCode);
    if (movement.type === 'withdrawal') {
      totals.withdrawalsCount += 1;
      totals.withdrawalsCents = sumCents([totals.withdrawalsCents, movement.amountCents]);
    } else {
      totals.depositsCount += 1;
      totals.depositsCents = sumCents([totals.depositsCents, movement.amountCents]);
    }
    if (movement.lateAfterClose) late.movementsCount += 1;
  }

  return summaryFromTotals(day, [...perTerminal.values()], late, counts);
}

export type IntegrityProblem =
  | 'payments_total'
  | 'items_total'
  | 'item_count'
  /** Change or "received" on a card/Pix payment, or cash whose numbers do not add up. */
  | 'payment_change'
  /** "cancelled" without a cancellation time, or the other way round. */
  | 'status'
  /** Two sales with the same number on the same terminal and day. */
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
 * status agrees with the cancellation time, numbers are unique per terminal and day and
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
    const numberKey = `${sale.cashDayId}#${sale.terminalId}#${sale.number}`;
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
