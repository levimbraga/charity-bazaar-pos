import { describe, expect, it } from 'vitest';
import {
  AdminLoginSchema,
  ChangePasswordSchema,
  ClosingSchema,
  PairRequestSchema,
  SettingsUpdateSchema,
  TerminalUpdateSchema,
  TierCreateSchema,
  TierUpdateSchema,
  parsePushEnvelope,
  parseSyncOp,
  parseWith,
} from './schemas';
import { PUSH_MAX_OPS } from './sync';
import { T0 } from './test/factories';

const sale = () => ({
  opId: 'op-00000001',
  type: 'sale.create',
  sale: {
    id: 'sale-0001',
    cashDayId: 'day-2026-12-15',
    number: 1,
    operatorName: 'Maria',
    totalCents: 1000,
    itemCount: 1,
    createdAt: T0,
  },
  items: [
    { id: 'item-0001', tierId: null, label: 'Avulso', priceCents: 1000, qty: 1, position: 0 },
  ],
  payments: [
    {
      id: 'pay-00001',
      method: 'cash',
      amountCents: 1000,
      receivedCents: 2000,
      changeCents: 1000,
      position: 0,
    },
  ],
});

/** Deep copy with one value replaced: `set(sale(), 'sale.totalCents', -1)`. */
function set<T>(value: T, path: string, replacement: unknown): T {
  const copy = structuredClone(value) as Record<string, unknown>;
  const keys = path.split('.');
  let node: Record<string, unknown> = copy;
  for (const key of keys.slice(0, -1)) node = node[key] as Record<string, unknown>;
  node[keys.at(-1) as string] = replacement;
  return copy as T;
}

describe('sync operation schema', () => {
  it('accepts each kind of operation and returns a clean copy', () => {
    const parsed = parseSyncOp({ ...sale(), extra: 'dropped' });
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.value).toEqual(sale());

    for (const op of [
      {
        opId: 'op-00000002',
        type: 'day.open',
        dayId: 'day-2026-12-15',
        openingFloatCents: 0,
        openedBy: 'Maria',
        openedAt: T0,
      },
      {
        opId: 'op-00000003',
        type: 'sale.cancel',
        saleId: 'sale-0001',
        cancelledAt: T0,
        reason: 'Valor errado',
        operatorName: 'Ana',
      },
      {
        opId: 'op-00000004',
        type: 'movement.create',
        movement: {
          id: 'mov-00001',
          cashDayId: 'day-2026-12-15',
          type: 'withdrawal',
          amountCents: 5000,
          reason: 'Banco',
          operatorName: 'Ana',
          createdAt: T0,
        },
      },
    ]) {
      expect(parseSyncOp(op)).toEqual({ ok: true, value: op });
    }
  });

  it.each([
    ['negative total', 'sale.totalCents', -1],
    ['fractional total (float)', 'sale.totalCents', 10.5],
    ['total as text', 'sale.totalCents', '1000'],
    ['zero total', 'sale.totalCents', 0],
    ['absurd total', 'sale.totalCents', 100_000_000],
    ['NaN', 'sale.totalCents', Number.NaN],
    ['negative price', 'items.0.priceCents', -100],
    ['fractional quantity', 'items.0.qty', 1.5],
    ['zero quantity', 'items.0.qty', 0],
    ['negative payment', 'payments.0.amountCents', -1],
    ['fractional change', 'payments.0.changeCents', 0.5],
    ['unknown payment method', 'payments.0.method', 'cheque'],
    ['bad day id', 'sale.cashDayId', 'day-2026-13-40'],
    ['bad date', 'sale.createdAt', '07/12/2026'],
    ['empty operator', 'sale.operatorName', ' '],
    ['sale number zero', 'sale.number', 0],
    ['no items', 'items', []],
    ['no payments', 'payments', []],
    ['strange id', 'sale.id', "x'; DROP TABLE sales;--"],
    ['unknown type', 'type', 'sale.delete'],
  ])('rejects %s', (_name, path, value) => {
    const parsed = parseSyncOp(set(sale(), path, value));
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.detail).not.toBe('');
  });

  it('rejects things that are not operations at all', () => {
    for (const junk of [null, 42, 'sale.create', [], {}]) expect(parseSyncOp(junk).ok).toBe(false);
  });

  it('rejects a movement of zero and a cancellation without a reason', () => {
    expect(
      parseSyncOp({
        opId: 'op-00000004',
        type: 'movement.create',
        movement: {
          id: 'mov-00001',
          cashDayId: 'day-2026-12-15',
          type: 'withdrawal',
          amountCents: 0,
          reason: 'Banco',
          operatorName: 'Ana',
          createdAt: T0,
        },
      }).ok,
    ).toBe(false);
    expect(
      parseSyncOp({
        opId: 'op-00000003',
        type: 'sale.cancel',
        saleId: 'sale-0001',
        cancelledAt: T0,
        reason: ' a ',
        operatorName: 'Ana',
      }).ok,
    ).toBe(false);
  });
});

describe('push envelope', () => {
  it('checks the size of the batch; each operation is validated on its own later', () => {
    const ok = parsePushEnvelope({ ops: [sale(), { junk: true }], pending: 3, clientTime: T0 });
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(ok.value.ops).toHaveLength(2);
    const tooMany = Array.from({ length: PUSH_MAX_OPS + 1 }, () => sale());
    expect(parsePushEnvelope({ ops: tooMany, pending: 0, clientTime: T0 }).ok).toBe(false);
    expect(parsePushEnvelope({ ops: [], pending: -1, clientTime: T0 }).ok).toBe(false);
    expect(parsePushEnvelope({ ops: 'x', pending: 0, clientTime: T0 }).ok).toBe(false);
    expect(parsePushEnvelope({ ops: [], pending: 0 }).ok).toBe(false);
  });
});

describe('request schemas', () => {
  it('pairing: six digits and a name', () => {
    expect(parseWith(PairRequestSchema, { code: '123456', name: ' Caixa 2 ' })).toEqual({
      ok: true,
      value: { code: '123456', name: 'Caixa 2' },
    });
    expect(parseWith(PairRequestSchema, { code: '12345', name: 'Caixa 2' }).ok).toBe(false);
    expect(parseWith(PairRequestSchema, { code: '12345a', name: 'Caixa 2' }).ok).toBe(false);
    expect(parseWith(PairRequestSchema, { code: '123456', name: ' ' }).ok).toBe(false);
  });

  it('admin password: required to log in, at least 10 characters to change', () => {
    expect(parseWith(AdminLoginSchema, { password: '' }).ok).toBe(false);
    expect(parseWith(AdminLoginSchema, { password: 'x'.repeat(201) }).ok).toBe(false);
    expect(parseWith(AdminLoginSchema, { password: 'qualquer' }).ok).toBe(true);
    expect(parseWith(ChangePasswordSchema, { newPassword: 'x'.repeat(13) }).ok).toBe(false);
    expect(parseWith(ChangePasswordSchema, { newPassword: 'x'.repeat(14) }).ok).toBe(true);
    expect(parseWith(ChangePasswordSchema, { newPassword: 'bazar casa transitória 2027' }).ok).toBe(
      true,
    );
  });

  it('price tiers: positive integer price, known colour', () => {
    expect(parseWith(TierCreateSchema, { priceCents: 1500, colorKey: 'green' }).ok).toBe(true);
    expect(parseWith(TierCreateSchema, { priceCents: 0, colorKey: 'green' }).ok).toBe(false);
    expect(parseWith(TierCreateSchema, { priceCents: 15.5, colorKey: 'green' }).ok).toBe(false);
    expect(parseWith(TierCreateSchema, { priceCents: 1500, colorKey: 'gold' }).ok).toBe(false);
    expect(parseWith(TierUpdateSchema, { active: false }).ok).toBe(true);
    expect(parseWith(TierUpdateSchema, { priceCents: -5 }).ok).toBe(false);
    // the code can never be changed: it is not part of the schema, so it is dropped
    expect(parseWith(TierUpdateSchema, { code: 'BZ999', active: true })).toEqual({
      ok: true,
      value: { active: true },
    });
  });

  it('closing: integers, a limited number of card machines, explicit force', () => {
    const closing = {
      countedCashCents: 12000,
      cardMachineTotals: [{ label: 'Azul', totalCents: 3000 }],
      pixCheckedCents: null,
      closingNotes: '',
      closedBy: 'Maria',
      recounts: 0,
      force: false,
    };
    expect(parseWith(ClosingSchema, closing).ok).toBe(true);
    expect(parseWith(ClosingSchema, { ...closing, countedCashCents: null }).ok).toBe(true);
    expect(parseWith(ClosingSchema, { ...closing, countedCashCents: -1 }).ok).toBe(false);
    expect(parseWith(ClosingSchema, { ...closing, countedCashCents: 0.1 }).ok).toBe(false);
    expect(parseWith(ClosingSchema, { ...closing, force: 'yes' }).ok).toBe(false);
    expect(
      parseWith(ClosingSchema, {
        ...closing,
        cardMachineTotals: Array.from({ length: 7 }, () => ({ label: 'm', totalCents: 1 })),
      }).ok,
    ).toBe(false);
    const { force: _force, ...withoutForce } = closing;
    expect(parseWith(ClosingSchema, withoutForce).ok).toBe(false);
  });

  it('terminal and settings updates', () => {
    expect(parseWith(TerminalUpdateSchema, { name: 'Caixa 3', active: false }).ok).toBe(true);
    expect(parseWith(TerminalUpdateSchema, { name: 'x' }).ok).toBe(false);
    expect(parseWith(SettingsUpdateSchema, { pin: '4321' }).ok).toBe(true);
    expect(parseWith(SettingsUpdateSchema, { pin: '12' }).ok).toBe(false);
    expect(parseWith(SettingsUpdateSchema, { pin: 'abcd' }).ok).toBe(false);
    expect(parseWith(SettingsUpdateSchema, { tagWidthMm: 49.8, tagHeightMm: 84.9 }).ok).toBe(true);
    expect(parseWith(SettingsUpdateSchema, { tagWidthMm: 5 }).ok).toBe(false);
    expect(
      parseWith(SettingsUpdateSchema, {
        contacts: { whatsapp: '(11) 90000-0000', facebook: 'Bazar', instagram: 'bazar' },
      }).ok,
    ).toBe(true);
  });
});
