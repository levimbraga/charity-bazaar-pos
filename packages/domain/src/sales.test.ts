import { describe, expect, it } from 'vitest';
import { T0, makeSale, makeTier } from './test/factories';
import { addCustom, addTier, emptyCart } from './cart';
import {
  CartEmptyError,
  InvalidCancelReasonError,
  InvalidOperatorNameError,
  PaymentMismatchError,
  SaleAlreadyCancelledError,
  UndoNotAllowedError,
} from './errors';
import { addPayment } from './payment';
import {
  UNDO_REASON,
  assertCanUndo,
  buildSaleRecords,
  cancelSaleRecord,
  cartFromSaleItems,
  validateCancelReason,
  validateOperatorName,
} from './sales';

function ids() {
  let n = 0;
  return () => `id${++n}`;
}

const BY = { terminalId: 'term-c', operatorName: 'Rita' };

describe('buildSaleRecords', () => {
  const tier = makeTier({ id: 't10', priceCents: 1000, label: 'R$ 10' });
  const paidCart = () => {
    let cart = addTier(emptyCart(), tier, 'a');
    cart = addTier(cart, tier, 'b');
    cart = addCustom(cart, 1200, 'c', 'Casaco');
    cart = addPayment(cart, { method: 'pix', amountCents: 1000 });
    return addPayment(cart, { method: 'cash', receivedCents: 5000 });
  };

  it('freezes labels and prices and links everything to the sale', () => {
    const { sale, items, payments } = buildSaleRecords(paidCart(), {
      cashDayId: 'day-2026-12-15',
      terminalId: 'term-b',
      terminalCode: 'B',
      operatorName: ' Ana ',
      number: 7,
      now: T0,
      newId: ids(),
    });
    expect(sale).toMatchObject({
      id: 'id1',
      cashDayId: 'day-2026-12-15',
      terminalId: 'term-b',
      terminalCode: 'B',
      operatorName: 'Ana',
      lateAfterClose: false,
      cancelledByTerminalId: null,
      cancelledByOperator: null,
      number: 7,
      totalCents: 3200,
      itemCount: 3,
      status: 'completed',
      cancelledAt: null,
      cancelReason: null,
      createdAt: T0,
      updatedAt: T0,
      syncedAt: null,
    });
    // oldest first
    expect(items.map((i) => [i.label, i.priceCents, i.qty, i.tierId])).toEqual([
      ['R$ 10', 1000, 2, 't10'],
      ['Casaco', 1200, 1, null],
    ]);
    expect(items.every((i) => i.saleId === sale.id && i.syncedAt === null)).toBe(true);
    expect(payments.map((p) => [p.method, p.amountCents, p.receivedCents, p.changeCents])).toEqual([
      ['pix', 1000, null, null],
      ['cash', 2200, 5000, 2800],
    ]);
    expect(new Set([sale.id, ...items.map((i) => i.id), ...payments.map((p) => p.id)]).size).toBe(
      5,
    );
  });

  it('refuses an empty or not fully paid cart', () => {
    const ctx = {
      cashDayId: 'day-2026-12-15',
      terminalId: 'term-b',
      terminalCode: 'B',
      operatorName: 'Ana',
      number: 1,
      now: T0,
      newId: ids(),
    };
    expect(() => buildSaleRecords(emptyCart(), ctx)).toThrow(CartEmptyError);
    expect(() => buildSaleRecords(addTier(emptyCart(), tier, 'a'), ctx)).toThrow(
      PaymentMismatchError,
    );
  });
});

describe('cancel', () => {
  it('validates the reason (3 to 120 characters after trim)', () => {
    expect(validateCancelReason('  Cliente desistiu  ')).toBe('Cliente desistiu');
    expect(validateCancelReason('abc')).toBe('abc');
    expect(validateCancelReason('x'.repeat(120))).toHaveLength(120);
    expect(() => validateCancelReason('  ab ')).toThrow(InvalidCancelReasonError);
    expect(() => validateCancelReason('')).toThrow(InvalidCancelReasonError);
    expect(() => validateCancelReason('x'.repeat(121))).toThrow(InvalidCancelReasonError);
  });

  it('marks the sale as cancelled and cannot be done twice', () => {
    const later = '2026-12-15T16:05:00.000Z';
    const cancelled = cancelSaleRecord(makeSale(), ' Valor errado ', later, BY);
    expect(cancelled).toMatchObject({
      status: 'cancelled',
      cancelledAt: later,
      cancelReason: 'Valor errado',
      updatedAt: later,
      createdAt: T0,
    });
    expect(() => cancelSaleRecord(cancelled, 'de novo', later, BY)).toThrow(
      SaleAlreadyCancelledError,
    );
  });
});

describe('undo', () => {
  const sale = makeSale({ number: 4, createdAt: T0 });
  const at = (ms: number) => new Date(Date.parse(T0) + ms).toISOString();

  it('allowed for the last sale within the window', () => {
    expect(() => assertCanUndo(sale, 4, at(0))).not.toThrow();
    expect(() => assertCanUndo(sale, 4, at(9_000))).not.toThrow();
    expect(() => assertCanUndo(sale, 4, at(15_000))).not.toThrow();
  });

  it('refused when late, not the last sale, or already cancelled', () => {
    expect(() => assertCanUndo(sale, 4, at(15_001))).toThrow(UndoNotAllowedError);
    expect(() => assertCanUndo(sale, 4, at(-1))).toThrow(UndoNotAllowedError);
    expect(() => assertCanUndo(sale, 5, at(1_000))).toThrow(UndoNotAllowedError);
    expect(() =>
      assertCanUndo(cancelSaleRecord(sale, UNDO_REASON, at(1), BY), 4, at(1_000)),
    ).toThrow(SaleAlreadyCancelledError);
    expect(() => assertCanUndo(sale, 4, at(11_000), 10_000)).toThrow(UndoNotAllowedError);
  });

  it('puts the items back in the cart, newest on top, without payments', () => {
    const tier = makeTier({ id: 't10' });
    let cart = addTier(emptyCart(), tier, 'a');
    cart = addCustom(cart, 700, 'b');
    cart = addPayment(cart, { method: 'debit' });
    const { items } = buildSaleRecords(cart, {
      cashDayId: 'day-2026-12-15',
      terminalId: 'term-b',
      terminalCode: 'B',
      operatorName: 'Ana',
      number: 1,
      now: T0,
      newId: ids(),
    });
    const restored = cartFromSaleItems(items, ids());
    expect(restored.payments).toEqual([]);
    expect(restored.lines.map(({ lineId: _lineId, ...rest }) => rest)).toEqual(
      cart.lines.map(({ lineId: _lineId, ...rest }) => rest),
    );
  });
});

describe('validateOperatorName', () => {
  it('needs at least 2 characters after trim', () => {
    expect(validateOperatorName('  Maria ')).toBe('Maria');
    expect(validateOperatorName('Jô')).toBe('Jô');
    expect(() => validateOperatorName(' M ')).toThrow(InvalidOperatorNameError);
    expect(() => validateOperatorName('')).toThrow(InvalidOperatorNameError);
    expect(validateOperatorName('x'.repeat(60))).toHaveLength(40);
  });
});
