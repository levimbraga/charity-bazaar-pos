import type { ISODateTime } from '@charity-bazaar-pos/domain/types';
import { BACKUP_REMINDER_DAYS } from '../../db/repo/backupRepo';
import type { SyncInfo } from '../../hooks/useSync';
import { formatDateTime, records } from '../../lib/format';

const REMINDER_MS = BACKUP_REMINDER_DAYS * 24 * 60 * 60 * 1000;

/** True while this computer reaches the cloud from time to time: the cloud is the backup. */
export function isCloudActive(
  info: Pick<SyncInfo, 'lastSyncAt' | 'blocked'>,
  nowMs: number,
): boolean {
  return (
    !info.blocked && info.lastSyncAt !== null && nowMs - Date.parse(info.lastSyncAt) <= REMINDER_MS
  );
}

/** Where the data of this computer is, in one sentence. */
export function cloudText(info: SyncInfo, nowMs: number): { safe: boolean; text: string } {
  const last = (at: ISODateTime | null) =>
    at ? `última sincronização: ${formatDateTime(at)}` : 'nunca sincronizou';
  if (!isCloudActive(info, nowMs)) {
    return {
      safe: false,
      text: `Os dados deste computador não estão indo para a nuvem (${last(info.lastSyncAt)}). Faça uma cópia.`,
    };
  }
  const waiting = info.pending + info.problems.length;
  if (waiting > 0) {
    return {
      safe: false,
      text: `${waiting === 1 ? 'Falta' : 'Faltam'} enviar ${records(waiting)}. O resto está guardado na nuvem (${last(info.lastSyncAt)}).`,
    };
  }
  return {
    safe: true,
    text: `Os dados estão guardados na nuvem (${last(info.lastSyncAt)}).`,
  };
}
