import { fileStamp } from './dates';
import type { BackupData, BackupFile, ISODateTime } from './types';

export const BACKUP_APP = 'caixa-bazar';
/**
 * Version of the backup format = version of the Dexie schema (apps/web/src/db/schema.ts).
 * A test checks they match.
 *
 * Since phase 2 the cloud is the source of truth, so a terminal no longer
 * restores a file: the backup is a safety copy of what is on this computer
 * (including operations not yet sent), to be read by a person if needed.
 */
export const BACKUP_SCHEMA_VERSION = 2;

export function serializeBackup(
  data: BackupData,
  info: { exportedAt: ISODateTime; appVersion: string },
): BackupFile {
  return {
    app: BACKUP_APP,
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt: info.exportedAt,
    appVersion: info.appVersion,
    data,
  };
}

/** `bazar-backup-2026-12-14-1600.json` (local time). */
export function backupFileName(now: ISODateTime, timeZone?: string): string {
  return `bazar-backup-${fileStamp(now, timeZone)}.json`;
}
