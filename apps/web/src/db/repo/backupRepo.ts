import { serializeBackup, validateBackup } from '@caixa/domain/v1/backup';
import { daysBetween } from '@caixa/domain/dates';
import type { BackupFile, ISODateTime } from '@caixa/domain/v1/types';
import { db } from '../schema';

const BUSINESS_TABLES = [
  db.priceTiers,
  db.cashSessions,
  db.sales,
  db.saleItems,
  db.payments,
  db.settings,
  db.labelTemplates,
];

/** Snapshot of everything except the draft cart, read in a single transaction. */
export async function exportBackup(now: ISODateTime, appVersion: string): Promise<BackupFile> {
  return db.transaction('r', BUSINESS_TABLES, async () => {
    const [priceTiers, cashSessions, sales, saleItems, payments, settings, labelTemplates] =
      await Promise.all([
        db.priceTiers.toArray(),
        db.cashSessions.toArray(),
        db.sales.toArray(),
        db.saleItems.toArray(),
        db.payments.toArray(),
        db.settings.toArray(),
        db.labelTemplates.toArray(),
      ]);
    return serializeBackup(
      { priceTiers, cashSessions, sales, saleItems, payments, settings, labelTemplates },
      { exportedAt: now, appVersion },
    );
  });
}

/**
 * Replaces ALL data with the content of a backup. The file is validated again
 * here, before anything is touched; then everything is swapped in one
 * transaction (all or nothing). The draft cart is discarded.
 */
export async function restoreBackup(raw: unknown): Promise<BackupFile> {
  const backup = validateBackup(raw);
  await db.transaction('rw', [...BUSINESS_TABLES, db.draftCart], async () => {
    await Promise.all([...BUSINESS_TABLES, db.draftCart].map((table) => table.clear()));
    await db.priceTiers.bulkAdd(backup.data.priceTiers);
    await db.cashSessions.bulkAdd(backup.data.cashSessions);
    await db.sales.bulkAdd(backup.data.sales);
    await db.saleItems.bulkAdd(backup.data.saleItems);
    await db.payments.bulkAdd(backup.data.payments);
    await db.settings.bulkAdd(backup.data.settings);
    await db.labelTemplates.bulkAdd(backup.data.labelTemplates);
  });
  return backup;
}

export const BACKUP_REMINDER_DAYS = 7;

export interface BackupStatus {
  lastBackupAt: ISODateTime | null;
  /** More than 7 days without a backup while there is something to lose. */
  overdue: boolean;
}

export async function getBackupStatus(now: ISODateTime): Promise<BackupStatus> {
  const record = await db.settings.get('lastBackupAt');
  const lastBackupAt = (record?.value as ISODateTime | null | undefined) ?? null;
  if (lastBackupAt) {
    return { lastBackupAt, overdue: daysBetween(lastBackupAt, now) > BACKUP_REMINDER_DAYS };
  }
  // Never backed up: only nag once the first cash session is more than a week old.
  const first = await db.cashSessions.orderBy('openedAt').first();
  return {
    lastBackupAt: null,
    overdue: first !== undefined && daysBetween(first.openedAt, now) > BACKUP_REMINDER_DAYS,
  };
}
