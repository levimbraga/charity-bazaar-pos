// Drives the API in tests. Environment-agnostic: the same helpers run inside
// the Workers runtime (real D1) and in Node (node:sqlite).
import type { SyncOp, WirePayment, WireSaleItem } from '@charity-bazaar-pos/domain/sync';
import type { PaymentMethod, Terminal } from '@charity-bazaar-pos/domain/types';
import { createApp } from '../src/app';
import type { D1Like } from '../src/d1';
import type { Env } from '../src/env';

/** 09:00 of 15/12/2026 in São Paulo. */
export const T0 = '2026-12-15T12:00:00.000Z';
export const DAY = 'day-2026-12-15';
export const ADMIN_PASSWORD = 'senha-de-teste-123';

export interface CallOptions {
  body?: unknown;
  /** A body sent in pieces, without Content-Length. */
  stream?: ReadableStream<Uint8Array>;
  token?: string;
  cookie?: string;
  headers?: Record<string, string>;
  env?: Partial<Env>;
}

export interface CallResult {
  status: number;
  // The tests read many different answers; each one asserts what it needs.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  body: any;
  headers: Headers;
}

export interface Api {
  db: D1Like;
  clock: { now: string };
  /** Moves the server clock forward. */
  advance(ms: number): void;
  call(method: string, path: string, options?: CallOptions): Promise<CallResult>;
  /** Empties the database and sets the admin password. */
  reset(): Promise<void>;
  /** Logs in and returns the Cookie header to send back. */
  login(): Promise<string>;
  /** Creates a pairing code as admin and pairs a terminal with it. */
  pair(name: string): Promise<{ terminal: Terminal; token: string }>;
  push(token: string, ops: SyncOp[], pending?: number): Promise<CallResult>;
  pull(token: string, since?: number): Promise<CallResult>;
}

export function cookieFrom(result: CallResult): string {
  return (result.headers.get('Set-Cookie') ?? '').split(';')[0] ?? '';
}

export function makeApi(db: D1Like): Api {
  const clock = { now: T0 };
  const app = createApp({ now: () => clock.now });
  let adminCookie: string | null = null;

  const api: Api = {
    db,
    clock,
    advance(ms) {
      clock.now = new Date(Date.parse(clock.now) + ms).toISOString();
    },
    async call(method, path, options = {}) {
      const headers = new Headers(options.headers);
      if (options.token) headers.set('Authorization', `Bearer ${options.token}`);
      if (options.cookie) headers.set('Cookie', options.cookie);
      const init: RequestInit = { method, headers };
      if (options.body !== undefined) {
        headers.set('Content-Type', 'application/json');
        init.body = typeof options.body === 'string' ? options.body : JSON.stringify(options.body);
      }
      if (options.stream) Object.assign(init, { body: options.stream, duplex: 'half' });
      const env: Env = { DB: db, ENVIRONMENT: 'local', ALLOW_TEST_RESET: '1', ...options.env };
      const response = await app.fetch(new Request(`https://caixa.test${path}`, init), env);
      const text = await response.text();
      let body: unknown;
      try {
        body = text === '' ? null : JSON.parse(text);
      } catch {
        body = text;
      }
      return { status: response.status, body, headers: response.headers };
    },
    async reset() {
      clock.now = T0;
      adminCookie = null;
      const done = await api.call('POST', '/api/test/reset', {
        body: { adminPassword: ADMIN_PASSWORD },
      });
      if (done.status !== 200) throw new Error(`reset failed: ${done.status}`);
    },
    async login() {
      if (adminCookie === null) {
        const result = await api.call('POST', '/api/admin/login', {
          body: { password: ADMIN_PASSWORD },
        });
        if (result.status !== 200) throw new Error(`login failed: ${result.status}`);
        adminCookie = cookieFrom(result);
      }
      return adminCookie;
    },
    async pair(name) {
      const cookie = await api.login();
      const code = await api.call('POST', '/api/admin/pairing-codes', { cookie });
      const paired = await api.call('POST', '/api/pair', { body: { code: code.body.code, name } });
      if (paired.status !== 200) throw new Error(`pairing failed: ${paired.status}`);
      return paired.body as { terminal: Terminal; token: string };
    },
    push(token, ops, pending = 0) {
      return api.call('POST', '/api/sync/push', {
        token,
        body: { ops, pending, clientTime: clock.now },
      });
    },
    pull(token, since = 0) {
      return api.call('GET', `/api/sync/pull?since=${since}`, { token });
    },
  };
  return api;
}

// ---- Operation builders -----------------------------------------------------------

let counter = 0;
/** A fresh id that passes the shared schema. */
export function newId(prefix = 'id'): string {
  counter += 1;
  return `${prefix}-${String(counter).padStart(8, '0')}`;
}

export function openOp(
  overrides: Partial<Extract<SyncOp, { type: 'day.open' }>> = {},
): Extract<SyncOp, { type: 'day.open' }> {
  return {
    opId: newId('op'),
    type: 'day.open',
    dayId: DAY,
    openingFloatCents: 10_000,
    openedBy: 'Maria',
    openedAt: T0,
    ...overrides,
  };
}

export interface SaleSpec {
  id?: string;
  dayId?: string;
  number?: number;
  /** price in cents of each piece */
  prices?: number[];
  method?: PaymentMethod;
  /** cash handed over (defaults to the exact total) */
  received?: number;
  operator?: string;
  createdAt?: string;
}

export function saleOp(spec: SaleSpec = {}): Extract<SyncOp, { type: 'sale.create' }> {
  const id = spec.id ?? newId('sale');
  const prices = spec.prices ?? [1000];
  const total = prices.reduce((sum, price) => sum + price, 0);
  const method = spec.method ?? 'cash';
  const items: WireSaleItem[] = prices.map((priceCents, position) => ({
    id: newId('item'),
    tierId: null,
    label: `R$ ${priceCents / 100}`,
    priceCents,
    qty: 1,
    position,
  }));
  const received = spec.received ?? total;
  const payments: WirePayment[] = [
    {
      id: newId('pay'),
      method,
      amountCents: total,
      receivedCents: method === 'cash' ? received : null,
      changeCents: method === 'cash' ? received - total : null,
      position: 0,
    },
  ];
  return {
    opId: newId('op'),
    type: 'sale.create',
    sale: {
      id,
      cashDayId: spec.dayId ?? DAY,
      number: spec.number ?? 1,
      operatorName: spec.operator ?? 'Maria',
      totalCents: total,
      itemCount: prices.length,
      createdAt: spec.createdAt ?? T0,
    },
    items,
    payments,
  };
}

export function cancelOp(
  saleId: string,
  reason = 'cliente desistiu',
): Extract<SyncOp, { type: 'sale.cancel' }> {
  return {
    opId: newId('op'),
    type: 'sale.cancel',
    saleId,
    cancelledAt: T0,
    reason,
    operatorName: 'Maria',
  };
}

export function movementOp(
  type: 'withdrawal' | 'deposit',
  amountCents: number,
  overrides: { id?: string; dayId?: string; reason?: string } = {},
): Extract<SyncOp, { type: 'movement.create' }> {
  return {
    opId: newId('op'),
    type: 'movement.create',
    movement: {
      id: overrides.id ?? newId('mov'),
      cashDayId: overrides.dayId ?? DAY,
      type,
      amountCents,
      reason: overrides.reason ?? 'depósito no banco',
      operatorName: 'Maria',
      createdAt: T0,
    },
  };
}

export const CLOSING = {
  countedCashCents: 10_000,
  cardMachineTotals: [],
  pixCheckedCents: null,
  closingNotes: '',
  closedBy: 'Maria',
  recounts: 0,
  force: false,
};
