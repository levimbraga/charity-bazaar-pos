import { useLiveQuery } from 'dexie-react-hooks';
import { useSyncExternalStore } from 'react';
import { listProblems, pendingCount, type SyncProblem } from '../db/repo/outboxRepo';
import { SETTING_KEYS, getSetting } from '../db/repo/settingsRepo';
import type { ISODateTime } from '@caixa/domain/types';
import { syncEngine, type SyncStatus } from '../sync/engine';
import type { SyncBlock } from '../sync/syncOnce';

/** What the background synchronisation is doing right now. */
export function useSyncStatus(): SyncStatus {
  return useSyncExternalStore(syncEngine.subscribe, syncEngine.getStatus);
}

export interface SyncInfo {
  /** Operations recorded here that the server has not confirmed yet. */
  pending: number;
  /** Operations the server refused, or that could not be sent after several tries. */
  problems: SyncProblem[];
  lastSyncAt: ISODateTime | null;
  /** The server does not accept this terminal any more. */
  blocked: SyncBlock | null;
}

/** Undefined until the first read. */
export function useSyncInfo(): SyncInfo | undefined {
  return useLiveQuery(async () => {
    const [pending, problems, lastSyncAt, blocked] = await Promise.all([
      pendingCount(),
      listProblems(),
      getSetting<ISODateTime | null>(SETTING_KEYS.lastSyncAt, null),
      getSetting<SyncBlock | null>(SETTING_KEYS.syncBlocked, null),
    ]);
    return { pending, problems, lastSyncAt, blocked };
  }, []);
}
