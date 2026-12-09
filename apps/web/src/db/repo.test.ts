// The repositories of one terminal on its own database (no server here: see
// src/sync/*.test.ts for the terminal talking to the real server).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { at, OFFICIAL_TIERS, resetDb, resetPairedDb, TERMINAL_A, TERMINAL_B } from '../test/db';
import { addCustom, addTier, emptyCart } from '@charity-bazaar-pos/domain/cart';
import {
  CartNotEmptyError,
  InvalidAmountError,
  InvalidMovementError,
  InvalidOperatorNameError,
  InvalidTemplateError,
  NoOpenSessionError,
  NotPairedError,
  PaymentMismatchError,
  SaleAlreadyCancelledError,
  SaleNotFoundError,
  SessionAlreadyOpenError,
  SessionClosedError,
  UndoNotAllowedError,
} from '@charity-bazaar-pos/domain/errors';
import { addPayment } from '@charity-bazaar-pos/domain/payment';
import { SALE_HOLD_MS, type ServerCashDay } from '@charity-bazaar-pos/domain/sync';
import { DAY_ID, T0, makeDay, makeSale } from '@charity-bazaar-pos/domain/test/factories';
import type { Cart, PriceTier } from '@charity-bazaar-pos/domain/types';
import { exportBackup, getBackupStatus } from './repo/backupRepo';
import { getDayData, getDayView, joinDay, listDays, openDay } from './repo/cashDaysRepo';
import { getDraft, hasDraft, saveDraft } from './repo/draftRepo';
import { buildCsvFiles, buildMovementsCsvFile } from './repo/exportRepo';
import { deleteTemplate, listTemplates, saveTemplate } from './repo/labelTemplatesRepo';
import { createMovement } from './repo/movementsRepo';
import { pendingCount, readyBatch } from './repo/outboxRepo';
import {
  cancelSale,
  checkAllSalesIntegrity,
  checkDayIntegrity,
  finalizeSale,
  getSaleDetail,
  getSalesDataForPeriod,
  undoSale,
} from './repo/salesRepo';
import {
  getAppSettings,
  isDefaultPin,
  markBackupDone,
  setSoundEnabled,
  verifyPin,
} from './repo/settingsRepo';
import {
  changeOperator,
  getRegisterSnapshot,
  registerStateOf,
  type Identity,
} from './repo/terminalRepo';
import { getTierByCode, listActiveTiers, listTiers } from './repo/tiersRepo';
import { db } from './schema';
import { seedIfNeeded } from './seed';

const tier = (code: string): PriceTier => OFFICIAL_TIERS.find((t) => t.code === code)!;

beforeEach(() => resetPairedDb());
afterEach(() => vi.restoreAllMocks());

const open = (floatCents = 5000) =>
  openDay({ operatorName: 'Maria', openingFloatCents: floatCents }, T0);

/** 2 x R$ 10 + R$ 5 + custom R$ 12 = R$ 37, paid Pix R$ 10 + cash R$ 50 (change R$ 23). */
function paidCart(): Cart {
  let cart = addTier(emptyCart(), tier('BZ002'), 'a');
  cart = addTier(cart, tier('BZ002'), 'a2');
  cart = addTier(cart, tier('BZ001'), 'b');
  cart = addCustom(cart, 1200, 'c', 'Casaco');
  cart = addPayment(cart, { method: 'pix', amountCents: 1000 });
  return addPayment(cart, { method: 'cash', receivedCents: 5000 });
}

const debitCart = (): Cart =>
  addPayment(addTier(emptyCart(), tier('BZ004'), 'x'), { method: 'debit' });

const state = async (now = T0) => (await getRegisterSnapshot(now)).state;

describe('first run', () => {
  it('seeds the label templates once and nothing else: tiers come from the server', async () => {
    await resetDb();
    expect(await listTemplates()).toHaveLength(2);
    expect(await listTiers()).toEqual([]);
    expect(await seedIfNeeded()).toBe(false);
    expect((await state()).kind).toBe('unpaired');
  });

  it('an unpaired computer cannot open a day or sell', async () => {
    await resetDb();
    await expect(open()).rejects.toThrow(NotPairedError);
    await expect(finalizeSale(paidCart(), T0)).rejects.toThrow(NoOpenSessionError);
  });
});

describe('register state', () => {
  const identity: Identity = { terminal: TERMINAL_A, token: 't' };
  const today: ServerCashDay = { ...makeDay(), openingConflicts: [] };
  const yesterday: ServerCashDay = { ...makeDay({ id: 'day-2026-12-14' }), openingConflicts: [] };
  const closed: ServerCashDay = { ...today, closedAt: at(1000), closedBy: 'Ana' };
  const operator = { name: 'Maria', dayId: DAY_ID, late: false };

  it('walks through the life of a day', () => {
    expect(registerStateOf(null, null, [], DAY_ID).kind).toBe('unpaired');
    expect(registerStateOf(identity, null, [], DAY_ID)).toEqual({
      kind: 'needs-open',
      todayId: DAY_ID,
      forgotten: [],
    });
    expect(registerStateOf(identity, null, [today], DAY_ID).kind).toBe('needs-join');
    expect(registerStateOf(identity, operator, [today], DAY_ID)).toMatchObject({
      kind: 'selling',
      operator: { name: 'Maria', late: false },
    });
    expect(registerStateOf(identity, operator, [closed], DAY_ID).kind).toBe('closed-today');
    expect(registerStateOf(identity, { ...operator, late: true }, [closed], DAY_ID)).toMatchObject({
      kind: 'selling',
      operator: { late: true },
    });
  });

  it('yesterday left open is reported, and the operator of yesterday is not the operator of today', () => {
    const stale = { ...operator, dayId: yesterday.id };
    expect(registerStateOf(identity, stale, [yesterday], DAY_ID)).toMatchObject({
      kind: 'needs-open',
      forgotten: [{ id: 'day-2026-12-14' }],
    });
    expect(registerStateOf(identity, stale, [yesterday, today], DAY_ID).kind).toBe('needs-join');
    expect(registerStateOf(identity, operator, [yesterday, today], DAY_ID)).toMatchObject({
      kind: 'selling',
      forgotten: [{ id: 'day-2026-12-14' }],
    });
  });
});

describe('cash day', () => {
  it('opens today (São Paulo date) and queues the opening for the server', async () => {
    const day = await open(5000);
    expect(day).toMatchObject({
      id: DAY_ID,
      openedBy: 'Maria',
      openingFloatCents: 5000,
      openedByTerminalId: TERMINAL_A.id,
      closedAt: null,
      syncedAt: null,
      openingConflicts: [],
    });
    expect(await state()).toMatchObject({ kind: 'selling', operator: { name: 'Maria' } });
    const [entry] = await readyBatch(T0);
    expect(entry?.op).toMatchObject({ type: 'day.open', dayId: DAY_ID, openingFloatCents: 5000 });
    expect((await listDays()).map((d) => d.id)).toEqual([DAY_ID]);
  });

  it('a sale made at 23:30 belongs to that day; after midnight a new day must be opened', async () => {
    await open();
    const lateEvening = '2026-12-16T02:30:00.000Z'; // 23:30 of the 15th in São Paulo
    expect((await finalizeSale(debitCart(), lateEvening)).cashDayId).toBe(DAY_ID);
    const afterMidnight = '2026-12-16T03:10:00.000Z';
    expect(await state(afterMidnight)).toMatchObject({
      kind: 'needs-open',
      todayId: 'day-2026-12-16',
      forgotten: [{ id: DAY_ID }],
    });
    await expect(finalizeSale(debitCart(), afterMidnight)).rejects.toThrow(NoOpenSessionError);
    const next = await openDay({ operatorName: 'Ana', openingFloatCents: 0 }, afterMidnight);
    expect(next.id).toBe('day-2026-12-16');
    expect((await finalizeSale(debitCart(), afterMidnight)).number).toBe(1);
  });

  it('cannot open twice; validates the name and the float', async () => {
    await expect(openDay({ operatorName: ' ', openingFloatCents: 0 }, T0)).rejects.toThrow(
      InvalidOperatorNameError,
    );
    await expect(openDay({ operatorName: 'Maria', openingFloatCents: -1 }, T0)).rejects.toThrow(
      InvalidAmountError,
    );
    expect(await db.cashDays.count()).toBe(0);
    expect(await pendingCount()).toBe(0);
    await open();
    await expect(open()).rejects.toThrow(SessionAlreadyOpenError);
  });

  it('joins a day opened by another terminal, and can change operator', async () => {
    await db.cashDays.put({
      ...makeDay({ openedByTerminalId: TERMINAL_B.id, openedBy: 'João' }),
      openingConflicts: [],
    });
    expect((await state()).kind).toBe('needs-join');
    await expect(joinDay(DAY_ID, 'M')).rejects.toThrow(InvalidOperatorNameError);
    await expect(joinDay('day-2026-12-01', 'Maria')).rejects.toThrow(NoOpenSessionError);
    await joinDay(DAY_ID, ' Maria ');
    expect(await state()).toMatchObject({ kind: 'selling', operator: { name: 'Maria' } });
    expect(await pendingCount()).toBe(0); // joining is not an operation for the server
    const sale = await finalizeSale(debitCart(), at(1000));
    expect(sale).toMatchObject({ operatorName: 'Maria', terminalCode: 'A', number: 1 });
    await changeOperator('Ana Paula');
    expect((await finalizeSale(debitCart(), at(2000))).operatorName).toBe('Ana Paula');
    await expect(changeOperator('')).rejects.toThrow(InvalidOperatorNameError);
  });

  it('a closed day only accepts sales when the operator chose to keep selling', async () => {
    await db.cashDays.put({
      ...makeDay({ closedAt: at(500), closedBy: 'Ana' }),
      openingConflicts: [],
    });
    expect((await state()).kind).toBe('closed-today');
    await expect(joinDay(DAY_ID, 'Maria')).rejects.toThrow(NoOpenSessionError);
    await joinDay(DAY_ID, 'Maria', { late: true });
    expect(await state()).toMatchObject({ kind: 'selling', operator: { late: true } });
    // Marked as "after closing" at once, with or without internet: it is never hidden.
    expect(await finalizeSale(debitCart(), at(1000))).toMatchObject({
      cashDayId: DAY_ID,
      lateAfterClose: true,
    });
    const movement = await createMovement(
      { type: 'withdrawal', amountCents: 1000, reason: 'Guardar no cofre' },
      at(1500),
    );
    expect(movement.lateAfterClose).toBe(true);
  });
});

describe('finalizeSale', () => {
  it('writes sale, items, payments and the held operation; clears the draft', async () => {
    await open();
    const cart = paidCart();
    await saveDraft(cart, T0);
    const sale = await finalizeSale(cart, at(1000));
    expect(sale).toMatchObject({
      cashDayId: DAY_ID,
      terminalId: TERMINAL_A.id,
      terminalCode: 'A',
      number: 1,
      operatorName: 'Maria',
      totalCents: 3700,
      itemCount: 4,
      status: 'completed',
      syncedAt: null,
      lateAfterClose: false,
    });
    const detail = (await getSaleDetail(sale.id))!;
    expect(detail.items.map((item) => [item.label, item.qty, item.priceCents])).toEqual([
      ['R$ 10', 2, 1000],
      ['R$ 5', 1, 500],
      ['Casaco', 1, 1200],
    ]);
    expect(detail.payments.map((p) => [p.method, p.amountCents, p.changeCents])).toEqual([
      ['pix', 1000, null],
      ['cash', 2700, 2300],
    ]);
    expect(await hasDraft()).toBe(false);

    // The opening can go now; the sale waits for the undo window.
    expect((await readyBatch(at(1000))).map((entry) => entry.op.type)).toEqual(['day.open']);
    const ready = await readyBatch(at(1000 + SALE_HOLD_MS));
    expect(ready.map((entry) => entry.op.type)).toEqual(['day.open', 'sale.create']);
    expect(ready[1]?.op).toMatchObject({
      sale: { id: sale.id, number: 1, totalCents: 3700 },
      items: [{ position: 0 }, { position: 1 }, { position: 2 }],
      payments: [{ method: 'pix' }, { method: 'cash' }],
    });
    expect((await finalizeSale(debitCart(), at(2000))).number).toBe(2);
  });

  it('numbers are per terminal and per day: the sales of another terminal do not count', async () => {
    await open();
    await db.sales.bulkPut([
      makeSale({ id: 'sale-b-1', terminalId: TERMINAL_B.id, terminalCode: 'B', number: 1 }),
      makeSale({ id: 'sale-b-2', terminalId: TERMINAL_B.id, terminalCode: 'B', number: 2 }),
      makeSale({
        id: 'sale-old',
        terminalId: TERMINAL_A.id,
        cashDayId: 'day-2026-12-14',
        number: 9,
      }),
    ]);
    expect((await finalizeSale(debitCart(), at(1000))).number).toBe(1);
    expect((await finalizeSale(debitCart(), at(2000))).number).toBe(2);
  });

  it('needs a cash day and a fully paid cart', async () => {
    await expect(finalizeSale(paidCart(), T0)).rejects.toThrow(NoOpenSessionError);
    await open();
    const unpaid = addTier(emptyCart(), tier('BZ002'), 'a');
    await expect(finalizeSale(unpaid, T0)).rejects.toThrow(PaymentMismatchError);
    expect(await db.sales.count()).toBe(0);
  });

  it('a failure in the middle of the transaction writes nothing and keeps the draft', async () => {
    await open();
    const cart = paidCart();
    await saveDraft(cart, T0);
    vi.spyOn(db.payments, 'bulkAdd').mockRejectedValueOnce(new Error('QuotaExceededError'));

    await expect(finalizeSale(cart, at(1000))).rejects.toThrow('QuotaExceededError');

    expect(await db.sales.count()).toBe(0);
    expect(await db.saleItems.count()).toBe(0);
    expect(await db.payments.count()).toBe(0);
    expect(await pendingCount()).toBe(1); // only the opening
    expect(await getDraft()).toEqual(cart);

    const sale = await finalizeSale(cart, at(2000));
    expect(sale.number).toBe(1);
    expect(await hasDraft()).toBe(false);
  });
});

describe('cancel and undo', () => {
  it('cancels with a reason; the sale stays, and the cancellation is queued after the sale', async () => {
    await open();
    const sale = await finalizeSale(paidCart(), at(1000));
    const cancelled = await cancelSale(sale.id, '  Cliente desistiu ', at(60_000));
    expect(cancelled).toMatchObject({
      status: 'cancelled',
      cancelReason: 'Cliente desistiu',
      cancelledAt: at(60_000),
      cancelledByTerminalId: TERMINAL_A.id,
      cancelledByOperator: 'Maria',
    });
    expect((await readyBatch(at(60_000))).map((entry) => entry.op.type)).toEqual([
      'day.open',
      'sale.create',
      'sale.cancel',
    ]);
    await expect(cancelSale(sale.id, 'de novo', at(61_000))).rejects.toThrow(
      SaleAlreadyCancelledError,
    );
    const view = (await getDayView(DAY_ID))!;
    expect(view.data.sales).toHaveLength(1);
    expect(view.summary).toMatchObject({ salesCount: 0, cancelledCount: 1, cancelledCents: 3700 });
  });

  it('cancels a sale made on another terminal, and records who did it', async () => {
    await open();
    await db.sales.put(
      makeSale({ id: 'sale-b-1', terminalId: TERMINAL_B.id, terminalCode: 'B', syncedAt: T0 }),
    );
    const cancelled = await cancelSale('sale-b-1', 'Venda duplicada', at(1000));
    expect(cancelled).toMatchObject({
      terminalCode: 'B',
      cancelledByTerminalId: TERMINAL_A.id,
      cancelledByOperator: 'Maria',
    });
  });

  it('refuses an unknown sale, a bad reason and a sale of a closed day', async () => {
    await open();
    await expect(cancelSale('nope', 'motivo', T0)).rejects.toThrow(SaleNotFoundError);
    const sale = await finalizeSale(debitCart(), at(1000));
    await expect(cancelSale(sale.id, 'x', at(2000))).rejects.toThrow();
    await db.cashDays.update(DAY_ID, { closedAt: at(3000), closedBy: 'Ana' });
    await expect(cancelSale(sale.id, 'Valor errado', at(4000))).rejects.toThrow(SessionClosedError);
    expect((await db.sales.get(sale.id))?.status).toBe('completed');
  });

  it('undo within the hold erases the sale and gives its number back', async () => {
    await open();
    const sale = await finalizeSale(paidCart(), at(1000));
    const cart = await undoSale(sale.id, at(5000));
    expect(cart.payments).toEqual([]);
    expect(cart.lines.map((line) => [line.label, line.qty])).toEqual([
      ['Casaco', 1],
      ['R$ 5', 1],
      ['R$ 10', 2],
    ]);
    expect(await getDraft()).toEqual(cart);
    expect(await db.sales.count()).toBe(0);
    expect(await db.saleItems.count()).toBe(0);
    expect(await db.payments.count()).toBe(0);
    expect(await pendingCount()).toBe(1); // only the opening
    await saveDraft(emptyCart(), at(5000));
    expect((await finalizeSale(debitCart(), at(6000))).number).toBe(1);
  });

  it('undo of a sale that already left the outbox cancels it instead', async () => {
    await open();
    const sale = await finalizeSale(debitCart(), at(1000));
    await db.outbox.clear(); // as if the server had confirmed everything
    await undoSale(sale.id, at(1000 + SALE_HOLD_MS));
    expect(await db.sales.get(sale.id)).toMatchObject({
      status: 'cancelled',
      cancelReason: 'Desfeita pelo operador',
    });
    expect((await readyBatch(at(60_000))).map((entry) => entry.op.type)).toEqual(['sale.cancel']);
    expect((await getDraft()).lines).toHaveLength(1);
  });

  it('undo is refused when late, not the last sale, from another terminal, or with a sale in progress', async () => {
    await open();
    const first = await finalizeSale(debitCart(), at(1000));
    const second = await finalizeSale(debitCart(), at(2000));
    await expect(undoSale(first.id, at(3000))).rejects.toThrow(UndoNotAllowedError);
    await expect(undoSale(second.id, at(60_000))).rejects.toThrow(UndoNotAllowedError);
    await saveDraft(paidCart(), at(3000));
    await expect(undoSale(second.id, at(3000))).rejects.toThrow(CartNotEmptyError);
    await saveDraft(emptyCart(), at(3000));
    await db.sales.put(
      makeSale({
        id: 'sale-b-1',
        terminalId: TERMINAL_B.id,
        terminalCode: 'B',
        createdAt: at(3000),
      }),
    );
    await expect(undoSale('sale-b-1', at(3500))).rejects.toThrow(UndoNotAllowedError);
    await expect(undoSale('nope', at(3500))).rejects.toThrow(SaleNotFoundError);
    expect(await db.sales.count()).toBe(3);
  });
});

describe('drawer movements', () => {
  it('records a withdrawal and a deposit; the expected cash follows', async () => {
    await open(5000);
    await finalizeSale(paidCart(), at(1000)); // cash 27,00
    const out = await createMovement(
      { type: 'withdrawal', amountCents: 2000, reason: ' Depósito no banco ' },
      at(2000),
    );
    await createMovement(
      { type: 'deposit', amountCents: 1000, reason: 'Troco do cofre' },
      at(3000),
    );
    expect(out).toMatchObject({
      cashDayId: DAY_ID,
      terminalCode: 'A',
      operatorName: 'Maria',
      reason: 'Depósito no banco',
      syncedAt: null,
    });
    const view = (await getDayView(DAY_ID))!;
    expect(view.summary).toMatchObject({ withdrawalsCents: 2000, depositsCents: 1000 });
    expect(view.summary.cash.expectedCents).toBe(5000 + 2700 + 1000 - 2000);
    expect(view.data.movements.map((movement) => movement.type)).toEqual(['withdrawal', 'deposit']);
    expect((await readyBatch(at(60_000))).map((entry) => entry.op.type)).toEqual([
      'day.open',
      'sale.create',
      'movement.create',
      'movement.create',
    ]);
  });

  it('validates the amount and the reason, and needs a cash day', async () => {
    const movement = { type: 'withdrawal', amountCents: 1000, reason: 'Depósito' } as const;
    await expect(createMovement(movement, T0)).rejects.toThrow(NoOpenSessionError);
    await open();
    await expect(createMovement({ ...movement, amountCents: 0 }, T0)).rejects.toThrow(
      InvalidMovementError,
    );
    await expect(createMovement({ ...movement, reason: 'x' }, T0)).rejects.toThrow(
      InvalidMovementError,
    );
    expect(await db.cashMovements.count()).toBe(0);
  });
});

describe('queries', () => {
  it('day data (all terminals), period data and CSV files', async () => {
    await open();
    const first = await finalizeSale(paidCart(), at(1000));
    await db.sales.put(
      makeSale({
        id: 'sale-b-1',
        terminalId: TERMINAL_B.id,
        terminalCode: 'B',
        createdAt: at(2000),
        totalCents: 0,
        itemCount: 0,
        operatorName: 'João; o "bom"',
      }),
    );
    await cancelSale(first.id, 'Cliente desistiu', at(3000));
    await createMovement({ type: 'withdrawal', amountCents: 1500, reason: '=SOMA(A1)' }, at(4000));

    const data = await getDayData(DAY_ID);
    expect(data.sales.map((sale) => `${sale.terminalCode}-${sale.number}`)).toEqual(['A-1', 'B-1']);
    expect(data.items).toHaveLength(3);
    expect((await getSalesDataForPeriod('2026-12-15', '2026-12-15')).sales).toHaveLength(2);
    expect((await getSalesDataForPeriod('2026-12-16', '2026-12-20')).sales).toHaveLength(0);

    const { salesCsv, itemsCsv } = await buildCsvFiles(data);
    const saleLines = salesCsv.slice(1).trimEnd().split('\r\n');
    expect(saleLines).toHaveLength(3);
    expect(saleLines[1]).toContain(';Caixa 1;Maria;A-1;Cancelada;Cliente desistiu;4;37,00;27,00;');
    expect(saleLines[2]).toContain(';Caixa 2;"João; o ""bom""";B-1;Concluída;');
    const itemLines = itemsCsv.slice(1).trimEnd().split('\r\n');
    expect(itemLines).toHaveLength(4);
    expect(itemLines[1]).toContain(';BZ002;10,00;2;20,00');
    expect(itemLines[3]).toContain(';Casaco;;12,00;1;12,00');
    const movementLines = (await buildMovementsCsvFile(data.movements))
      .slice(1)
      .trimEnd()
      .split('\r\n');
    expect(movementLines).toHaveLength(2);
    // A text that looks like a formula is neutralised.
    expect(movementLines[1]).toContain(";Caixa 1;Maria;Sangria;15,00;'=SOMA(A1)");
  });

  it('integrity checks report tampered data', async () => {
    await open();
    const sale = await finalizeSale(debitCart(), at(1000));
    expect(await checkDayIntegrity(DAY_ID)).toEqual([]);
    expect(await checkAllSalesIntegrity()).toEqual({ sales: 1, issues: [] });
    await db.sales.update(sale.id, { totalCents: 999 });
    expect((await checkDayIntegrity(DAY_ID)).map((issue) => issue.problem)).toEqual([
      'payments_total',
      'items_total',
    ]);
    expect((await checkAllSalesIntegrity()).issues).toHaveLength(2);
  });
});

describe('price tiers (read-only on the terminal)', () => {
  it('lists by price and finds by scanned code, even lowercase or inactive', async () => {
    await db.priceTiers.update('tier-bz003', { active: false });
    expect((await listTiers()).map((t) => t.code)).toEqual([
      'BZ001',
      'BZ002',
      'BZ003',
      'BZ004',
      'BZ005',
    ]);
    expect((await listActiveTiers()).map((t) => t.code)).not.toContain('BZ003');
    expect((await getTierByCode(' bz003 '))?.priceCents).toBe(1500);
    expect(await getTierByCode('BZ999')).toBeUndefined();
  });
});

describe('draft cart', () => {
  it('persists and restores the cart with partial payments', async () => {
    const cart = addPayment(addTier(emptyCart(), tier('BZ005'), 'a'), {
      method: 'pix',
      amountCents: 1000,
    });
    await saveDraft(cart, T0);
    expect(await getDraft()).toEqual(cart);
    await saveDraft(emptyCart(), T0);
    expect(await hasDraft()).toBe(false);
  });
});

describe('settings and PIN', () => {
  it('reads defaults and stores changes', async () => {
    expect(await getAppSettings()).toEqual({
      soundEnabled: true,
      lastBackupAt: null,
      storagePersisted: null,
      showStoreNameOnLabels: true,
    });
    await setSoundEnabled(false);
    await markBackupDone(at(1000));
    expect(await getAppSettings()).toMatchObject({ soundEnabled: false, lastBackupAt: at(1000) });
  });

  it('PIN: 1234 until the coordination chooses one', async () => {
    expect(await verifyPin('1234')).toBe(true);
    expect(await verifyPin('0000')).toBe(false);
    expect(await verifyPin('12345')).toBe(false);
    expect(await isDefaultPin()).toBe(true);
  });
});

describe('label templates', () => {
  it('saves a valid template and keeps exactly one default', async () => {
    const [first] = await listTemplates();
    const custom = await saveTemplate({
      ...first!,
      id: undefined,
      name: ' Minha folha ',
      isDefault: true,
    });
    const all = await listTemplates();
    expect(all).toHaveLength(3);
    expect(all.filter((t) => t.isDefault).map((t) => t.id)).toEqual([custom.id]);
    expect(all[0]?.name).toBe('Minha folha');

    await deleteTemplate(custom.id);
    expect((await listTemplates()).filter((t) => t.isDefault)).toHaveLength(1);
  });

  it('refuses an impossible template and deleting the last one', async () => {
    const [first, second] = await listTemplates();
    await expect(saveTemplate({ ...first!, columns: 9 })).rejects.toThrow(InvalidTemplateError);
    expect((await listTemplates())[0]?.columns).toBe(3);
    await deleteTemplate(second!.id);
    await expect(deleteTemplate(first!.id)).rejects.toThrow(InvalidTemplateError);
    await deleteTemplate('nope');
    expect(await listTemplates()).toHaveLength(1);
    const kept = await saveTemplate({ ...first!, isDefault: false });
    expect(kept.isDefault).toBe(true);
  });
});

describe('backup of this computer', () => {
  it('carries everything, including what was not sent yet, and never the terminal secret', async () => {
    await open();
    const sale = await finalizeSale(paidCart(), at(1000));
    await createMovement({ type: 'deposit', amountCents: 1000, reason: 'Troco' }, at(2000));
    const backup = await exportBackup(at(3000), '0.2.0');
    expect(backup).toMatchObject({ app: 'caixa-bazar', schemaVersion: 2, exportedAt: at(3000) });
    expect(backup.data.terminal).toEqual(TERMINAL_A);
    expect(backup.data.sales.map((s) => s.id)).toEqual([sale.id]);
    expect(backup.data.saleItems).toHaveLength(3);
    expect(backup.data.payments).toHaveLength(2);
    expect(backup.data.cashMovements).toHaveLength(1);
    expect(backup.data.cashDays).toHaveLength(1);
    expect(backup.data.priceTiers).toHaveLength(5);
    expect(backup.data.pendingOperations).toHaveLength(3);
    expect(backup.data.settings.map((setting) => setting.key)).not.toContain('identity');
    expect(JSON.stringify(backup)).not.toContain('token-of-');
    expect(Object.keys(backup.data.legacy).sort()).toEqual([
      'legacyCashSessions',
      'legacyPayments',
      'legacyPriceTiers',
      'legacySaleItems',
      'legacySales',
    ]);
  });

  it('reminder: not on a new computer; after 8 days without one', async () => {
    expect(await getBackupStatus(T0)).toEqual({ lastBackupAt: null, overdue: false });
    await open();
    const week = 7 * 86_400_000;
    expect((await getBackupStatus(at(week))).overdue).toBe(false);
    expect((await getBackupStatus(at(week + 86_400_000))).overdue).toBe(true);
    await markBackupDone(at(week + 86_400_000));
    expect((await getBackupStatus(at(2 * week))).overdue).toBe(false);
    expect((await getBackupStatus(at(3 * week))).overdue).toBe(true);
  });
});
