import { describe, expect, it } from 'vitest';
import { BACKUP_APP, BACKUP_SCHEMA_VERSION, backupFileName, serializeBackup } from './backup';
import { makeDay, makeMovement, makeSale, makeTier } from './test/factories';
import type { BackupData } from './types';

const data: BackupData = {
  terminal: {
    id: 'term-a',
    name: 'Caixa 1',
    shortCode: 'A',
    active: true,
    pairedAt: '2026-12-01T12:00:00.000Z',
  },
  priceTiers: [makeTier()],
  cashDays: [makeDay()],
  sales: [makeSale()],
  saleItems: [],
  payments: [],
  cashMovements: [makeMovement()],
  settings: [{ key: 'soundEnabled', value: true }],
  labelTemplates: [],
  pendingOperations: [{ opId: 'op-1', type: 'sale.create' }],
  legacy: { cashSessions: [] },
};

describe('backup file', () => {
  it('wraps the data with the app name, the format version and when it was made', () => {
    const file = serializeBackup(data, {
      exportedAt: '2026-12-14T19:00:00.000Z',
      appVersion: '0.2.0',
    });
    expect(file).toEqual({
      app: BACKUP_APP,
      schemaVersion: BACKUP_SCHEMA_VERSION,
      exportedAt: '2026-12-14T19:00:00.000Z',
      appVersion: '0.2.0',
      data,
    });
    expect(BACKUP_SCHEMA_VERSION).toBe(2);
  });

  it('survives JSON round trip (what is written is what is read)', () => {
    const file = serializeBackup(data, {
      exportedAt: '2026-12-14T19:00:00.000Z',
      appVersion: '0.2.0',
    });
    expect(JSON.parse(JSON.stringify(file))).toEqual(file);
  });

  it('file name carries the local date and time', () => {
    expect(backupFileName('2026-12-14T19:00:00.000Z', 'America/Sao_Paulo')).toBe(
      'bazar-backup-2026-12-14-1600.json',
    );
  });
});
