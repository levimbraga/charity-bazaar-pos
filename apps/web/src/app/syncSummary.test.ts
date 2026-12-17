import { describe, expect, it } from 'vitest';
import type { SyncInfo } from '../hooks/useSync';
import type { SyncStatus } from '../sync/engine';
import { lateMinutes, syncSummary, waitingText } from './syncSummary';

const NOW = Date.parse('2026-12-15T12:00:00.000Z');
const ago = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();
const info = (changes: Partial<SyncInfo> = {}): SyncInfo => ({
  pending: 0,
  pendingSince: null,
  problems: [],
  lastSyncAt: ago(1),
  blocked: null,
  ...changes,
});
const status = (state: SyncStatus['state'] = 'idle'): SyncStatus => ({ state, lastError: null });

describe('what the header says about sending', () => {
  it('counts quietly during the first five minutes', () => {
    const waiting = info({ pending: 3, pendingSince: ago(4.9) });
    expect(syncSummary(status(), waiting, true, NOW)).toEqual({
      tone: 'busy',
      text: '↑ 3 a enviar',
    });
    expect(syncSummary(status('offline'), waiting, false, NOW)).toEqual({
      tone: 'offline',
      text: '● Funcionando sem internet · 3 a enviar',
      compact: '● Sem internet · 3 a enviar',
    });
  });

  it('after five minutes the counter stands out, with or without internet', () => {
    const waiting = info({ pending: 3, pendingSince: ago(5) });
    const expected = { tone: 'late', text: '⚠ 3 a enviar', since: ' há 5 min' };
    expect(syncSummary(status(), waiting, true, NOW)).toEqual(expected);
    expect(syncSummary(status('offline'), waiting, false, NOW)).toEqual({
      ...expected,
      text: '⚠ Sem internet · 3 a enviar',
      compact: '⚠ 3 a enviar',
    });
    expect(syncSummary(status('error'), waiting, true, NOW)).toEqual(expected);
  });

  it('a computer removed in the panel also says how much it keeps', () => {
    const blocked = info({ pending: 2, pendingSince: ago(60), blocked: 'terminal_revoked' });
    expect(syncSummary(status('blocked'), blocked, true, NOW).text).toBe(
      '⚠ Retirado do bazar · 2 a enviar',
    );
  });

  it('nothing to send is never late, however long without internet', () => {
    expect(lateMinutes(info({ lastSyncAt: ago(600) }), NOW)).toBeNull();
    expect(syncSummary(status(), info(), true, NOW).tone).toBe('ok');
  });

  it('writes long waits in hours and days', () => {
    expect([waitingText(59), waitingText(60), waitingText(47 * 60), waitingText(72 * 60)]).toEqual([
      '59 min',
      '1 h',
      '47 h',
      '3 dias',
    ]);
  });

  it('the database resting until tomorrow is calm, even after a long wait', () => {
    const waiting = info({ pending: 4, pendingSince: ago(90) });
    expect(syncSummary(status('later'), waiting, true, NOW)).toEqual({
      tone: 'offline',
      text: '● Os dados vão ser enviados mais tarde · 4 a enviar',
      compact: '● Envio mais tarde · 4 a enviar',
    });
    expect(syncSummary(status('later'), info(), true, NOW).text).toBe(
      '● Os dados vão ser enviados mais tarde',
    );
  });
});
