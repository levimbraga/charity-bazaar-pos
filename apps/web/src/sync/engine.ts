// Keeps the terminal in step with the server in the background: right after
// each operation, every few seconds, and when the internet or the window comes
// back. One round at a time; failures back off up to one minute.
import { liveQuery, type Subscription } from 'dexie';
import { SYNC_BACKOFF_MAX_MS, SYNC_INTERVAL_MS } from '@charity-bazaar-pos/domain/sync';
import type { ISODateTime } from '@charity-bazaar-pos/domain/types';
import { nextReleaseAt, pendingCount, unsentCount } from '../db/repo/outboxRepo';
import { SETTING_KEYS, setSetting } from '../db/repo/settingsRepo';
import { getIdentity } from '../db/repo/terminalRepo';
import { clockOffsetFrom, getClockOffset, nowIso, setClockOffset } from '../lib/clock';
import { ApiError, NetworkError, api, isDailyLimit } from './api';
import { syncOnce } from './syncOnce';

export type SyncState =
  /** Nothing happening; the last round worked (or there was none yet). */
  | 'idle'
  | 'syncing'
  /** The server cannot be reached: no internet, or it is down. */
  | 'offline'
  /** The server answered with an error. */
  | 'error'
  /** The server does not accept this terminal (removed in the panel). */
  | 'blocked'
  /**
   * The server's database is resting until tomorrow (daily limit of the free plan).
   * Nothing is wrong here: the sales are kept and go later.
   */
  | 'later';

export interface SyncStatus {
  state: SyncState;
  /** Technical detail of the last failure, for the "Sincronização" screen. */
  lastError: string | null;
}

/** Delay before the next round after `failures` failed rounds in a row. */
export function retryDelay(failures: number): number {
  if (failures <= 0) return SYNC_INTERVAL_MS;
  return Math.min(SYNC_INTERVAL_MS * 2 ** Math.min(failures, 10), SYNC_BACKOFF_MAX_MS);
}

function onServerTime(serverTime: ISODateTime): void {
  const offset = clockOffsetFrom(serverTime, Date.now());
  if (Math.abs(offset - getClockOffset()) < 1000) return;
  setClockOffset(offset);
  void setSetting(SETTING_KEYS.clockOffsetMs, offset).catch(() => undefined);
}

export class SyncEngine {
  private status: SyncStatus = { state: 'idle', lastError: null };
  private readonly listeners = new Set<() => void>();
  private running: Promise<SyncStatus> | null = null;
  /** The round that starts when the one in progress ends, shared by everyone who asked meanwhile. */
  private next: Promise<SyncStatus> | null = null;
  /** `performance.now()` of the last round that worked. */
  private lastSuccess = -Infinity;
  private failures = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private started = false;
  private outboxWatch: Subscription | null = null;
  /** What `pagehide` needs, kept in memory: there is no time to read the database then. */
  private farewell: { token: string; waiting: number; setAside: number } | null = null;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  readonly getStatus = (): SyncStatus => this.status;

  private setStatus(next: SyncStatus): void {
    if (next.state === this.status.state && next.lastError === this.status.lastError) return;
    this.status = next;
    for (const listener of this.listeners) listener();
  }

  private readonly wake = (): void => {
    void this.request();
  };

  private readonly onVisibility = (): void => {
    if (document.visibilityState === 'visible') this.wake();
  };

  private readonly onPageHide = (): void => {
    if (!this.farewell) return;
    // Tells the closing screen that this terminal left, and with how much still to send.
    const { token, waiting, setAside } = this.farewell;
    void api.bye(token, waiting + setAside).catch(() => undefined);
  };

  start(): void {
    if (this.started) return;
    this.started = true;
    window.addEventListener('online', this.wake);
    window.addEventListener('focus', this.wake);
    document.addEventListener('visibilitychange', this.onVisibility);
    window.addEventListener('pagehide', this.onPageHide);
    // Anything new in the outbox is sent right away.
    let known = -1;
    this.outboxWatch = liveQuery(pendingCount).subscribe({
      next: (count) => {
        if (this.farewell) this.farewell = { ...this.farewell, waiting: count };
        if (count > known && known !== -1) this.wake();
        known = count;
      },
      error: () => undefined,
    });
    this.wake();
  }

  stop(): void {
    this.started = false;
    clearTimeout(this.timer);
    this.outboxWatch?.unsubscribe();
    this.outboxWatch = null;
    window.removeEventListener('online', this.wake);
    window.removeEventListener('focus', this.wake);
    document.removeEventListener('visibilitychange', this.onVisibility);
    window.removeEventListener('pagehide', this.onPageHide);
  }

  /**
   * Runs a round that starts after this call: now, or right after the one in
   * progress, which may already have asked the server what the caller wants to know.
   * Resolves with how that round ended; never rejects.
   *
   * Use this answer, not `getStatus()` after waiting: by then another round may have
   * started, and "syncing" says nothing about the one that ended.
   */
  request(): Promise<SyncStatus> {
    if (!this.running) return this.run();
    this.next ??= this.running.then(() => {
      this.next = null;
      return this.running ?? this.run();
    });
    return this.next;
  }

  /** Did a whole round work since this moment (`performance.now()`)? Says whether there is internet. */
  workedSince(moment: number): boolean {
    return this.lastSuccess >= moment;
  }

  private run(): Promise<SyncStatus> {
    this.running = this.round().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private async round(): Promise<SyncStatus> {
    clearTimeout(this.timer);
    let outcome: SyncStatus;
    try {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        throw new NetworkError('the browser is offline');
      }
      this.setStatus({ state: 'syncing', lastError: this.status.lastError });
      await syncOnce({ now: nowIso, onServerTime });
      this.failures = 0;
      this.lastSuccess = performance.now();
      outcome = { state: 'idle', lastError: null };
    } catch (error) {
      this.failures += 1;
      const detail = error instanceof Error ? error.message : String(error);
      const state: SyncState =
        error instanceof NetworkError
          ? 'offline'
          : error instanceof ApiError && error.status === 401
            ? 'blocked'
            : isDailyLimit(error)
              ? 'later'
              : 'error';
      if (state === 'error') console.error('Sync failed', error);
      outcome = { state, lastError: detail };
    }
    this.setStatus(outcome);
    await this.remember();
    if (this.started) await this.schedule();
    return outcome;
  }

  private async remember(): Promise<void> {
    try {
      const identity = await getIdentity();
      const waiting = await pendingCount();
      const setAside = Math.max(0, (await unsentCount()) - waiting);
      this.farewell = identity ? { token: identity.token, waiting, setAside } : null;
    } catch {
      // The database is closing: nothing to remember.
    }
  }

  private async schedule(): Promise<void> {
    let delay = retryDelay(this.failures);
    try {
      // A sale being held for "Desfazer" goes out as soon as its time comes.
      const release = await nextReleaseAt(nowIso());
      if (release !== null && this.failures === 0) {
        delay = Math.min(delay, Math.max(250, Date.parse(release) - Date.parse(nowIso()) + 50));
      }
    } catch {
      // Keep the regular delay.
    }
    clearTimeout(this.timer);
    this.timer = setTimeout(this.wake, delay);
  }
}

/** The engine of this terminal. Started by the app shell once the database is open. */
export const syncEngine = new SyncEngine();
