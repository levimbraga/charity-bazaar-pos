// Property test of the synchronisation (spec 5.6): three terminals, one cash
// day, hundreds of random operations and a hostile network - requests that
// never arrive, answers that are lost after the server did the work,
// duplicated deliveries, error pages, terminals that go offline. Whatever
// happens, once the network heals and everyone syncs:
//   * every sale made exists on the server exactly once, with the same total;
//   * nothing that was cancelled comes back, nothing is cancelled by itself;
//   * the three terminals and the server show the same day, to the cent;
//   * nothing is left in any outbox and nothing was refused.
// The seed is fixed, so a failure can be replayed.
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { addCustom, addTier, cartTotal, emptyCart } from '@charity-bazaar-pos/domain/cart';
import { checkSalesIntegrity, type DaySummary } from '@charity-bazaar-pos/domain/closing';
import { SessionClosedError } from '@charity-bazaar-pos/domain/errors';
import { addPayment } from '@charity-bazaar-pos/domain/payment';
import { SALE_HOLD_MS } from '@charity-bazaar-pos/domain/sync';
import { DAY_ID, T0 } from '@charity-bazaar-pos/domain/test/factories';
import type { Cart, CashMovement, PaymentMethod, Sale } from '@charity-bazaar-pos/domain/types';
import { getDayView, joinDay, openDay } from '../db/repo/cashDaysRepo';
import { createMovement } from '../db/repo/movementsRepo';
import { listProblems, pendingCount } from '../db/repo/outboxRepo';
import { pairTerminal } from '../db/repo/pairingRepo';
import { cancelSale, finalizeSale, undoSale } from '../db/repo/salesRepo';
import { changeOperator, getIdentity, getRegisterSnapshot } from '../db/repo/terminalRepo';
import { listTiers } from '../db/repo/tiersRepo';
import { CaixaDb, db, setDatabase } from '../db/schema';
import { startTestServer, type TestServer } from '../test/server';
import { configureApi, type FetchLike } from './api';
import { syncOnce } from './syncOnce';

const OPERATIONS = 300;
const TERMINALS = 3;
const METHODS: PaymentMethod[] = ['cash', 'debit', 'credit', 'pix'];
const NAMES = ['Maria', 'João', 'Ana', 'Coordenação', 'Carlos'];

/** Small deterministic generator (mulberry32). */
function randomFrom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Expected {
  totalCents: number;
  status: 'completed' | 'cancelled';
  createdAt: string;
}

interface Scenario {
  server: TestServer;
  databases: CaixaDb[];
  /** What must be true at the end, built as the operations happen. */
  sales: Map<string, Expected>;
  movements: Map<string, Pick<CashMovement, 'type' | 'amountCents'>>;
  closedAt: string | null;
  counters: Record<string, number>;
}

const original = db;
let cleanup: CaixaDb[] = [];
afterEach(async () => {
  for (const database of cleanup) await database.delete();
  cleanup = [];
  setDatabase(original);
});

async function run(seed: number): Promise<Scenario> {
  const random = randomFrom(seed);
  const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)]!;
  const chance = (probability: number) => random() < probability;

  const server = await startTestServer();
  let now = T0;
  const deps = { now: () => now };
  const advance = (ms: number) => {
    now = new Date(Date.parse(now) + ms).toISOString();
    server.clock.now = now;
  };

  const offline = Array.from({ length: TERMINALS }, () => false);
  let healed = false;
  const counters: Record<string, number> = {};
  const count = (what: string) => {
    counters[what] = (counters[what] ?? 0) + 1;
  };

  /** The network as terminal `index` sees it. */
  const network =
    (index: number): FetchLike =>
    async (input, init) => {
      if (healed) return server.fetch(input, init);
      if (offline[index]) throw new TypeError('offline');
      const roll = random();
      if (roll < 0.1) {
        count('net: request lost');
        throw new TypeError('request lost');
      }
      const response = await server.fetch(input, init);
      if (roll < 0.2) {
        count('net: answer lost');
        throw new TypeError('answer lost');
      }
      if (roll < 0.26) {
        count('net: delivered twice');
        return server.fetch(input, init);
      }
      if (roll < 0.29) {
        count('net: wifi login page');
        return new Response('<html>login</html>', { status: 200 });
      }
      if (roll < 0.32) {
        count('net: error after the work was done');
        return new Response(JSON.stringify({ error: 'internal' }), { status: 502 });
      }
      return response;
    };
  const networks = Array.from({ length: TERMINALS }, (_, index) => network(index));

  const databases: CaixaDb[] = [];
  const switchTo = (index: number) => {
    setDatabase(databases[index]!);
    configureApi({ fetch: networks[index]!, baseUrl: '' });
  };

  // Three computers, paired while the network still behaves.
  healed = true;
  for (let index = 0; index < TERMINALS; index += 1) {
    const database = new CaixaDb(`property-${seed}-${index}`);
    await database.delete();
    await database.open();
    databases.push(database);
    cleanup.push(database);
    switchTo(index);
    await pairTerminal(await server.pairingCode(), `Caixa ${index + 1}`);
    await syncOnce(deps);
  }
  healed = false;
  const tiers = await listTiers();

  const scenario: Scenario = {
    server,
    databases,
    sales: new Map(),
    movements: new Map(),
    closedAt: null,
    counters,
  };
  const lastSale: (Sale | null)[] = Array.from({ length: TERMINALS }, () => null);

  const trySync = async () => {
    try {
      await syncOnce(deps);
      count('sync ok');
    } catch {
      count('sync failed');
    }
  };

  /** Gets the terminal to a state where it can sell, as a person at the screen would. */
  async function ready(index: number): Promise<boolean> {
    const { state } = await getRegisterSnapshot(now);
    if (state.kind === 'selling') return true;
    if (state.kind === 'needs-open') {
      // An online terminal looks for the day on the server before opening it.
      await trySync();
      const again = (await getRegisterSnapshot(now)).state;
      if (again.kind === 'needs-open') {
        await openDay({ operatorName: pick(NAMES), openingFloatCents: 5000 + index * 1000 }, now);
        count('open day');
        return true;
      }
      return ready(index);
    }
    if (state.kind === 'needs-join') {
      await joinDay(state.day.id, pick(NAMES));
      count('join day');
      return true;
    }
    if (state.kind === 'closed-today' && chance(0.5)) {
      await joinDay(state.day.id, pick(NAMES), { late: true });
      count('keep selling after closing');
      return true;
    }
    return false;
  }

  function randomCart(): Cart {
    let cart = emptyCart();
    const pieces = 1 + Math.floor(random() * 4);
    for (let piece = 0; piece < pieces; piece += 1) {
      cart = chance(0.15)
        ? addCustom(cart, 100 + Math.floor(random() * 5000), crypto.randomUUID())
        : addTier(cart, pick(tiers), crypto.randomUUID());
    }
    const total = cartTotal(cart);
    if (total > 1000 && chance(0.25)) {
      // Split: part on a card or Pix, the rest in cash with change.
      const first = 500 + Math.floor(random() * (total - 900));
      cart = addPayment(cart, { method: pick(['debit', 'credit', 'pix']), amountCents: first });
      const rest = total - first;
      return addPayment(cart, { method: 'cash', amountCents: rest, receivedCents: rest + 500 });
    }
    const method = pick(METHODS);
    return addPayment(
      cart,
      method === 'cash'
        ? { method, amountCents: total, receivedCents: total + (chance(0.5) ? 2000 : 0) }
        : { method, amountCents: total },
    );
  }

  for (let step = 0; step < OPERATIONS; step += 1) {
    const index = Math.floor(random() * TERMINALS);
    switchTo(index);
    advance(1000 + Math.floor(random() * 20_000));
    const roll = random();

    if (step === Math.floor(OPERATIONS * 0.7) && scenario.closedAt === null) {
      // Somebody closes the day while the others may still be selling or offline.
      healed = true;
      await syncOnce(deps);
      const identity = (await getIdentity())!;
      const closed = await server.call('POST', `/api/days/${DAY_ID}/close`, {
        token: identity.token,
        body: {
          countedCashCents: 12_345,
          cardMachineTotals: [{ label: 'Maquininha 1', totalCents: 10_000 }],
          pixCheckedCents: null,
          closingNotes: '',
          closedBy: 'Coordenação',
          recounts: 0,
          force: true,
        },
      });
      healed = false;
      if (closed.status === 200) {
        scenario.closedAt = now;
        count('close day');
      }
      continue;
    }

    if (roll < 0.08) {
      offline[index] = !offline[index];
      count(offline[index] ? 'go offline' : 'come back online');
    } else if (roll < 0.3) {
      await trySync();
    } else if (roll < 0.34) {
      if ((await getRegisterSnapshot(now)).state.kind === 'selling') {
        await changeOperator(pick(NAMES));
        count('change operator');
      }
    } else if (!(await ready(index))) {
      count('terminal stays closed');
    } else if (roll < 0.74) {
      const sale = await finalizeSale(randomCart(), now);
      scenario.sales.set(sale.id, {
        totalCents: sale.totalCents,
        status: 'completed',
        createdAt: sale.createdAt,
      });
      lastSale[index] = sale;
      count('sale');
      if (chance(0.12)) {
        // "Desfazer": right away, or at the last moment, when the sale may already have been sent.
        advance(chance(0.5) ? 2000 : SALE_HOLD_MS);
        if (chance(0.5)) await trySync();
        try {
          await undoSale(sale.id, now);
          await db.draftCart.clear();
          if (await db.sales.get(sale.id)) {
            scenario.sales.get(sale.id)!.status = 'cancelled';
            count('undo -> cancelled');
          } else {
            scenario.sales.delete(sale.id);
            count('undo -> erased');
          }
        } catch (error) {
          // The day was closed in the meantime and the sale had already left: it stays as it is.
          if (!(error instanceof SessionClosedError)) throw error;
          count('undo refused: day closed');
        }
        lastSale[index] = null;
      } else if (chance(0.1)) {
        // Cancelled on the "Vendas" screen seconds after being made, while still held in the outbox.
        advance(3000);
        await cancelSale(sale.id, 'Valor errado', now);
        scenario.sales.get(sale.id)!.status = 'cancelled';
        count('cancel while held');
        if (chance(0.7)) await trySync();
      }
    } else if (roll < 0.86) {
      // Cancels any sale it knows about, including another terminal's.
      // After the closing only what was sold after it can still be cancelled.
      const dayOpen = (await db.cashDays.get(DAY_ID))?.closedAt === null;
      const known = await db.sales
        .where('cashDayId')
        .equals(DAY_ID)
        .filter((sale) => sale.status === 'completed' && (dayOpen || sale.lateAfterClose))
        .toArray();
      if (known.length > 0) {
        // Sometimes the sale just made here, which may still be held in the outbox.
        const mine = lastSale[index];
        const target =
          mine && chance(0.3)
            ? (known.find((sale) => sale.id === mine.id) ?? pick(known))
            : pick(known);
        await cancelSale(target.id, pick(['Cliente desistiu', 'Valor errado']), now);
        scenario.sales.get(target.id)!.status = 'cancelled';
        count(
          target.terminalId === (await getIdentity())!.terminal.id ? 'cancel own' : 'cancel other',
        );
      }
    } else {
      const movement = await createMovement(
        {
          type: chance(0.7) ? 'withdrawal' : 'deposit',
          amountCents: 1000 + Math.floor(random() * 20_000),
          reason: 'Movimento do teste',
        },
        now,
      );
      scenario.movements.set(movement.id, movement);
      count('movement');
    }
  }

  // The network heals; every terminal sends what it has and then hears about the others.
  healed = true;
  advance(SALE_HOLD_MS + 1000);
  for (let round = 0; round < 2; round += 1) {
    for (let index = 0; index < TERMINALS; index += 1) {
      switchTo(index);
      await syncOnce(deps);
    }
  }
  return scenario;
}

async function check(scenario: Scenario): Promise<void> {
  const { server, databases } = scenario;
  const detail = await server.call<{
    summary: DaySummary;
    movements: CashMovement[];
    day: { closedAt: string | null };
  }>('GET', `/api/admin/days/${DAY_ID}`, { admin: true });
  expect(detail.status).toBe(200);
  const allSales = await server.salesOf(DAY_ID);
  const serverSales = new Map(allSales.map((bundle) => [bundle.sale.id, bundle.sale]));

  // 1. Every sale made is on the server exactly once, as it was made; nothing else is there.
  expect([...serverSales.keys()].sort()).toEqual([...scenario.sales.keys()].sort());
  for (const [id, expected] of scenario.sales) {
    const stored = serverSales.get(id)!;
    expect(stored.totalCents, id).toBe(expected.totalCents);
    expect(stored.status, id).toBe(expected.status);
    // What was made after the closing arrived late and says so.
    if (scenario.closedAt !== null && expected.createdAt > scenario.closedAt) {
      expect(stored.lateAfterClose, id).toBe(true);
    }
  }
  expect(detail.body.movements.map((movement) => movement.id).sort()).toEqual(
    [...scenario.movements.keys()].sort(),
  );

  // 2. The money: the server's totals are the totals of what was really sold.
  const completed = [...scenario.sales.values()].filter((sale) => sale.status === 'completed');
  const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
  const { summary } = detail.body;
  expect(summary.salesCount).toBe(completed.length);
  expect(summary.grossCents).toBe(sum(completed.map((sale) => sale.totalCents)));
  expect(summary.cancelledCount).toBe(scenario.sales.size - completed.length);
  expect(sum(Object.values(summary.byMethod))).toBe(summary.grossCents);
  const movements = [...scenario.movements.values()];
  const of = (type: string) =>
    sum(movements.filter((movement) => movement.type === type).map((m) => m.amountCents));
  expect(summary.withdrawalsCents).toBe(of('withdrawal'));
  expect(summary.depositsCents).toBe(of('deposit'));
  expect(summary.cash.expectedCents).toBe(
    summary.openingFloatCents + summary.byMethod.cash + of('deposit') - of('withdrawal'),
  );
  expect(summary.late.salesCount).toBe(
    [...serverSales.values()].filter((s) => s.lateAfterClose && s.status === 'completed').length,
  );

  // 3. Numbers: per terminal, 1..n without holes or repeats.
  const numbers = new Map<string, number[]>();
  for (const sale of serverSales.values()) {
    numbers.set(sale.terminalCode, [...(numbers.get(sale.terminalCode) ?? []), sale.number]);
  }
  for (const [code, list] of numbers) {
    expect(
      list.sort((a, b) => a - b),
      code,
    ).toEqual(list.map((_, position) => position + 1));
  }

  // 4. Every terminal: empty outbox, nothing refused, and the same day as the server.
  for (const database of databases) {
    setDatabase(database);
    expect(await pendingCount()).toBe(0);
    expect(await listProblems()).toEqual([]);
    const view = (await getDayView(DAY_ID))!;
    expect(view.summary).toEqual(summary);
    expect(view.day.closedAt).toBe(detail.body.day.closedAt);
    const strip = (sale: Sale) => [sale.id, sale.status, sale.totalCents, sale.lateAfterClose];
    const byId = (a: Sale, b: Sale) => a.id.localeCompare(b.id);
    expect(view.data.sales.sort(byId).map(strip)).toEqual(
      [...serverSales.values()].sort(byId).map(strip),
    );
    expect(view.data.sales.every((sale) => sale.syncedAt !== null)).toBe(true);
    expect(checkSalesIntegrity(view.data.sales, view.data.items, view.data.payments)).toEqual([]);
    expect(view.data.movements.map((movement) => movement.id).sort()).toEqual(
      [...scenario.movements.keys()].sort(),
    );
  }
}

describe('three terminals, 300 random operations, hostile network', () => {
  const together: Record<string, number> = {};

  it.each([20261207, 1, 2, 3, 4, 5, 6, 7, 8])(
    'converges with nothing lost and nothing counted twice (seed %i)',
    async (seed) => {
      const scenario = await run(seed);
      await check(scenario);
      expect(scenario.closedAt).not.toBeNull();
      expect(scenario.sales.size).toBeGreaterThan(40);
      for (const [what, times] of Object.entries(scenario.counters)) {
        together[what] = (together[what] ?? 0) + times;
      }
    },
  );

  // Which accidents one seed meets depends on how many requests it makes, so this looks at all of them.
  it('the runs above really exercised what they claim to', () => {
    for (const what of [
      'net: request lost',
      'net: answer lost',
      'net: delivered twice',
      'net: error after the work was done',
      'go offline',
      'cancel own',
      'cancel other',
      'cancel while held',
      'undo -> erased',
      'undo -> cancelled',
      'movement',
      'keep selling after closing',
    ]) {
      expect(together[what] ?? 0, what).toBeGreaterThan(5);
    }
  });
});
