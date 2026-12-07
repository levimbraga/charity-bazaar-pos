import { useLiveQuery } from 'dexie-react-hooks';
import { getBackupStatus, type BackupStatus } from '../db/repo/backupRepo';
import { nowIso } from '../lib/format';

/** When the last backup was made and whether the 7-day reminder is due. */
export function useBackupStatus(): BackupStatus | undefined {
  return useLiveQuery(() => getBackupStatus(nowIso()), []);
}
