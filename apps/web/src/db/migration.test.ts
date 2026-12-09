// Opens a database exactly as phase 1 (schema version 1) left it and checks
// what version 2 makes of it: nothing is lost, nothing old gets in the way.
import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { afterEach, describe, expect, it } from 'vitest';
import { BACKUP_SCHEMA_VERSION } from '@charity-bazaar-pos/domain/backup';
import { T0 } from '@charity-bazaar-pos/domain/test/factories';
import { TERMINAL_A } from '../test/db';
import { exportBackup } from './repo/backupRepo';
import { openDay } from './repo/cashDaysRepo';
import { verifyPin } from './repo/settingsRepo';
import { saveIdentity } from './repo/terminalRepo';
import { CaixaDb, DB_SCHEMA_VERSION, db, setDatabase } from './schema';
import { seedIfNeeded } from './seed';

const NAME = 'caixa-bazar-migration-test';

/** The phase 1 schema, copied from its release. */
function phase1Db(): Dexie {
  const old = new Dexie(NAME);
  old.version(1).stores({
    priceTiers: 'id, &code, sortOrder, active',
    cashSessions: 'id, openedAt, closedAt',
    sales: 'id, sessionId, [sessionId+number], createdAt, status',
    saleItems: 'id, saleId',
    payments: 'id, saleId, method',
    draftCart: 'id',
    settings: 'key',
    labelTemplates: 'id',
  });
  return old;
}

const meta = { createdAt: T0, updatedAt: T0, syncedAt: null };
const SESSION = {
  id: 'session-1',
  registerName: 'Caixa da frente',
  operatorName: 'Maria',
  openedAt: T0,
  openingFloatCents: 5000,
  closedAt: null,
  countedCashCents: null,
  closingNotes: '',
  nextSaleNumber: 3,
  ...meta,
};
const SALES = [1, 2].map((number) => ({
  id: `sale-${number}`,
  sessionId: 'session-1',
  number,
  totalCents: 1000 * number,
  itemCount: number,
  status: 'completed',
  cancelledAt: null,
  cancelReason: null,
  ...meta,
}));
const ITEMS = SALES.map((sale) => ({
  id: `item-${sale.number}`,
  saleId: sale.id,
  tierId: 'old-tier-2',
  label: 'R$ 10',
  priceCents: 1000,
  qty: sale.number,
  position: 0,
  ...meta,
}));
const PAYMENTS = SALES.map((sale) => ({
  id: `pay-${sale.number}`,
  saleId: sale.id,
  method: 'pix',
  amountCents: sale.totalCents,
  receivedCents: null,
  changeCents: null,
  position: 0,
  ...meta,
}));
const TIERS = [200, 1000].map((priceCents, index) => ({
  id: `old-tier-${index + 1}`,
  code: `BZ00${index + 1}`,
  label: `R$ ${priceCents / 100}`,
  priceCents,
  colorKey: 'slate',
  active: true,
  sortOrder: index + 1,
  isExample: true,
  ...meta,
}));
const DRAFT = {
  id: 'current',
  cart: {
    lines: [{ lineId: 'l1', tierId: 'old-tier-2', label: 'R$ 10', priceCents: 1000, qty: 1 }],
    payments: [],
  },
  updatedAt: T0,
};
/** Any stored value: these tests only check that it survives the upgrade. */
const PIN_4321 = '1f6c7a1d2a0a4f2a0f8d2a2d3e7b7d3b';

async function createPhase1Database(pinHash: string): Promise<void> {
  const old = phase1Db();
  await old.open();
  await old.table('cashSessions').add(SESSION);
  await old.table('sales').bulkAdd(SALES);
  await old.table('saleItems').bulkAdd(ITEMS);
  await old.table('payments').bulkAdd(PAYMENTS);
  await old.table('priceTiers').bulkAdd(TIERS);
  await old.table('draftCart').add(DRAFT);
  await old.table('settings').bulkAdd([
    { key: 'seeded', value: true },
    { key: 'registerName', value: 'Caixa da frente' },
    { key: 'soundEnabled', value: false },
    { key: 'pinHash', value: pinHash },
    { key: 'lastBackupAt', value: T0 },
  ]);
  await old.table('labelTemplates').add({ id: 'tpl-1', name: 'Minha etiqueta', isDefault: true });
  expect(old.verno).toBe(1);
  old.close();
}

const original = db;
afterEach(async () => {
  await db.delete();
  setDatabase(original);
});

describe('upgrade from phase 1 (schema 1 -> 2)', () => {
  it('the schema and the backup format have the same version', () => {
    expect(DB_SCHEMA_VERSION).toBe(2);
    expect(BACKUP_SCHEMA_VERSION).toBe(DB_SCHEMA_VERSION);
  });

  it('keeps every phase 1 record in the legacy tables and starts phase 2 empty', async () => {
    await createPhase1Database(PIN_4321);
    const upgraded = new CaixaDb(NAME);
    setDatabase(upgraded);
    await upgraded.open();
    expect(upgraded.verno).toBe(2);

    // Nothing was lost...
    expect(await upgraded.legacyCashSessions.toArray()).toEqual([SESSION]);
    expect(await upgraded.legacySales.orderBy('id').toArray()).toEqual(SALES);
    expect(await upgraded.legacySaleItems.orderBy('id').toArray()).toEqual(ITEMS);
    expect(await upgraded.legacyPayments.orderBy('id').toArray()).toEqual(PAYMENTS);
    expect(await upgraded.legacyPriceTiers.orderBy('id').toArray()).toEqual(TIERS);
    // ...and nothing old is mixed with the new data.
    expect(upgraded.tables.map((table) => table.name)).not.toContain('cashSessions');
    for (const table of ['sales', 'saleItems', 'payments', 'priceTiers', 'cashDays', 'outbox']) {
      expect(await upgraded.table(table).count(), table).toBe(0);
    }

    // What still makes sense stays where it was.
    expect(await upgraded.draftCart.get('current')).toEqual(DRAFT);
    expect((await upgraded.labelTemplates.get('tpl-1'))?.name).toBe('Minha etiqueta');
    const settings = new Map(
      (await upgraded.settings.toArray()).map((setting) => [setting.key, setting.value]),
    );
    expect(settings.get('soundEnabled')).toBe(false);
    expect(settings.get('lastBackupAt')).toBe(T0);
    expect(settings.get('pinHash')).toBe(PIN_4321);
    expect(settings.has('registerName')).toBe(false);
    // The seed does not run again on an upgraded database.
    expect(await seedIfNeeded()).toBe(false);
    expect(await upgraded.labelTemplates.count()).toBe(1);
  });

  it('the PIN chosen in phase 1 keeps working until the coordination chooses one', async () => {
    const { hashPin } = await import('../lib/pin');
    await createPhase1Database(await hashPin('4321'));
    const upgraded = new CaixaDb(NAME);
    setDatabase(upgraded);
    await upgraded.open();
    expect(await verifyPin('4321')).toBe(true);
    expect(await verifyPin('1234')).toBe(false);
    await upgraded.settings.put({
      key: 'shared',
      value: {
        pinHash: await hashPin('9999'),
        contacts: { whatsapp: '', facebook: '', instagram: '' },
        tagWidthMm: 49.8,
        tagHeightMm: 84.9,
      },
    });
    expect(await verifyPin('9999')).toBe(true);
    expect(await verifyPin('4321')).toBe(false);
  });

  it('the upgraded computer works as a terminal and its backup carries the old data', async () => {
    await createPhase1Database(PIN_4321);
    const upgraded = new CaixaDb(NAME);
    setDatabase(upgraded);
    await upgraded.open();
    await saveIdentity({ terminal: TERMINAL_A, token: 'secret-token' });
    const day = await openDay({ operatorName: 'Maria', openingFloatCents: 5000 }, T0);
    expect(day.id).toBe('day-2026-12-15');

    const backup = await exportBackup(T0, '0.2.0');
    expect(backup.schemaVersion).toBe(2);
    expect(backup.data.legacy.legacySales).toEqual(SALES);
    expect(backup.data.legacy.legacyCashSessions).toEqual([SESSION]);
    expect(backup.data.cashDays).toHaveLength(1);
    expect(backup.data.pendingOperations).toHaveLength(1);
    expect(backup.data.terminal).toEqual(TERMINAL_A);
    expect(JSON.stringify(backup)).not.toContain('secret-token');
  });

  it('a brand-new computer gets the same schema without any legacy data', async () => {
    const fresh = new CaixaDb(NAME);
    setDatabase(fresh);
    await fresh.open();
    expect(fresh.verno).toBe(2);
    expect(await fresh.legacySales.count()).toBe(0);
    expect(await seedIfNeeded()).toBe(true);
    expect(await fresh.labelTemplates.count()).toBeGreaterThan(0);
  });
});
