// Small builders shared by unit and integration tests.
import type {
  CashSession,
  Payment,
  PaymentMethod,
  PriceTier,
  Sale,
  SaleItem,
  SyncMeta,
} from '../domain/types';

export const T0 = '2026-12-15T16:00:00.000Z';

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
    sessionId: 'session',
    number: 1,
    totalCents: 1000,
    itemCount: 1,
    status: 'completed',
    cancelledAt: null,
    cancelReason: null,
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
