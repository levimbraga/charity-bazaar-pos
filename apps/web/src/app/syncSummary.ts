import { SYNC_WARNING_AFTER_MS } from '@caixa/domain/sync';
import type { SyncInfo } from '../hooks/useSync';
import type { SyncStatus } from '../sync/engine';

/** `late`: something has been waiting for too long and only exists on this computer. */
export type SyncTone = 'ok' | 'busy' | 'offline' | 'problem' | 'late';

export interface SyncSummary {
  tone: SyncTone;
  /** Short text for the header. Never only a colour. */
  text: string;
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
  return waiting >= SYNC_WARNING_AFTER_MS ? Math.floor(waiting / 60_000) : null;
}

/** "12 min", "3 h", "2 dias" */
export function waitingText(minutes: number): string {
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
        pending > 0
          ? `⚠ Desligado do bazar · ${toSend(pending)}`
          : '⚠ Computador desligado do bazar',
    };
  }
  const late = lateMinutes(info, nowMs);
  if (late !== null) {
    return { tone: 'late', text: `⚠ ${toSend(pending)}`, since: ` há ${waitingText(late)}` };
  }
  if (!online || status.state === 'offline') {
    return {
      tone: 'offline',
      text:
        pending > 0
          ? `● Funcionando sem internet · ${toSend(pending)}`
          : '● Funcionando sem internet',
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
      text: `⚠ ${info.problems.length} ${info.problems.length === 1 ? 'registro precisa' : 'registros precisam'} de atenção`,
    };
  }
  if (pending > 0) return { tone: 'busy', text: `↑ ${toSend(pending)}` };
  return { tone: 'ok', text: '✓ Sincronizado' };
}
