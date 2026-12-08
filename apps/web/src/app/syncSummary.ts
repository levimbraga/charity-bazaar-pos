import type { SyncInfo } from '../hooks/useSync';
import type { SyncStatus } from '../sync/engine';

export type SyncTone = 'ok' | 'busy' | 'offline' | 'problem';

export interface SyncSummary {
  tone: SyncTone;
  /** Short text for the header. Never only a colour. */
  text: string;
}

const toSend = (count: number) => `${count} a enviar`;

/** Pure: what the header says about the synchronisation. */
export function syncSummary(status: SyncStatus, info: SyncInfo, online: boolean): SyncSummary {
  const { pending } = info;
  if (info.blocked || status.state === 'blocked') {
    return { tone: 'problem', text: '⚠ Computador desligado do bazar' };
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
