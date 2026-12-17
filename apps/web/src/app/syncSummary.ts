import { SYNC_WARNING_AFTER_MS } from '@charity-bazaar-pos/domain/sync';
import type { SyncInfo } from '../hooks/useSync';
import { records } from '../lib/format';
import type { SyncStatus } from '../sync/engine';

/** `late`: something has been waiting for too long and only exists on this computer. */
export type SyncTone = 'ok' | 'busy' | 'offline' | 'problem' | 'late';

export interface SyncSummary {
  tone: SyncTone;
  /** Short text for the header. Never only a colour. */
  text: string;
  /** The same in fewer words, for a small screen: the names of the computer and operator must fit. */
  compact?: string;
  /** How long, when that is too long. A small screen has no room for it in the header. */
  since?: string;
}

const toSend = (count: number) => `${count} a enviar`;

/** Minutes the oldest record has been waiting, once that is too long; null before that. */
export function lateMinutes(
  info: Pick<SyncInfo, 'pending' | 'pendingSince'>,
  nowMs: number,
): number | null {
  if (info.pending === 0 || info.pendingSince === null) return null;
  const waiting = nowMs - Date.parse(info.pendingSince);
  // Recorded "in the future": the clock was corrected since, so nobody knows how long it has been.
  if (waiting < -60_000) return 0;
  return waiting >= SYNC_WARNING_AFTER_MS ? Math.floor(waiting / 60_000) : null;
}

/** "12 min", "3 h", "2 dias" */
export function waitingText(minutes: number): string {
  if (minutes < 1) return 'algum tempo';
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 48 * 60) return `${Math.floor(minutes / 60)} h`;
  return `${Math.floor(minutes / (24 * 60))} dias`;
}

/** Pure: what the header says about the synchronisation. */
export function syncSummary(
  status: SyncStatus,
  info: SyncInfo,
  online: boolean,
  nowMs: number,
): SyncSummary {
  const { pending } = info;
  if (info.blocked || status.state === 'blocked') {
    return {
      tone: 'problem',
      text:
        pending > 0 ? `⚠ Retirado do bazar · ${toSend(pending)}` : '⚠ Computador retirado do bazar',
      compact: pending > 0 ? `⚠ Retirado · ${toSend(pending)}` : '⚠ Retirado',
    };
  }
  if (status.state === 'later') {
    // The database of the bazaar reached its daily limit. Calm: nothing is lost, it goes later.
    return {
      tone: 'offline',
      text:
        pending > 0
          ? `● Os dados vão ser enviados mais tarde · ${toSend(pending)}`
          : '● Os dados vão ser enviados mais tarde',
      compact: pending > 0 ? `● Envio mais tarde · ${toSend(pending)}` : '● Envio mais tarde',
    };
  }
  const late = lateMinutes(info, nowMs);
  const offline = !online || status.state === 'offline';
  if (late !== null) {
    return {
      tone: 'late',
      text: offline ? `⚠ Sem internet · ${toSend(pending)}` : `⚠ ${toSend(pending)}`,
      // The line below the header already says "Sem internet" and for how long.
      ...(offline ? { compact: `⚠ ${toSend(pending)}` } : {}),
      since: ` há ${waitingText(late)}`,
    };
  }
  if (offline) {
    return {
      tone: 'offline',
      text:
        pending > 0
          ? `● Funcionando sem internet · ${toSend(pending)}`
          : '● Funcionando sem internet',
      compact: pending > 0 ? `● Sem internet · ${toSend(pending)}` : '● Sem internet',
    };
  }
  if (status.state === 'error') {
    return {
      tone: 'problem',
      text: pending > 0 ? `⚠ Sem sincronizar · ${toSend(pending)}` : '⚠ Sem sincronizar',
    };
  }
  if (info.problems.length > 0) {
    return {
      tone: 'problem',
      text: `⚠ ${records(info.problems.length)} ${info.problems.length === 1 ? 'precisa' : 'precisam'} de atenção`,
      compact: `⚠ ${info.problems.length} com problema`,
    };
  }
  if (pending > 0) return { tone: 'busy', text: `↑ ${toSend(pending)}` };
  return { tone: 'ok', text: '✓ Sincronizado' };
}
