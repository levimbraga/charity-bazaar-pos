// One terminal (and then two) against the real server code, over the same
// fetch contract the browser uses.
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { addTier, emptyCart } from '@charity-bazaar-pos/domain/cart';
import { SessionClosedError } from '@charity-bazaar-pos/domain/errors';
import { addPayment } from '@charity-bazaar-pos/domain/payment';
import {
  PULL_MAX_ROWS,
  PUSH_FIRST_OPS,
  PUSH_MAX_OPS,
  SALE_HOLD_MS,
  type PullResponse,
} from '@charity-bazaar-pos/domain/sync';
import { DAY_ID, T0 } from '@charity-bazaar-pos/domain/test/factories';
import type { Cart } from '@charity-bazaar-pos/domain/types';
import { getDayView, joinDay, openDay } from '../db/repo/cashDaysRepo';
import { createMovement } from '../db/repo/movementsRepo';
import {
  MAX_ATTEMPTS,
  listProblems,
  pendingCount,
  retryProblem,
  unsentCount,
} from '../db/repo/outboxRepo';
import { pairTerminal } from '../db/repo/pairingRepo';
import { cancelSale, finalizeSale, undoSale } from '../db/repo/salesRepo';
import { SETTING_KEYS, getSetting, verifyPin } from '../db/repo/settingsRepo';
import { getIdentity, getRegisterSnapshot, listTerminals } from '../db/repo/terminalRepo';
import { listTiers } from '../db/repo/tiersRepo';
import { CaixaDb, db, setDatabase } from '../db/schema';
import { seedIfNeeded } from '../db/seed';
import { startTestServer, type TestServer } from '../test/server';
import { ApiError, NetworkError, configureApi, type FetchLike } from './api';
import { syncOnce } from './syncOnce';

const original = db;
let server: TestServer;
let databases: CaixaDb[] = [];
/** The clock of every terminal in these tests. */
let now = T0;
const deps = { now: () => now };
const tick = (ms: number) => {
  now = new Date(Date.parse(now) + ms).toISOString();
  server.clock.now = now;
};

/** A new computer: its own database, paired with the server. */
async function newTerminal(name: string): Promise<CaixaDb> {
  const database = new CaixaDb(`sync-test-${name}-${databases.length}`);
  await database.delete();
  await database.open();
  databases.push(database);
  setDatabase(database);
  await seedIfNeeded();
  await pairTerminal(await server.pairingCode(), name);
  await syncOnce(deps);
  return database;
}

async function cartOf(...codes: string[]): Promise<Cart> {
  const tiers = await listTiers();
  let cart = emptyCart();
  for (const code of codes) {
    cart = addTier(
      cart,
      tiers.find((tier) => tier.code === code)!,
      crypto.randomUUID(),
    );
  }
  return cart;
}

async function sell(method: 'cash' | 'pix', ...codes: string[]) {
  const cart = await cartOf(...codes);
  const total = cart.lines.reduce((sum, line) => sum + line.priceCents * line.qty, 0);
  const paid = addPayment(
    cart,
    method === 'cash'
      ? { method, amountCents: total, receivedCents: total }
      : { method, amountCents: total },
  );
  return finalizeSale(paid, now);
}

beforeEach(async () => {
  now = T0;
  databases = [];
  server = await startTestServer();
  configureApi({ fetch: server.fetch, baseUrl: '' });
});

afterEach(async () => {
  for (const database of databases) await database.delete();
  setDatabase(original);
});

describe('pairing and first sync', () => {
  it('an unpaired computer does not talk to the server', async () => {
    const database = new CaixaDb('sync-test-unpaired');
    await database.delete();
    await database.open();
    databases.push(database);
    setDatabase(database);
    const before = server.requests;
    expect(await syncOnce(deps)).toBe('unpaired');
    expect(server.requests).toBe(before);
    expect((await getRegisterSnapshot(now)).state.kind).toBe('unpaired');
  });

  it('pairs with a code and receives tiers, terminals and settings', async () => {
    await newTerminal('Caixa 1');
    const identity = await getIdentity();
    expect(identity?.terminal).toMatchObject({ name: 'Caixa 1', shortCode: 'A', active: true });
    expect(identity?.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect((await listTiers()).map((tier) => [tier.code, tier.priceCents])).toEqual([
      ['BZ001', 500],
      ['BZ002', 1000],
      ['BZ003', 1500],
      ['BZ004', 2000],
      ['BZ005', 3000],
    ]);
    expect((await listTiers()).every((tier) => !tier.isExample)).toBe(true);
    expect((await listTerminals()).map((terminal) => terminal.shortCode)).toEqual(['A']);
    expect(await getSetting(SETTING_KEYS.lastSyncAt, null)).toBe(T0);
    expect(await verifyPin('1234')).toBe(true);
    expect((await getRegisterSnapshot(now)).state.kind).toBe('needs-open');
  });

  it('a wrong code is refused and nothing is stored', async () => {
    const database = new CaixaDb('sync-test-wrong-code');
    await database.delete();
    await database.open();
    databases.push(database);
    setDatabase(database);
    await expect(pairTerminal('000000', 'Caixa 1')).rejects.toMatchObject({
      status: 400,
      code: 'invalid_code',
    });
    expect(await getIdentity()).toBeNull();
  });

  it('settings changed in the panel reach the terminal: PIN, a new tier, its own new name', async () => {
    await newTerminal('Caixa 1');
    const identity = (await getIdentity())!;
    expect(
      (await server.call('PUT', '/api/admin/settings', { admin: true, body: { pin: '4321' } }))
        .status,
    ).toBe(200);
    await server.call('POST', '/api/admin/tiers', {
      admin: true,
      body: { priceCents: 5000, colorKey: 'teal' },
    });
    await server.call('PATCH', `/api/admin/terminals/${identity.terminal.id}`, {
      admin: true,
      body: { name: 'Caixa da porta' },
    });
    await syncOnce(deps);
    expect(await verifyPin('4321')).toBe(true);
    expect(await verifyPin('1234')).toBe(false);
    expect((await listTiers()).map((tier) => tier.code)).toContain('BZ006');
    expect((await getIdentity())?.terminal.name).toBe('Caixa da porta');
  });
});

describe('one terminal', () => {
  it('opens the day, sells, cancels and moves the drawer offline; everything arrives later', async () => {
    await newTerminal('Caixa 1');
    configureApi({
      fetch: () => {
        throw new TypeError('Failed to fetch');
      },
    });
    await openDay({ operatorName: 'Maria', openingFloatCents: 5000 }, now);
    const first = await sell('cash', 'BZ002', 'BZ002', 'BZ001'); // R$ 25
    tick(60_000);
    const second = await sell('pix', 'BZ005'); // R$ 30
    tick(60_000);
    await cancelSale(first.id, 'Cliente desistiu', now);
    await createMovement(
      { type: 'withdrawal', amountCents: 2000, reason: 'Depósito no banco' },
      now,
    );
    expect([first.number, second.number]).toEqual([1, 2]);
    expect(await pendingCount()).toBe(5);
    await expect(syncOnce(deps)).rejects.toBeInstanceOf(NetworkError);
    expect(await pendingCount()).toBe(5);

    configureApi({ fetch: server.fetch });
    expect(await syncOnce(deps)).toBe('synced');
    expect(await pendingCount()).toBe(0);
    expect(await listProblems()).toEqual([]);

    const detail = await server.call<{ summary: Record<string, unknown> }>(
      'GET',
      `/api/admin/days/${DAY_ID}`,
      { admin: true },
    );
    expect(await server.salesOf(DAY_ID)).toHaveLength(2);
    expect(detail.body.summary).toMatchObject({
      salesCount: 1,
      grossCents: 3000,
      cancelledCount: 1,
      cancelledCents: 2500,
      withdrawalsCents: 2000,
      openingFloatCents: 5000,
    });
    // The local mirror says the same and knows it is confirmed.
    const view = (await getDayView(DAY_ID))!;
    expect(view.summary).toEqual(detail.body.summary);
    expect(view.data.sales.every((sale) => sale.syncedAt !== null)).toBe(true);
    expect(view.day.syncedAt).not.toBeNull();
  });

  it('a sale is held for a few seconds: undo erases it for real and its number is used again', async () => {
    await newTerminal('Caixa 1');
    await openDay({ operatorName: 'Maria', openingFloatCents: 0 }, now);
    await syncOnce(deps);
    const sale = await sell('pix', 'BZ002');
    await syncOnce(deps);
    expect(await pendingCount()).toBe(1); // still held
    tick(5_000);
    const cart = await undoSale(sale.id, now);
    expect(cart.lines.map((line) => line.priceCents)).toEqual([1000]);
    expect(await pendingCount()).toBe(0);
    expect(await db.sales.count()).toBe(0);
    expect(await db.saleItems.count()).toBe(0);
    expect(await db.payments.count()).toBe(0);

    await db.draftCart.clear();
    const again = await sell('pix', 'BZ003');
    expect(again.number).toBe(1);
    tick(SALE_HOLD_MS);
    await syncOnce(deps);
    const stored = await server.salesOf(DAY_ID);
    expect(stored.map((bundle) => bundle.sale.id)).toEqual([again.id]);
  });

  it('undo after the sale was sent becomes a cancellation', async () => {
    await newTerminal('Caixa 1');
    await openDay({ operatorName: 'Maria', openingFloatCents: 0 }, now);
    const sale = await sell('pix', 'BZ002');
    tick(SALE_HOLD_MS);
    await syncOnce(deps); // exactly at the end of the hold: sent
    await undoSale(sale.id, now);
    expect(await db.sales.get(sale.id)).toMatchObject({
      status: 'cancelled',
      cancelReason: 'Desfeita pelo operador',
    });
    await syncOnce(deps);
    const detail = await server.call<{ summary: { cancelledCount: number; salesCount: number } }>(
      'GET',
      `/api/admin/days/${DAY_ID}`,
      { admin: true },
    );
    expect(detail.body.summary).toMatchObject({ cancelledCount: 1, salesCount: 0 });
  });

  it('a cancellation never overtakes its sale, even while the sale is being held', async () => {
    await newTerminal('Caixa 1');
    await openDay({ operatorName: 'Maria', openingFloatCents: 0 }, now);
    const sale = await sell('pix', 'BZ002');
    await cancelSale(sale.id, 'Valor errado', now);
    await syncOnce(deps);
    expect(await pendingCount()).toBe(2); // the day went, sale and cancellation wait together
    tick(SALE_HOLD_MS);
    await syncOnce(deps);
    expect(await pendingCount()).toBe(0);
    expect(await listProblems()).toEqual([]);
  });

  it('a lost answer is harmless: the same operations are sent again and counted once', async () => {
    await newTerminal('Caixa 1');
    await openDay({ operatorName: 'Maria', openingFloatCents: 0 }, now);
    await sell('cash', 'BZ002');
    await createMovement({ type: 'deposit', amountCents: 1000, reason: 'Troco do cofre' }, now);
    tick(SALE_HOLD_MS);
    let lose = true;
    const lossy: FetchLike = async (input, init) => {
      const response = await server.fetch(input, init);
      if (lose && input.includes('/push')) {
        lose = false;
        throw new TypeError('connection reset');
      }
      return response;
    };
    configureApi({ fetch: lossy });
    await expect(syncOnce(deps)).rejects.toBeInstanceOf(NetworkError);
    expect(await pendingCount()).toBe(3);
    await syncOnce(deps);
    expect(await pendingCount()).toBe(0);
    expect(await listProblems()).toEqual([]);
    const view = (await getDayView(DAY_ID))!;
    expect(view.summary).toMatchObject({ salesCount: 1, grossCents: 1000, depositsCents: 1000 });
    expect(view.data.sales).toHaveLength(1);
    expect(view.data.movements).toHaveLength(1);
  });

  it('a new computer receives a busy day in small pages and continues where it stopped', async () => {
    await newTerminal('Caixa 1');
    await openDay({ operatorName: 'Maria', openingFloatCents: 0 }, now);
    const total = PULL_MAX_ROWS * 2 + 10;
    for (let index = 0; index < total; index += 1) await sell('pix', 'BZ001');
    tick(SALE_HOLD_MS);
    await syncOnce(deps);

    const pages: number[] = [];
    let failAt = 2;
    configureApi({
      fetch: async (input, init) => {
        if (!String(input).includes('/api/sync/pull')) return server.fetch(input, init);
        if (pages.length === failAt) {
          failAt = -1;
          throw new TypeError('connection lost');
        }
        const response = await server.fetch(input, init);
        pages.push(((await response.clone().json()) as PullResponse).sales.length);
        return response;
      },
    });
    await expect(newTerminal('Caixa 2')).rejects.toBeInstanceOf(NetworkError);
    expect((await getDayView(DAY_ID))!.summary.salesCount).toBe(pages[0]! + pages[1]!);
    await syncOnce(deps);

    expect((await getDayView(DAY_ID))!.summary.salesCount).toBe(total);
    expect(Math.max(...pages)).toBeLessThanOrEqual(PULL_MAX_ROWS);
    // every sale came exactly once: nothing was asked again after the failure
    expect(pages.reduce((sum, size) => sum + size, 0)).toBe(total);
  });

  it('sends a long queue in batches', async () => {
    await newTerminal('Caixa 1');
    await openDay({ operatorName: 'Maria', openingFloatCents: 0 }, now);
    for (let index = 0; index < PUSH_MAX_OPS + 10; index += 1) await sell('pix', 'BZ001');
    tick(SALE_HOLD_MS);
    const before = server.requests;
    await syncOnce(deps);
    expect(await pendingCount()).toBe(0);
    const pulls = Math.ceil((PUSH_MAX_OPS + 10) / PULL_MAX_ROWS);
    // A small one first (the server may be cold), then the full ones.
    const pushes = 1 + Math.ceil((PUSH_MAX_OPS + 10 - PUSH_FIRST_OPS) / PUSH_MAX_OPS);
    expect(server.requests - before).toBe(pushes + pulls);
    expect((await getDayView(DAY_ID))!.summary.salesCount).toBe(PUSH_MAX_OPS + 10);
  });

  it('when the server chokes on one operation it is found, retried and set aside; the others go', async () => {
    await newTerminal('Caixa 1');
    await openDay({ operatorName: 'Maria', openingFloatCents: 0 }, now);
    const sales = [];
    for (let index = 0; index < 5; index += 1) sales.push(await sell('pix', 'BZ001'));
    const poison = sales[2]!.id;
    tick(SALE_HOLD_MS);
    const picky: FetchLike = async (input, init) => {
      if (input.includes('/push') && String(init?.body).includes(poison)) {
        return new Response(JSON.stringify({ error: 'internal' }), { status: 500 });
      }
      return server.fetch(input, init);
    };
    configureApi({ fetch: picky });
    for (let round = 1; round < MAX_ATTEMPTS; round += 1) {
      await expect(syncOnce(deps)).rejects.toBeInstanceOf(ApiError);
      // The day and the two sales before it got through; the queue waits behind the bad one.
      expect(await pendingCount()).toBe(3);
      expect(await listProblems()).toEqual([]);
    }
    await syncOnce(deps);
    expect(await pendingCount()).toBe(0);
    const problems = await listProblems();
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatchObject({ ref: poison, status: 'failed', reason: 'server_error' });
    // Nothing was thrown away: the sale is still here and can be sent again.
    expect(await db.sales.get(poison)).toMatchObject({ status: 'completed', syncedAt: null });
    configureApi({ fetch: server.fetch });
    await retryProblem(problems[0]!.opId, now);
    await syncOnce(deps);
    expect(await listProblems()).toEqual([]);
    expect((await db.sales.get(poison))?.syncedAt).not.toBeNull();
    expect((await getDayView(DAY_ID))!.summary.salesCount).toBe(5);
  });

  it.each([
    ['the server fails with everything', 500, { error: 'internal' }],
    ['Cloudflare answers instead of the server', 503, null],
    ['a proxy on the way refuses', 400, null],
  ])('%s: nothing leaves the queue, however long it lasts', async (_name, status, body) => {
    await newTerminal('Caixa 1');
    await openDay({ operatorName: 'Maria', openingFloatCents: 0 }, now);
    for (let index = 0; index < 4; index += 1) await sell('pix', 'BZ001');
    tick(SALE_HOLD_MS);
    configureApi({ fetch: async () => new Response(JSON.stringify(body), { status }) });
    for (let round = 0; round < MAX_ATTEMPTS * 3; round += 1) {
      await expect(syncOnce(deps)).rejects.toBeInstanceOf(ApiError);
    }
    expect(await pendingCount()).toBe(5);
    expect(await listProblems()).toEqual([]);
    configureApi({ fetch: server.fetch });
    await syncOnce(deps);
    expect(await pendingCount()).toBe(0);
    expect((await getDayView(DAY_ID))!.summary.salesCount).toBe(4);
  });

  it('a sale set aside still counts as missing until its day is closed', async () => {
    await newTerminal('Caixa 1');
    await openDay({ operatorName: 'Maria', openingFloatCents: 0 }, now);
    const sale = await sell('pix', 'BZ001');
    tick(SALE_HOLD_MS);
    configureApi({
      fetch: async (input, init) => {
        if (!String(init?.body).includes(sale.id)) return server.fetch(input, init);
        return new Response(JSON.stringify({ error: 'internal' }), { status: 500 });
      },
    });
    for (let round = 1; round < MAX_ATTEMPTS; round += 1) await syncOnce(deps).catch(() => null);
    await syncOnce(deps);
    expect(await pendingCount()).toBe(0);
    expect(await unsentCount()).toBe(1);
    const { token } = (await getIdentity())!;
    const status = await server.call<{ terminals: { pendingCount: number }[] }>(
      'GET',
      `/api/days/${DAY_ID}/status`,
      { token },
    );
    expect(status.body.terminals[0]?.pendingCount).toBe(1);
    await db.cashDays.update(DAY_ID, { closedAt: now });
    expect(await unsentCount()).toBe(0);
  });

  it('correcting the clock backwards does not stop the queue', async () => {
    await newTerminal('Caixa 1');
    await openDay({ operatorName: 'Maria', openingFloatCents: 0 }, now);
    tick(5 * 3_600_000);
    await sell('pix', 'BZ001');
    tick(-5 * 3_600_000);
    await syncOnce(deps);
    expect(await pendingCount()).toBe(0);
  });

  it('a database that went back in time receives the day again, and then the sales', async () => {
    await newTerminal('Caixa 1');
    const before = await getSetting(SETTING_KEYS.syncCursor, 0);
    await openDay({ operatorName: 'Maria', openingFloatCents: 5000 }, now);
    await syncOnce(deps);
    // Time Travel to before the opening.
    await server.d1.batch([
      server.d1.prepare('DELETE FROM cash_day_openings'),
      server.d1.prepare('DELETE FROM cash_days'),
      server.d1.prepare("UPDATE meta SET value = ?1 WHERE key = 'seq'").bind(before),
    ]);
    await sell('pix', 'BZ001');
    await sell('pix', 'BZ002');
    tick(SALE_HOLD_MS);
    await syncOnce(deps);
    expect(await pendingCount()).toBe(0);
    expect(await listProblems()).toEqual([]);
    const day = await server.d1
      .prepare('SELECT opening_float_cents, opened_by FROM cash_days')
      .first();
    expect(day).toEqual({ opening_float_cents: 5000, opened_by: 'Maria' });
    const sales = await server.d1.prepare('SELECT COUNT(*) AS n FROM sales').first<{ n: number }>();
    expect(sales?.n).toBe(2);
  });

  it('a day in the future is set aside with its sales, without going round in circles', async () => {
    await newTerminal('Caixa 1');
    const wrong = new Date(Date.parse(now) + 9 * 86_400_000).toISOString();
    const right = now;
    now = wrong;
    await openDay({ operatorName: 'Maria', openingFloatCents: 0 }, now);
    await sell('pix', 'BZ001');
    now = right;
    await syncOnce(deps);
    expect(await pendingCount()).toBe(0);
    expect((await listProblems()).map((problem) => problem.reason).sort()).toEqual([
      'future_day',
      'unknown_day',
    ]);
    expect(await unsentCount()).toBe(2);
  });

  it('a page that is not the server (Wi-Fi login) counts as no internet', async () => {
    await newTerminal('Caixa 1');
    await openDay({ operatorName: 'Maria', openingFloatCents: 0 }, now);
    configureApi({
      fetch: async () =>
        new Response('<html>Faça login no Wi-Fi</html>', {
          status: 200,
          headers: { 'Content-Type': 'text/html' },
        }),
    });
    await expect(syncOnce(deps)).rejects.toBeInstanceOf(NetworkError);
    expect(await pendingCount()).toBe(1);
  });

  it('a terminal removed in the panel is told so and keeps what it had to send', async () => {
    await newTerminal('Caixa 1');
    await openDay({ operatorName: 'Maria', openingFloatCents: 0 }, now);
    await syncOnce(deps);
    const identity = (await getIdentity())!;
    await server.call('PATCH', `/api/admin/terminals/${identity.terminal.id}`, {
      admin: true,
      body: { active: false },
    });
    const sale = await sell('pix', 'BZ002');
    tick(SALE_HOLD_MS);
    await expect(syncOnce(deps)).rejects.toMatchObject({ status: 401, code: 'terminal_revoked' });
    expect(await getSetting(SETTING_KEYS.syncBlocked, null)).toBe('terminal_revoked');
    expect(await pendingCount()).toBe(1);
    expect(await db.sales.get(sale.id)).toBeDefined();
    // Linked again with a new code: the sale goes out under the new identity.
    await pairTerminal(await server.pairingCode(), 'Caixa 1');
    await syncOnce(deps);
    expect(await getSetting(SETTING_KEYS.syncBlocked, null)).toBeNull();
    expect(await pendingCount()).toBe(0);
  });
});

describe('two terminals', () => {
  it('the second one joins the day, sees the sales of the first and can cancel one', async () => {
    const a = await newTerminal('Caixa 1');
    await openDay({ operatorName: 'Maria', openingFloatCents: 5000 }, now);
    const saleA = await sell('cash', 'BZ002'); // A-1
    tick(SALE_HOLD_MS);
    await syncOnce(deps);

    const b = await newTerminal('Caixa 2');
    const state = (await getRegisterSnapshot(now)).state;
    expect(state.kind).toBe('needs-join');
    await joinDay(DAY_ID, 'João');
    const saleB = await sell('pix', 'BZ005'); // B-1
    expect(saleB).toMatchObject({ number: 1, terminalCode: 'B', operatorName: 'João' });
    await cancelSale(saleA.id, 'Venda duplicada', now);
    tick(SALE_HOLD_MS);
    await syncOnce(deps);

    setDatabase(a);
    await syncOnce(deps);
    expect(await db.sales.get(saleA.id)).toMatchObject({
      status: 'cancelled',
      cancelReason: 'Venda duplicada',
      cancelledByOperator: 'João',
    });
    const viewA = (await getDayView(DAY_ID))!;
    setDatabase(b);
    const viewB = (await getDayView(DAY_ID))!;
    expect(viewA.summary).toEqual(viewB.summary);
    expect(viewA.summary).toMatchObject({ salesCount: 1, grossCents: 3000, cancelledCount: 1 });
    expect(viewA.summary.byTerminal.map((totals) => totals.terminalCode)).toEqual(['A', 'B']);
  });

  it('both open the same day offline: the first to arrive wins and the other float is recorded', async () => {
    const a = await newTerminal('Caixa 1');
    const b = await newTerminal('Caixa 2');
    setDatabase(a);
    await openDay({ operatorName: 'Maria', openingFloatCents: 5000 }, now);
    setDatabase(b);
    tick(60_000);
    await openDay({ operatorName: 'João', openingFloatCents: 3000 }, now);
    await sell('pix', 'BZ001');
    tick(SALE_HOLD_MS);

    setDatabase(a);
    await syncOnce(deps);
    setDatabase(b);
    await syncOnce(deps);
    expect(await listProblems()).toEqual([]);
    const day = (await db.cashDays.get(DAY_ID))!;
    expect(day).toMatchObject({ openingFloatCents: 5000, openedBy: 'Maria' });
    expect(day.openingConflicts).toEqual([
      expect.objectContaining({ terminalCode: 'B', openedBy: 'João', openingFloatCents: 3000 }),
    ]);
    // B keeps selling on that same day.
    expect((await getRegisterSnapshot(now)).state).toMatchObject({
      kind: 'selling',
      operator: { name: 'João' },
    });
  });

  it('a local cancellation is not undone by an older answer from the server', async () => {
    await newTerminal('Caixa 1');
    await openDay({ operatorName: 'Maria', openingFloatCents: 0 }, now);
    const sale = await sell('pix', 'BZ002');
    tick(SALE_HOLD_MS);
    await syncOnce(deps);
    // The answer to a pull is on its way while the operator cancels the sale.
    const identity = (await getIdentity())!;
    const stale = await server.call<PullResponse>('GET', '/api/sync/pull?since=0', {
      token: identity.token,
    });
    await cancelSale(sale.id, 'Cliente desistiu', now);
    const { applyPull } = await import('./syncOnce');
    await applyPull(stale.body, now);
    expect((await db.sales.get(sale.id))?.status).toBe('cancelled');
    await syncOnce(deps);
    expect(await db.sales.get(sale.id)).toMatchObject({ status: 'cancelled', syncedAt: now });
  });

  it('after the day is closed: no cancelling; a late sale goes to the same day, highlighted', async () => {
    const a = await newTerminal('Caixa 1');
    await openDay({ operatorName: 'Maria', openingFloatCents: 0 }, now);
    const early = await sell('cash', 'BZ002');
    tick(SALE_HOLD_MS);
    await syncOnce(deps);

    const b = await newTerminal('Caixa 2');
    await joinDay(DAY_ID, 'João');
    // B loses the internet, sells, and meanwhile A closes the day (forced: B did not answer).
    const offlineSale = await sell('pix', 'BZ005');
    setDatabase(a);
    const identity = (await getIdentity())!;
    tick(10 * 60_000);
    const closed = await server.call('POST', `/api/days/${DAY_ID}/close`, {
      token: identity.token,
      body: {
        countedCashCents: 1000,
        cardMachineTotals: [],
        pixCheckedCents: null,
        closingNotes: '',
        closedBy: 'Maria',
        recounts: 0,
        force: true,
      },
    });
    expect(closed.status).toBe(200);
    await syncOnce(deps);
    expect((await getRegisterSnapshot(now)).state.kind).toBe('closed-today');
    await expect(cancelSale(early.id, 'Valor errado', now)).rejects.toThrow();

    setDatabase(b);
    await syncOnce(deps);
    expect(await listProblems()).toEqual([]);
    expect(await db.sales.get(offlineSale.id)).toMatchObject({ lateAfterClose: true });
    expect((await getRegisterSnapshot(now)).state.kind).toBe('closed-today');
    await expect(sell('pix', 'BZ001')).rejects.toThrow();
    await expect(cancelSale(early.id, 'Valor errado', now)).rejects.toBeInstanceOf(
      SessionClosedError,
    );
    // "Continuar vendendo hoje": the sale enters today's day as late.
    await joinDay(DAY_ID, 'João', { late: true });
    const late = await sell('pix', 'BZ001');
    const mistake = await sell('pix', 'BZ001');
    tick(SALE_HOLD_MS);
    await syncOnce(deps);
    // What was counted at the closing stays as it was; a sale made after it can be cancelled.
    await expect(cancelSale(early.id, 'Valor errado', now)).rejects.toBeInstanceOf(
      SessionClosedError,
    );
    await cancelSale(mistake.id, 'Valor errado', now);
    await syncOnce(deps);
    expect(await db.sales.get(late.id)).toMatchObject({ lateAfterClose: true, cashDayId: DAY_ID });
    const view = (await getDayView(DAY_ID))!;
    expect(view.summary.late).toMatchObject({ salesCount: 2, grossCents: 3500 });
    expect(view.summary.grossCents).toBe(4500);

    setDatabase(a);
    await syncOnce(deps);
    expect((await getDayView(DAY_ID))!.summary).toEqual(view.summary);
  });

  it('a computer off for ten days learns that the day was closed meanwhile', async () => {
    await newTerminal('Caixa 1');
    await openDay({ operatorName: 'Maria', openingFloatCents: 0 }, now);
    await syncOnce(deps);
    const a = db;
    await newTerminal('Caixa 2');
    const b = db;
    setDatabase(a);
    const { token } = (await getIdentity())!;
    await server.call('POST', `/api/days/${DAY_ID}/close`, {
      token,
      body: {
        countedCashCents: 0,
        cardMachineTotals: [],
        pixCheckedCents: null,
        closingNotes: '',
        closedBy: 'Maria',
        recounts: 0,
        force: true,
      },
    });
    tick(10 * 86_400_000);
    setDatabase(b);
    expect((await db.cashDays.get(DAY_ID))?.closedAt).toBeNull();
    await syncOnce(deps);
    expect(await db.cashDays.get(DAY_ID)).toMatchObject({ closedBy: 'Maria' });
    expect((await getRegisterSnapshot(now)).state).toMatchObject({
      kind: 'needs-open',
      forgotten: [],
    });
  });
});
