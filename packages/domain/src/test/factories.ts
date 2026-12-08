// Small builders shared by unit and integration tests.
import type {
  CashDay,
  CashMovement,
  CashSession,
  Payment,
  PaymentMethod,
  PriceTier,
  Sale,
  SaleItem,
  SyncMeta,
} from '../types';

export const T0 = '2026-12-15T16:00:00.000Z';
/** The São Paulo cash day of T0 (13:00 local). */
export const DAY_ID = 'day-2026-12-15';

let counter = 0;
export const seqId = (prefix = 'id') => `${prefix}-${++counter}`;

const meta = (now = T0): SyncMeta => ({ createdAt: now, updatedAt: now, syncedAt: null });

export function makeTier(overrides: Partial<PriceTier> = {}): PriceTier {
  return {
    id: seqId('tier'),
    code: 'BZ001',
    label: 'R$ 10',
    priceCents: 1000,
    colorKey: 'blue',
    active: true,
    sortOrder: 1,
    isExample: false,
    ...meta(),
    ...overrides,
  };
}

export function makeSession(overrides: Partial<CashSession> = {}): CashSession {
  return {
    id: seqId('session'),
    registerName: 'Caixa 1',
    operatorName: 'Maria',
    openedAt: T0,
    openingFloatCents: 0,
    closedAt: null,
    countedCashCents: null,
    closingNotes: '',
    nextSaleNumber: 1,
    ...meta(),
    ...overrides,
  };
}

export function makeSale(overrides: Partial<Sale> = {}): Sale {
  return {
    id: seqId('sale'),
    cashDayId: DAY_ID,
    terminalId: 'term-a',
    terminalCode: 'A',
    number: 1,
    operatorName: 'Maria',
    totalCents: 1000,
    itemCount: 1,
    status: 'completed',
    cancelledAt: null,
    cancelReason: null,
    cancelledByTerminalId: null,
    cancelledByOperator: null,
    lateAfterClose: false,
    ...meta(),
    ...overrides,
  };
}

export function makeItem(overrides: Partial<SaleItem> = {}): SaleItem {
  return {
    id: seqId('item'),
    saleId: 'sale',
    tierId: null,
    label: 'R$ 10',
    priceCents: 1000,
    qty: 1,
    position: 0,
    ...meta(),
    ...overrides,
  };
}

export function makePayment(
  saleId: string,
  method: PaymentMethod,
  amountCents: number,
  cash?: { receivedCents: number; changeCents: number },
): Payment {
  return {
    id: seqId('payment'),
    saleId,
    method,
    amountCents,
    receivedCents: cash?.receivedCents ?? null,
    changeCents: cash?.changeCents ?? null,
    position: 0,
    ...meta(),
  };
}

export function makeDay(overrides: Partial<CashDay> = {}): CashDay {
  return {
    id: DAY_ID,
    openingFloatCents: 0,
    openedBy: 'Maria',
    openedAt: T0,
    openedByTerminalId: 'term-a',
    closedAt: null,
    closedBy: null,
    closedByTerminalId: null,
    countedCashCents: null,
    cardMachineTotals: [],
    pixCheckedCents: null,
    closingNotes: '',
    recounts: 0,
    forcedClose: false,
    syncedAt: null,
    ...overrides,
  };
}

export function makeMovement(overrides: Partial<CashMovement> = {}): CashMovement {
  return {
    id: seqId('movement'),
    cashDayId: DAY_ID,
    terminalId: 'term-a',
    terminalCode: 'A',
    type: 'withdrawal',
    amountCents: 5000,
    reason: 'Depósito no banco',
    operatorName: 'Maria',
    lateAfterClose: false,
    ...meta(),
    ...overrides,
  };
}
