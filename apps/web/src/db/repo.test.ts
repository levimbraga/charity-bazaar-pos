import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { at, resetDb } from '../test/db';
import { T0 } from '@caixa/domain/v1/test/factories';
import { BACKUP_SCHEMA_VERSION } from '@caixa/domain/v1/backup';
import { addCustom, addTier, emptyCart } from '@caixa/domain/cart';
import {
  CartNotEmptyError,
  InvalidBackupError,
  InvalidOperatorNameError,
  InvalidPinError,
  InvalidTemplateError,
  InvalidTierError,
  NoOpenSessionError,
  PaymentMismatchError,
  SaleAlreadyCancelledError,
  SaleNotFoundError,
  SessionAlreadyOpenError,
  SessionClosedError,
  UndoNotAllowedError,
} from '@caixa/domain/errors';
import { addPayment } from '@caixa/domain/payment';
import { UNDO_REASON } from '@caixa/domain/v1/sales';
import type { Cart, PriceTier } from '@caixa/domain/v1/types';
import { exportBackup, restoreBackup } from './repo/backupRepo';
import { getDraft, hasDraft, saveDraft } from './repo/draftRepo';
import { deleteTemplate, listTemplates, saveTemplate } from './repo/labelTemplatesRepo';
import {
  cancelSale,
  checkOpenSessionIntegrity,
  finalizeSale,
  getSaleDetail,
  getSalesDataForPeriod,
  getSessionSalesData,
  listSalesBySession,
  undoSale,
} from './repo/salesRepo';
import {
  closeSession,
  getOpenSession,
  getSession,
  getSessionSummary,
  listSessions,
  openSession,
} from './repo/sessionsRepo';
import {
  changePin,
  getAppSettings,
  isDefaultPin,
  markBackupDone,
  setRegisterName,
  setSoundEnabled,
  verifyPin,
} from './repo/settingsRepo';
import {
  createTier,
  getTierByCode,
  listActiveTiers,
  listTiers,
  setTierActive,
  updateTier,
} from './repo/tiersRepo';
import { DB_SCHEMA_VERSION, db } from './schema';
import { seedIfNeeded } from './seed';

let tiers: PriceTier[];
const tier = (code: string) => tiers.find((t) => t.code === code)!;

beforeEach(async () => {
  await resetDb();
  tiers = await listTiers();
});
afterEach(() => vi.restoreAllMocks());

const open = (floatCents = 5000) =>
  openSession(
    { registerName: 'Caixa 1', operatorName: 'Maria', openingFloatCents: floatCents },
    T0,
  );

/** 2 x R$ 10 + R$ 5 + custom R$ 12 = R$ 37, paid Pix R$ 10 + cash R$ 50 (change R$ 23). */
function paidCart(): Cart {
  let cart = addTier(emptyCart(), tier('BZ003'), 'a');
  cart = addTier(cart, tier('BZ003'), 'a2');
  cart = addTier(cart, tier('BZ002'), 'b');
  cart = addCustom(cart, 1200, 'c', 'Casaco');
  cart = addPayment(cart, { method: 'pix', amountCents: 1000 });
  return addPayment(cart, { method: 'cash', receivedCents: 5000 });
}

const debitCart = (): Cart =>
  addPayment(addTier(emptyCart(), tier('BZ005'), 'x'), { method: 'debit' });

describe('schema and seed', () => {
  it('schema version matches the backup version', () => {
    expect(db.verno).toBe(DB_SCHEMA_VERSION);
    expect(BACKUP_SCHEMA_VERSION).toBe(DB_SCHEMA_VERSION);
  });

  it('seeds example tiers, templates, register name and default PIN once', async () => {
    expect(tiers.map((t) => [t.code, t.priceCents, t.label])).toEqual([
      ['BZ001', 200, 'R$ 2'],
      ['BZ002', 500, 'R$ 5'],
      ['BZ003', 1000, 'R$ 10'],
      ['BZ004', 1500, 'R$ 15'],
      ['BZ005', 2000, 'R$ 20'],
      ['BZ006', 3000, 'R$ 30'],
      ['BZ007', 5000, 'R$ 50'],
    ]);
    expect(tiers.every((t) => t.isExample && t.active && t.syncedAt === null)).toBe(true);
    expect(new Set(tiers.map((t) => t.colorKey)).size).toBe(7);
    expect(await listTemplates()).toHaveLength(2);
    expect((await listTemplates())[0]?.isDefault).toBe(true);
    expect((await getAppSettings()).registerName).toBe('Caixa 1');
    expect(await isDefaultPin()).toBe(true);

    // never runs twice, even if every tier is gone
    await db.priceTiers.clear();
    expect(await seedIfNeeded(T0)).toBe(false);
    expect(await db.priceTiers.count()).toBe(0);
  });
});

describe('sessions', () => {
  it('opens a session', async () => {
    expect(await getOpenSession()).toBeUndefined();
    const session = await open(5000);
    expect(session).toMatchObject({
      registerName: 'Caixa 1',
      operatorName: 'Maria',
      openedAt: T0,
      openingFloatCents: 5000,
      closedAt: null,
      countedCashCents: null,
      nextSaleNumber: 1,
      syncedAt: null,
    });
    expect(await getOpenSession()).toEqual(session);
  });

  it('cannot open a second session', async () => {
    await open();
    await expect(open()).rejects.toThrow(SessionAlreadyOpenError);
    expect(await db.cashSessions.count()).toBe(1);
  });

  it('validates operator name and float', async () => {
    await expect(
      openSession({ registerName: 'Caixa 1', operatorName: ' M ', openingFloatCents: 0 }, T0),
    ).rejects.toThrow(InvalidOperatorNameError);
    await expect(
      openSession({ registerName: 'Caixa 1', operatorName: 'Maria', openingFloatCents: 10.5 }, T0),
    ).rejects.toThrow();
    expect(await getOpenSession()).toBeUndefined();
    const session = await openSession(
      { registerName: '   ', operatorName: ' Ana ', openingFloatCents: 0 },
      T0,
    );
    expect(session).toMatchObject({ registerName: 'Caixa 1', operatorName: 'Ana' });
  });

  it('closing with a sale in progress is an error', async () => {
    await open();
    await saveDraft(addTier(emptyCart(), tier('BZ001'), 'a'), T0);
    await expect(closeSession({ countedCashCents: 5000 }, at(1000))).rejects.toThrow(
      CartNotEmptyError,
    );
    expect((await getOpenSession())?.closedAt).toBeNull();
  });

  it('closing without an open session is an error', async () => {
    await expect(closeSession({ countedCashCents: 0 }, T0)).rejects.toThrow(NoOpenSessionError);
  });

  it('closes and the summary adds up', async () => {
    const session = await open(5000);
    await finalizeSale(paidCart(), at(1000)); // 37: pix 10 + cash 27
    await finalizeSale(debitCart(), at(2000)); // 20 debit
    const third = await finalizeSale(paidCart(), at(3000));
    await cancelSale(third.id, 'Venda duplicada', at(4000));

    const preview = await getSessionSummary(session.id, 8000);
    expect(preview).toMatchObject({ expectedCashCents: 7700, differenceCents: 300 });

    const { session: closed, summary } = await closeSession(
      { countedCashCents: 7700, closingNotes: '  tudo certo  ' },
      at(5000),
    );
    expect(closed).toMatchObject({
      closedAt: at(5000),
      countedCashCents: 7700,
      closingNotes: 'tudo certo',
      updatedAt: at(5000),
    });
    expect(summary).toEqual({
      salesCount: 2,
      itemsCount: 5,
      grossCents: 5700,
      byMethod: { cash: 2700, debit: 2000, credit: 0, pix: 1000 },
      changeGivenCents: 2300,
      cancelledCount: 1,
      cancelledCents: 3700,
      openingFloatCents: 5000,
      expectedCashCents: 7700,
      countedCashCents: 7700,
      differenceCents: 0,
      differenceLevel: 'ok',
    });
    expect(await getOpenSession()).toBeUndefined();
    expect(await getSessionSummary(session.id)).toEqual(summary);
    expect(await getSessionSummary('nope')).toBeUndefined();

    // a closed session is read-only
    await expect(finalizeSale(debitCart(), at(6000))).rejects.toThrow(NoOpenSessionError);
    await expect(cancelSale(third.id, 'outro motivo', at(6000))).rejects.toThrow(
      SessionClosedError,
    );
    const [first] = (await listSalesBySession(session.id)).reverse();
    await expect(cancelSale(first!.id, 'Valor errado', at(6000))).rejects.toThrow(
      SessionClosedError,
    );
    await expect(undoSale(first!.id, at(6000))).rejects.toThrow(SessionClosedError);

    // and a new one can be opened afterwards
    const next = await openSession(
      { registerName: 'Caixa 1', operatorName: 'João', openingFloatCents: 0 },
      at(7000),
    );
    expect((await listSessions()).map((s) => s.id)).toEqual([next.id, session.id]);
    expect((await getSession(session.id))?.closedAt).toBe(at(5000));
  });
});

describe('finalizeSale', () => {
  it('writes sale, items and payments, numbers sequentially and clears the draft', async () => {
    const session = await open();
    await saveDraft(paidCart(), T0);
    expect(await hasDraft()).toBe(true);

    const sale1 = await finalizeSale(paidCart(), at(1000));
    const sale2 = await finalizeSale(debitCart(), at(2000));
    expect([sale1.number, sale2.number]).toEqual([1, 2]);
    expect(sale1).toMatchObject({
      sessionId: session.id,
      totalCents: 3700,
      itemCount: 4,
      status: 'completed',
      createdAt: at(1000),
      syncedAt: null,
    });
    expect(await hasDraft()).toBe(false);
    expect(await getDraft()).toEqual(emptyCart());
    expect((await getOpenSession())?.nextSaleNumber).toBe(3);
    expect((await getOpenSession())?.updatedAt).toBe(at(2000));

    const detail = await getSaleDetail(sale1.id);
    expect(detail?.items.map((i) => [i.label, i.priceCents, i.qty, i.tierId])).toEqual([
      ['R$ 10', 1000, 2, tier('BZ003').id],
      ['R$ 5', 500, 1, tier('BZ002').id],
      ['Casaco', 1200, 1, null],
    ]);
    expect(
      detail?.payments.map((p) => [p.method, p.amountCents, p.receivedCents, p.changeCents]),
    ).toEqual([
      ['pix', 1000, null, null],
      ['cash', 2700, 5000, 2300],
    ]);
    expect(await db.saleItems.count()).toBe(4);
    expect(await db.payments.count()).toBe(3);
    expect((await listSalesBySession(session.id)).map((s) => s.number)).toEqual([2, 1]);
    expect(await getSaleDetail('nope')).toBeUndefined();
    expect(await checkOpenSessionIntegrity()).toEqual([]);
  });

  it('needs an open session and a fully paid cart', async () => {
    await expect(finalizeSale(paidCart(), T0)).rejects.toThrow(NoOpenSessionError);
    await open();
    const unpaid = addTier(emptyCart(), tier('BZ001'), 'a');
    await expect(finalizeSale(unpaid, T0)).rejects.toThrow(PaymentMismatchError);
    expect(await db.sales.count()).toBe(0);
  });

  it('a failure in the middle of the transaction writes nothing and keeps the draft', async () => {
    const session = await open();
    const cart = paidCart();
    await saveDraft(cart, T0);
    vi.spyOn(db.payments, 'bulkAdd').mockRejectedValueOnce(new Error('QuotaExceededError'));

    await expect(finalizeSale(cart, at(1000))).rejects.toThrow('QuotaExceededError');

    expect(await db.sales.count()).toBe(0);
    expect(await db.saleItems.count()).toBe(0);
    expect(await db.payments.count()).toBe(0);
    expect((await getSession(session.id))?.nextSaleNumber).toBe(1);
    expect(await getDraft()).toEqual(cart);

    // and trying again works, with the right number
    const sale = await finalizeSale(cart, at(2000));
    expect(sale.number).toBe(1);
    expect(await hasDraft()).toBe(false);
  });
});

describe('cancel and undo', () => {
  it('cancels with a reason; the sale stays listed', async () => {
    const session = await open();
    const sale = await finalizeSale(paidCart(), at(1000));
    const cancelled = await cancelSale(sale.id, '  Cliente desistiu ', at(60_000));
    expect(cancelled).toMatchObject({
      status: 'cancelled',
      cancelReason: 'Cliente desistiu',
      cancelledAt: at(60_000),
      updatedAt: at(60_000),
    });
    expect(await listSalesBySession(session.id)).toHaveLength(1);
    expect(await db.saleItems.count()).toBe(3);
    expect((await getSessionSummary(session.id))?.grossCents).toBe(0);
    await expect(cancelSale(sale.id, 'de novo', at(61_000))).rejects.toThrow(
      SaleAlreadyCancelledError,
    );
  });

  it('refuses an unknown sale or a bad reason', async () => {
    await open();
    const sale = await finalizeSale(debitCart(), at(1000));
    await expect(cancelSale('nope', 'Valor errado', T0)).rejects.toThrow(SaleNotFoundError);
    await expect(cancelSale(sale.id, 'x', T0)).rejects.toThrow();
    expect((await getSaleDetail(sale.id))?.sale.status).toBe('completed');
  });

  it('undo cancels the last sale and returns its items to the cart', async () => {
    const session = await open();
    const cart = paidCart();
    const sale = await finalizeSale(cart, at(1000));
    const restored = await undoSale(sale.id, at(5000));

    expect(restored.payments).toEqual([]);
    expect(restored.lines.map(({ lineId: _l, ...line }) => line)).toEqual(
      cart.lines.map(({ lineId: _l, ...line }) => line),
    );
    expect(await getDraft()).toEqual(restored);
    expect((await getSaleDetail(sale.id))?.sale).toMatchObject({
      status: 'cancelled',
      cancelReason: UNDO_REASON,
    });
    expect((await getSessionSummary(session.id))?.salesCount).toBe(0);

    // fix and finalize again: next number, undone sale stays listed
    const again = await finalizeSale(addPayment(restored, { method: 'pix' }), at(8000));
    expect(again.number).toBe(2);
    expect((await listSalesBySession(session.id)).map((s) => s.status)).toEqual([
      'completed',
      'cancelled',
    ]);
  });

  it('undo is refused when late, not the last sale, or with a sale in progress', async () => {
    await open();
    const first = await finalizeSale(debitCart(), at(0));
    const second = await finalizeSale(debitCart(), at(1000));
    await expect(undoSale(first.id, at(2000))).rejects.toThrow(UndoNotAllowedError);
    await expect(undoSale(second.id, at(60_000))).rejects.toThrow(UndoNotAllowedError);
    await saveDraft(addTier(emptyCart(), tier('BZ001'), 'a'), at(2000));
    await expect(undoSale(second.id, at(3000))).rejects.toThrow(CartNotEmptyError);
    expect((await getSaleDetail(second.id))?.sale.status).toBe('completed');
    expect((await getDraft()).lines).toHaveLength(1);
  });
});

describe('queries', () => {
  it('session data and period data', async () => {
    const session = await open();
    await finalizeSale(paidCart(), '2026-12-15T16:10:00.000Z');
    await finalizeSale(debitCart(), '2026-12-16T12:00:00.000Z');
    const data = await getSessionSalesData(session.id);
    expect(data.sales.map((s) => s.number)).toEqual([1, 2]);
    expect(data.items).toHaveLength(4);
    expect(data.payments).toHaveLength(3);
    expect((await getSessionSalesData('other')).sales).toEqual([]);

    // The test process runs in the machine's time zone; noon UTC is the same local day everywhere near UTC-3.
    const onlySecondDay = await getSalesDataForPeriod('2026-12-16', '2026-12-16');
    expect(onlySecondDay.sales.map((s) => s.number)).toEqual([2]);
    expect(onlySecondDay.items).toHaveLength(1);
    const both = await getSalesDataForPeriod('2026-12-15', '2026-12-16');
    expect(both.sales).toHaveLength(2);
    expect((await getSalesDataForPeriod('2026-11-01', '2026-11-30')).sales).toEqual([]);
  });

  it('integrity check reports tampered data', async () => {
    await open();
    const sale = await finalizeSale(debitCart(), at(1000));
    await db.sales.update(sale.id, { totalCents: 999 });
    expect((await checkOpenSessionIntegrity()).map((i) => i.problem)).toEqual([
      'payments_total',
      'items_total',
    ]);
    await closeSession({ countedCashCents: 0 }, at(2000));
    expect(await checkOpenSessionIntegrity()).toEqual([]);
  });
});

describe('draft cart', () => {
  it('persists and restores the cart with partial payments', async () => {
    const cart = addPayment(addTier(emptyCart(), tier('BZ007'), 'a'), {
      method: 'pix',
      amountCents: 1000,
    });
    await saveDraft(cart, T0);
    expect(await getDraft()).toEqual(cart);
    await saveDraft(emptyCart(), T0);
    expect(await hasDraft()).toBe(false);
  });
});

describe('price tiers', () => {
  it('creates with the next code, which is never reused', async () => {
    const created = await createTier({ priceCents: 250, colorKey: 'pink' }, at(1000));
    expect(created).toMatchObject({
      code: 'BZ008',
      label: 'R$ 2,50',
      priceCents: 250,
      colorKey: 'pink',
      active: true,
      isExample: false,
      sortOrder: 8,
    });
    await setTierActive(created.id, false, at(2000));
    const another = await createTier(
      { priceCents: 300, colorKey: 'amber', label: 'Promo' },
      at(3000),
    );
    expect(another.code).toBe('BZ009');
    expect(another.label).toBe('Promo');
    expect((await listActiveTiers()).map((t) => t.code)).not.toContain('BZ008');
    expect((await listTiers()).map((t) => t.code)).toContain('BZ008');
  });

  it('finds by scanned code, even lowercase or inactive', async () => {
    expect((await getTierByCode('bz003\r'))?.priceCents).toBe(1000);
    await setTierActive(tier('BZ003').id, false, at(1000));
    expect(await getTierByCode('BZ003')).toMatchObject({ active: false });
    expect(await getTierByCode('BZ999')).toBeUndefined();
  });

  it('updates colour, label and price but never the code', async () => {
    const updated = await updateTier(tier('BZ003').id, { priceCents: 1200, label: '' }, at(1000));
    expect(updated).toMatchObject({
      code: 'BZ003',
      priceCents: 1200,
      label: 'R$ 12',
      isExample: false,
      updatedAt: at(1000),
      createdAt: T0,
    });
    const recoloured = await updateTier(tier('BZ003').id, { colorKey: 'indigo' }, at(2000));
    expect(recoloured).toMatchObject({ colorKey: 'indigo', priceCents: 1200, label: 'R$ 12' });
  });

  it('an automatic label follows a new price; a custom one is kept', async () => {
    const repriced = await updateTier(tier('BZ002').id, { priceCents: 700 }, at(1000));
    expect(repriced.label).toBe('R$ 7');
    await updateTier(tier('BZ001').id, { label: 'Promoção' }, at(1000));
    const kept = await updateTier(tier('BZ001').id, { priceCents: 300 }, at(2000));
    expect(kept.label).toBe('Promoção');
  });

  it('validates', async () => {
    await expect(createTier({ priceCents: 0, colorKey: 'blue' }, T0)).rejects.toThrow(
      InvalidTierError,
    );
    await expect(createTier({ priceCents: 100, colorKey: 'lime' as never }, T0)).rejects.toThrow(
      InvalidTierError,
    );
    await expect(updateTier('nope', { priceCents: 100 }, T0)).rejects.toThrow(InvalidTierError);
    await expect(updateTier(tier('BZ001').id, { priceCents: -1 }, T0)).rejects.toThrow(
      InvalidTierError,
    );
    await expect(updateTier(tier('BZ001').id, { colorKey: 'lime' as never }, T0)).rejects.toThrow(
      InvalidTierError,
    );
    await expect(setTierActive('nope', false, T0)).rejects.toThrow(InvalidTierError);
    expect(await db.priceTiers.count()).toBe(7);
  });
});

describe('settings and PIN', () => {
  it('reads defaults and stores changes', async () => {
    expect(await getAppSettings()).toEqual({
      registerName: 'Caixa 1',
      soundEnabled: true,
      lastBackupAt: null,
      storagePersisted: null,
      showStoreNameOnLabels: true,
    });
    await setRegisterName('  Caixa da frente ');
    await setSoundEnabled(false);
    await markBackupDone(at(1000));
    expect(await getAppSettings()).toMatchObject({
      registerName: 'Caixa da frente',
      soundEnabled: false,
      lastBackupAt: at(1000),
    });
    expect(await setRegisterName('   ')).toBe('Caixa 1');
  });

  it('PIN: default 1234, change, verify; only the hash is stored', async () => {
    expect(await verifyPin('1234')).toBe(true);
    expect(await verifyPin('0000')).toBe(false);
    expect(await verifyPin('12345')).toBe(false);
    await changePin('4321');
    expect(await verifyPin('4321')).toBe(true);
    expect(await verifyPin('1234')).toBe(false);
    expect(await isDefaultPin()).toBe(false);
    await expect(changePin('12')).rejects.toThrow(InvalidPinError);
    await expect(changePin('abcd')).rejects.toThrow(InvalidPinError);
    const stored = (await db.settings.get('pinHash'))?.value;
    expect(stored).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(await db.settings.toArray())).not.toContain('4321');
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

describe('backup', () => {
  async function populate() {
    await open(5000);
    await finalizeSale(paidCart(), at(1000));
    const second = await finalizeSale(debitCart(), at(2000));
    await cancelSale(second.id, 'Valor errado', at(3000));
    await closeSession({ countedCashCents: 7700 }, at(4000));
    await openSession(
      { registerName: 'Caixa 1', operatorName: 'João', openingFloatCents: 0 },
      at(5000),
    );
    await finalizeSale(debitCart(), at(6000));
    await createTier({ priceCents: 800, colorKey: 'pink' }, at(7000));
    await changePin('9876');
    await setRegisterName('Caixa da frente');
  }

  const sorted = <T extends { id?: string; key?: string }>(rows: T[]) =>
    [...rows].sort((a, b) => (a.id ?? a.key ?? '').localeCompare(b.id ?? b.key ?? ''));

  it('export -> wipe -> import gives back identical data', async () => {
    await populate();
    await saveDraft(addTier(emptyCart(), tier('BZ001'), 'a'), at(8000));
    const backup = await exportBackup(at(9000), '0.1.0');
    expect(backup).toMatchObject({ app: 'caixa-bazar', schemaVersion: 1, exportedAt: at(9000) });
    expect(backup.data.sales).toHaveLength(3);
    expect(backup.data.cashSessions).toHaveLength(2);
    expect(Object.keys(backup.data)).not.toContain('draftCart');

    // the file really goes through JSON, like the download/upload does
    const fileText = JSON.stringify(backup);

    await db.delete();
    await db.open();
    expect(await db.sales.count()).toBe(0);

    await restoreBackup(JSON.parse(fileText));
    const again = await exportBackup(at(9000), '0.1.0');
    for (const table of Object.keys(backup.data) as (keyof typeof backup.data)[]) {
      expect(sorted(again.data[table] as { id?: string }[])).toEqual(
        sorted(backup.data[table] as { id?: string }[]),
      );
    }
    expect(await hasDraft()).toBe(false);
    expect(await verifyPin('9876')).toBe(true);
    expect((await getOpenSession())?.operatorName).toBe('João');
    expect(await seedIfNeeded(at(10_000))).toBe(false);
    expect(await db.priceTiers.count()).toBe(8);
  });

  it('restoring discards the sale that was in progress', async () => {
    const backup = await exportBackup(at(0), '0.1.0');
    await open();
    await saveDraft(addTier(emptyCart(), tier('BZ001'), 'a'), at(1000));
    expect(await hasDraft()).toBe(true);
    await restoreBackup(backup);
    expect(await hasDraft()).toBe(false);
  });

  it('restoring replaces everything that was there', async () => {
    const empty = await exportBackup(at(0), '0.1.0');
    await populate();
    await restoreBackup(empty);
    expect(await db.sales.count()).toBe(0);
    expect(await db.cashSessions.count()).toBe(0);
    expect(await db.priceTiers.count()).toBe(7);
    expect(await verifyPin('1234')).toBe(true);
  });

  it('an invalid or unknown-version file is refused without touching anything', async () => {
    await populate();
    const before = await exportBackup(at(9000), '0.1.0');
    const good = structuredClone(before);

    const bad: unknown[] = [
      { ...good, schemaVersion: 2 },
      { ...good, app: 'outro' },
      { ...good, data: { ...good.data, sales: undefined } },
      {
        ...good,
        data: { ...good.data, payments: [{ ...good.data.payments[0], saleId: 'ghost' }] },
      },
      'lixo',
      null,
    ];
    for (const file of bad) {
      await expect(restoreBackup(file)).rejects.toThrow(InvalidBackupError);
    }
    expect(await exportBackup(at(9000), '0.1.0')).toEqual(before);
  });

  it('a failure in the middle of the restore rolls everything back', async () => {
    await populate();
    const before = await exportBackup(at(9000), '0.1.0');
    vi.spyOn(db.payments, 'bulkAdd').mockRejectedValueOnce(new Error('disk full'));
    await expect(restoreBackup(structuredClone(before))).rejects.toThrow('disk full');
    expect(await exportBackup(at(9000), '0.1.0')).toEqual(before);
  });
});
