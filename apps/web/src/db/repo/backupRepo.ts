import { serializeBackup } from '@charity-bazaar-pos/domain/backup';
import { daysBetween } from '@charity-bazaar-pos/domain/dates';
import type { BackupFile, ISODateTime } from '@charity-bazaar-pos/domain/types';
import { LEGACY_TABLES, db } from '../schema';
import { SETTING_KEYS } from './settingsRepo';
import type { Identity } from './terminalRepo';

/**
 * Safety copy of what is on this computer, read in a single transaction:
 * the mirror of the cash days, what is still waiting to be sent, what the
 * server refused and the phase 1 data. The terminal's secret is left out, so
 * the file can be e-mailed. Since phase 2 the server holds the official data:
 * this file is for a person to read if something goes wrong, not to restore.
 */
export async function exportBackup(now: ISODateTime, appVersion: string): Promise<BackupFile> {
  return db.transaction('r', db.tables, async () => {
    const [
      priceTiers,
      cashDays,
      sales,
      saleItems,
      payments,
      cashMovements,
      settings,
      labelTemplates,
      outbox,
      problems,
    ] = await Promise.all([
      db.priceTiers.toArray(),
      db.cashDays.toArray(),
      db.sales.toArray(),
      db.saleItems.toArray(),
      db.payments.toArray(),
      db.cashMovements.toArray(),
      db.settings.toArray(),
      db.labelTemplates.toArray(),
      db.outbox.orderBy('seq').toArray(),
      db.syncProblems.toArray(),
    ]);
    const identity = settings.find((setting) => setting.key === SETTING_KEYS.identity)?.value as
      Identity | undefined;
    const legacy: Record<string, unknown[]> = {};
    for (const name of LEGACY_TABLES) legacy[name] = await db.table(name).toArray();
    return serializeBackup(
      {
        terminal: identity?.terminal ?? null,
        priceTiers,
        cashDays,
        sales,
        saleItems,
        payments,
        cashMovements,
        settings: settings.filter((setting) => setting.key !== SETTING_KEYS.identity),
        labelTemplates,
        pendingOperations: [...outbox, ...problems],
        legacy,
      },
      { exportedAt: now, appVersion },
    );
  });
}

export const BACKUP_REMINDER_DAYS = 7;

export interface BackupStatus {
  lastBackupAt: ISODateTime | null;
  /** More than 7 days without a backup while there is something to lose. */
  overdue: boolean;
}

export async function getBackupStatus(now: ISODateTime): Promise<BackupStatus> {
  const record = await db.settings.get(SETTING_KEYS.lastBackupAt);
  const lastBackupAt = (record?.value as ISODateTime | null | undefined) ?? null;
  if (lastBackupAt) {
    return { lastBackupAt, overdue: daysBetween(lastBackupAt, now) > BACKUP_REMINDER_DAYS };
  }
  // Never backed up: only nag once the first cash day is more than a week old.
  const first = await db.cashDays.orderBy('id').first();
  return {
    lastBackupAt: null,
    overdue: first !== undefined && daysBetween(first.openedAt, now) > BACKUP_REMINDER_DAYS,
  };
}
