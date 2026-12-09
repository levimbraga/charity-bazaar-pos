// Trying again by itself after a server failure: the rule, and then closing the
// day and pairing against the real server code with the answer cut on the way
// back (the server did the work, Cloudflare answered 1102) or before it.
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DAY_ID, T0 } from '@charity-bazaar-pos/domain/test/factories';
import type { ClosingRequest } from '@charity-bazaar-pos/domain/schemas';
import { openDay } from '../db/repo/cashDaysRepo';
import { closeDay } from '../db/repo/closingRepo';
import { pairTerminal } from '../db/repo/pairingRepo';
import { getIdentity } from '../db/repo/terminalRepo';
import { CaixaDb, db, setDatabase } from '../db/schema';
import { seedIfNeeded } from '../db/seed';
import { startTestServer, type TestServer } from '../test/server';
import { ApiError, NetworkError, configureApi, type FetchLike } from './api';
import { SERVER_RETRY_DELAYS_MS, randomToken, withServerRetry } from './retry';
import { syncOnce } from './syncOnce';

const noWait = () => Promise.resolve();
const serverError = () => new ApiError(503, 'unknown', null);

describe('withServerRetry', () => {
  it('tries three more times after a server failure, waiting longer each time', async () => {
    const waits: number[] = [];
    const retries: number[] = [];
    const run = vi.fn(() => Promise.reject(serverError()));
    await expect(
      withServerRetry(run, {
        onRetry: (retry) => retries.push(retry),
        wait: (ms) => {
          waits.push(ms);
          return Promise.resolve();
        },
      }),
    ).rejects.toMatchObject({ status: 503 });
    expect(run).toHaveBeenCalledTimes(4);
    expect(retries).toEqual([1, 2, 3]);
    expect(waits).toEqual([...SERVER_RETRY_DELAYS_MS]);
    expect(waits).toEqual([1_000, 2_000, 4_000]);
  });

  it('stops as soon as one try works', async () => {
    const run = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(serverError())
      .mockRejectedValueOnce(serverError())
      .mockResolvedValue('ok');
    const onRetry = vi.fn();
    await expect(withServerRetry(run, { onRetry, wait: noWait })).resolves.toBe('ok');
    expect(run).toHaveBeenCalledTimes(3);
    expect(onRetry).toHaveBeenCalledTimes(2);
  });

  it('does not repeat a refusal or a missing internet: those are shown at once', async () => {
    for (const error of [
      new ApiError(409, 'totals_changed', null),
      new ApiError(400, 'invalid_code', null),
      new NetworkError('offline'),
    ]) {
      const run = vi.fn(() => Promise.reject(error));
      const onRetry = vi.fn();
      await expect(withServerRetry(run, { onRetry, wait: noWait })).rejects.toBe(error);
      expect(run).toHaveBeenCalledTimes(1);
      expect(onRetry).not.toHaveBeenCalled();
    }
  });

  it('makes tokens the server accepts', () => {
    const tokens = new Set(Array.from({ length: 50 }, randomToken));
    expect(tokens.size).toBe(50);
    for (const token of tokens) expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });
});

/** What Cloudflare sends when it stops a Worker (error 1102): an HTML page, status 503. */
const CUT_PAGE = () =>
  new Response('<html><body>Error 1102: Worker exceeded resource limits</body></html>', {
    status: 503,
    headers: { 'Content-Type': 'text/html' },
  });

type Fault = 'after' | 'before' | null;

/**
 * Between the terminal and the server: for each request to `path`, takes the
 * next fault of the list. `after` lets the server do the work and loses the
 * answer; `before` fails without reaching the server.
 */
function faulty(server: TestServer, path: RegExp, faults: Fault[]): FetchLike {
  return async (input, init) => {
    if (!path.test(input)) return server.fetch(input, init);
    const fault = faults.shift() ?? null;
    if (fault === 'before') return CUT_PAGE();
    const answer = await server.fetch(input, init);
    return fault === 'after' ? CUT_PAGE() : answer;
  };
}

describe('against the real server, with the answer cut', () => {
  const original = db;
  let server: TestServer;
  let database: CaixaDb;
  let now = T0;
  const deps = { now: () => now };

  beforeEach(async () => {
    now = T0;
    server = await startTestServer();
    configureApi({ fetch: server.fetch, baseUrl: '' });
    database = new CaixaDb(`retry-test-${crypto.randomUUID()}`);
    await database.open();
    setDatabase(database);
    await seedIfNeeded();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await database.delete();
    setDatabase(original);
  });

  async function count(sql: string): Promise<number> {
    const row = await server.d1.prepare(sql).first<{ n: number }>();
    return row?.n ?? 0;
  }

  const CLOSING: ClosingRequest = {
    countedCashCents: 5_000,
    cardMachineTotals: [],
    pixCheckedCents: null,
    closingNotes: '',
    closedBy: 'Maria',
    recounts: 0,
    force: false,
  };

  async function pairedWithOpenDay(): Promise<void> {
    await pairTerminal(await server.pairingCode(), 'Caixa 1');
    await syncOnce(deps);
    await openDay({ operatorName: 'Maria', openingFloatCents: 5_000 }, now);
    expect(await syncOnce(deps)).toBe('synced');
  }

  it('closing: the server closed but the answer was lost, twice; the third try gets the closing', async () => {
    await pairedWithOpenDay();
    configureApi({ fetch: faulty(server, /\/close$/, ['after', 'before', 'after']) });
    const retries: number[] = [];
    const result = await closeDay(DAY_ID, CLOSING, {
      onRetry: (retry) => retries.push(retry),
      wait: noWait,
    });
    expect(retries).toEqual([1, 2, 3]);
    expect(result.day.closedAt).not.toBeNull();
    expect(result.summary.cash).toMatchObject({ expectedCents: 5_000, informedCents: 5_000 });
    expect(await count("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'day.closed'")).toBe(1);
    expect(await count('SELECT COUNT(*) AS n FROM cash_days WHERE closed_at IS NOT NULL')).toBe(1);
  });

  it('closing: four failures in a row are shown as an error, and the day stays open', async () => {
    await pairedWithOpenDay();
    configureApi({ fetch: faulty(server, /\/close$/, ['before', 'before', 'before', 'before']) });
    await expect(closeDay(DAY_ID, CLOSING, { wait: noWait })).rejects.toMatchObject({
      status: 503,
    });
    expect(await count('SELECT COUNT(*) AS n FROM cash_days WHERE closed_at IS NOT NULL')).toBe(0);
  });

  it('pairing: the server paired but the answer was lost; the retry gets the same computer', async () => {
    const code = await server.pairingCode();
    configureApi({ fetch: faulty(server, /\/api\/pair$/, ['after']) });
    const onRetry = vi.fn();
    const identity = await pairTerminal(code, 'Caixa 1', { onRetry, wait: noWait });
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(identity.terminal).toMatchObject({ name: 'Caixa 1', shortCode: 'A' });
    expect(await getIdentity()).toEqual(identity);
    expect(await count('SELECT COUNT(*) AS n FROM terminals')).toBe(1);
    configureApi({ fetch: server.fetch });
    expect(await syncOnce(deps)).toBe('synced');
  });

  it('pairing: after four failures the person clicks again with the same code, and it works', async () => {
    const code = await server.pairingCode();
    configureApi({ fetch: faulty(server, /\/api\/pair$/, ['after', 'after', 'after', 'after']) });
    await expect(pairTerminal(code, 'Caixa 1', { wait: noWait })).rejects.toMatchObject({
      status: 503,
    });
    expect(await getIdentity()).toBeNull();
    // The server did pair the first time: the same code and token bring that pairing back.
    configureApi({ fetch: server.fetch });
    const identity = await pairTerminal(code, 'Caixa 1', { wait: noWait });
    expect(identity.terminal.shortCode).toBe('A');
    expect(await count('SELECT COUNT(*) AS n FROM terminals')).toBe(1);
    expect(await syncOnce(deps)).toBe('synced');
  });
});
