import { describe, expect, it } from 'vitest';
import { T0, makeItem, makePayment, makeSale, makeSession, makeTier } from '../test/factories';
import {
  BACKUP_SCHEMA_VERSION,
  backupFileName,
  parseBackup,
  serializeBackup,
  summarizeBackup,
  validateBackup,
} from './backup';
import { InvalidBackupError, type BackupProblem } from './errors';
import { defaultTemplates } from './labels';
import type { BackupData, BackupFile } from './types';

function sampleData(): BackupData {
  const tier = makeTier({ id: 'tier-1' });
  const session = makeSession({ id: 'session-1', closedAt: T0, countedCashCents: 1000 });
  const sale = makeSale({ id: 'sale-1', sessionId: 'session-1', totalCents: 2000, itemCount: 2 });
  return {
    priceTiers: [tier],
    cashSessions: [session],
    sales: [sale],
    saleItems: [makeItem({ id: 'item-1', saleId: 'sale-1', tierId: 'tier-1', qty: 2 })],
    payments: [
      {
        ...makePayment('sale-1', 'cash', 2000, { receivedCents: 5000, changeCents: 3000 }),
        id: 'payment-1',
      },
    ],
    settings: [
      { key: 'registerName', value: 'Caixa 1' },
      { key: 'soundEnabled', value: true },
    ],
    labelTemplates: defaultTemplates(),
  };
}

const sample = (): BackupFile =>
  serializeBackup(sampleData(), { exportedAt: '2026-12-14T19:00:00.000Z', appVersion: '0.1.0' });

/** Deep clone that the test can then corrupt freely. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const corrupt = (change: (file: any) => void): unknown => {
  const file = structuredClone(sample());
  change(file);
  return file;
};

function expectProblem(raw: unknown, problem: BackupProblem) {
  try {
    validateBackup(raw);
  } catch (error) {
    expect(error).toBeInstanceOf(InvalidBackupError);
    expect((error as InvalidBackupError).problem).toBe(problem);
    return;
  }
  expect.unreachable(`expected "${problem}"`);
}

describe('serialize + validate', () => {
  it('produces the documented envelope', () => {
    const file = sample();
    expect(file).toMatchObject({
      app: 'caixa-bazar',
      schemaVersion: 1,
      exportedAt: '2026-12-14T19:00:00.000Z',
      appVersion: '0.1.0',
    });
    expect(Object.keys(file.data).sort()).toEqual(
      [
        'cashSessions',
        'labelTemplates',
        'payments',
        'priceTiers',
        'saleItems',
        'sales',
        'settings',
      ].sort(),
    );
    expect(BACKUP_SCHEMA_VERSION).toBe(1);
  });

  it('a valid file survives JSON round trip unchanged', () => {
    const file = sample();
    expect(parseBackup(JSON.stringify(file))).toEqual(file);
    expect(validateBackup(file)).toEqual(file);
  });

  it('drops unknown fields instead of importing them', () => {
    const raw = corrupt((f) => {
      f.data.sales[0].hacked = true;
      f.extra = 1;
    });
    expect(validateBackup(raw)).toEqual(sample());
  });

  it('summary and file name', () => {
    expect(summarizeBackup(sample())).toEqual({
      exportedAt: '2026-12-14T19:00:00.000Z',
      appVersion: '0.1.0',
      sessions: 1,
      sales: 1,
      items: 1,
      payments: 1,
      tiers: 1,
      templates: 2,
    });
    expect(backupFileName('2026-12-14T19:00:00.000Z', 'America/Sao_Paulo')).toBe(
      'bazar-backup-2026-12-14-1600.json',
    );
  });
});

describe('invalid files are refused', () => {
  it('not JSON', () => {
    expect(() => parseBackup('{ nope')).toThrow(InvalidBackupError);
    expect(() => parseBackup('')).toThrow(/not_json/);
  });

  it.each([null, 42, 'texto', []])('not an object: %j', (raw) => {
    expectProblem(raw, 'not_object');
  });

  it('another app', () => {
    expectProblem(
      corrupt((f) => (f.app = 'outro-app')),
      'wrong_app',
    );
    expectProblem({}, 'wrong_app');
  });

  it.each([2, 0, '1', undefined])('unknown schema version: %j', (version) => {
    expectProblem(
      corrupt((f) => (f.schemaVersion = version)),
      'unknown_version',
    );
  });

  it('bad envelope fields', () => {
    expectProblem(
      corrupt((f) => (f.exportedAt = 'ontem')),
      'bad_record',
    );
    expectProblem(
      corrupt((f) => delete f.appVersion),
      'bad_record',
    );
    expectProblem(
      corrupt((f) => delete f.data),
      'missing_table',
    );
  });

  it.each([
    'priceTiers',
    'cashSessions',
    'sales',
    'saleItems',
    'payments',
    'settings',
    'labelTemplates',
  ])('missing table %s', (table) => {
    expectProblem(
      corrupt((f) => delete f.data[table]),
      'missing_table',
    );
    expectProblem(
      corrupt((f) => (f.data[table] = {})),
      'missing_table',
    );
  });

  it.each<[string, (f: BackupFile) => void]>([
    ['float money', (f) => (f.data.sales[0]!.totalCents = 10.5)],
    ['negative money', (f) => (f.data.payments[0]!.amountCents = -1)],
    ['unknown status', (f) => ((f.data.sales[0] as { status: string }).status = 'paid')],
    ['unknown method', (f) => ((f.data.payments[0] as { method: string }).method = 'boleto')],
    ['unknown colour', (f) => ((f.data.priceTiers[0] as { colorKey: string }).colorKey = 'lime')],
    ['bad date', (f) => (f.data.cashSessions[0]!.openedAt = 'x')],
    ['zero quantity', (f) => (f.data.saleItems[0]!.qty = 0)],
    ['missing field', (f) => delete (f.data.priceTiers[0] as Partial<{ code: string }>).code],
    ['record is not an object', (f) => ((f.data.sales as unknown[])[0] = 'x')],
    ['setting without key', (f) => ((f.data.settings as unknown[])[0] = { value: 1 })],
    ['impossible template', (f) => (f.data.labelTemplates[0]!.columns = 9)],
    [
      'two open sessions',
      (f) => {
        f.data.cashSessions[0]!.closedAt = null;
        f.data.cashSessions.push({ ...f.data.cashSessions[0]!, id: 'session-2' });
      },
    ],
  ])('bad record: %s', (_name, change) => {
    expectProblem(corrupt(change), 'bad_record');
  });

  it('duplicate ids, keys and codes', () => {
    expectProblem(
      corrupt((f) => f.data.sales.push(f.data.sales[0])),
      'duplicate_id',
    );
    expectProblem(
      corrupt((f) => f.data.settings.push({ key: 'registerName', value: 'x' })),
      'duplicate_id',
    );
    expectProblem(
      corrupt((f) => f.data.priceTiers.push({ ...f.data.priceTiers[0], id: 'tier-2' })),
      'duplicate_id',
    );
  });

  it.each<[string, (f: BackupFile) => void]>([
    ['sale without session', (f) => (f.data.sales[0]!.sessionId = 'ghost')],
    ['item without sale', (f) => (f.data.saleItems[0]!.saleId = 'ghost')],
    ['payment without sale', (f) => (f.data.payments[0]!.saleId = 'ghost')],
    ['item with unknown tier', (f) => (f.data.saleItems[0]!.tierId = 'ghost')],
  ])('broken reference: %s', (_name, change) => {
    expectProblem(corrupt(change), 'broken_reference');
  });
});
