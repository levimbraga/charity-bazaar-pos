// Who asks for a round while another one is running. "Abrir caixa" depends on it:
// the three computers do it together, at the start of the day.
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NetworkError } from './api';
import { SyncEngine } from './engine';

/** Each round waits here until the test ends it. */
const rounds: { end: () => void; fail: (error: Error) => void }[] = [];
vi.mock('./syncOnce', () => ({
  syncOnce: () =>
    new Promise<void>((resolve, reject) => {
      rounds.push({ end: resolve, fail: reject });
    }),
}));
const roundStarted = (count: number) => vi.waitFor(() => expect(rounds).toHaveLength(count));

describe('SyncEngine.request', () => {
  let engine: SyncEngine;
  beforeEach(() => {
    rounds.length = 0;
    engine = new SyncEngine();
  });

  it('answers with a round that started after the call, not with the one in progress', async () => {
    const first = engine.request();
    await roundStarted(1);
    let answered = false;
    const second = engine.request().then((status) => {
      answered = true;
      return status;
    });
    rounds[0]!.end();
    expect((await first).state).toBe('idle');
    await roundStarted(2);
    // The first one may have read the server before another computer opened the day.
    expect(answered).toBe(false);
    rounds[1]!.end();
    expect((await second).state).toBe('idle');
  });

  it('everyone who asks meanwhile shares one round', async () => {
    const first = engine.request();
    await roundStarted(1);
    const others = [engine.request(), engine.request(), engine.request()];
    rounds[0]!.end();
    await first;
    await roundStarted(2);
    rounds[1]!.end();
    await Promise.all(others);
    expect(rounds).toHaveLength(2);
    expect(engine.getStatus().state).toBe('idle');
  });

  it('there was an answer, even if another round is already running', async () => {
    const asked = performance.now();
    const first = engine.request();
    await roundStarted(1);
    void engine.request();
    expect(engine.workedSince(asked)).toBe(false);
    rounds[0]!.end();
    expect((await first).state).toBe('idle');
    await roundStarted(2);
    // This is what "Abrir caixa" used to read as "no internet".
    expect(engine.getStatus().state).toBe('syncing');
    expect(engine.workedSince(asked)).toBe(true);
    rounds[1]!.end();
  });

  it('without internet nothing worked, and the next one tries again', async () => {
    const asked = performance.now();
    const first = engine.request();
    await roundStarted(1);
    const second = engine.request();
    rounds[0]!.fail(new NetworkError('down'));
    expect((await first).state).toBe('offline');
    expect(engine.workedSince(asked)).toBe(false);
    await roundStarted(2);
    rounds[1]!.end();
    expect((await second).state).toBe('idle');
    expect(engine.workedSince(asked)).toBe(true);
  });
});
