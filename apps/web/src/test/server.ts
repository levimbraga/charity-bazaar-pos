// The real server code (apps/api) over an in-memory SQLite, inside the test
// process. The terminals' tests talk to it through the same `fetch` contract
// the browser uses, so client and server are tested together.
import { createApp } from '@charity-bazaar-pos/api/app';
import type { Env } from '@charity-bazaar-pos/api/env';
import { createSqliteD1, type SqliteD1 } from '@charity-bazaar-pos/api/testing/sqliteD1';
import { T0 } from '@charity-bazaar-pos/domain/test/factories';
import type { SaleBundle } from '@charity-bazaar-pos/domain/sync';
import type { FetchLike } from '../sync/api';

export const ADMIN_PASSWORD = 'senha-de-teste-123';

export interface TestServer {
  d1: SqliteD1;
  clock: { now: string };
  advance(ms: number): void;
  /** The transport to hand to `configureApi`. */
  fetch: FetchLike;
  /** How many requests reached the server. */
  requests: number;
  call<T = unknown>(
    method: string,
    path: string,
    options?: { body?: unknown; token?: string; admin?: boolean },
  ): Promise<{ status: number; body: T }>;
  /** Every sale of a day as the panel reads it, page by page. */
  salesOf(dayId: string): Promise<SaleBundle[]>;
  /** A fresh pairing code, created as the administrator. */
  pairingCode(): Promise<string>;
  /**
   * A transport that keeps the session cookie like a browser does: what the
   * admin panel's tests hand to `configureApi`.
   */
  browser(options?: { signedIn?: boolean }): FetchLike;
  /** Enters again as the administrator (an entry lasts 12 hours of the test clock). */
  login(): Promise<void>;
}

export async function startTestServer(): Promise<TestServer> {
  const d1 = createSqliteD1();
  const clock = { now: T0 };
  const app = createApp({ now: () => clock.now });
  const env: Env = { DB: d1, ENVIRONMENT: 'local', ALLOW_TEST_RESET: '1' };
  let cookie = '';

  async function newSession(): Promise<string> {
    const login = await app.fetch(
      new Request('https://caixa.test/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: ADMIN_PASSWORD }),
      }),
      env,
    );
    if (login.status !== 200) throw new Error(`login failed: ${login.status}`);
    return (login.headers.get('Set-Cookie') ?? '').split(';')[0] ?? '';
  }

  const server: TestServer = {
    d1,
    clock,
    requests: 0,
    advance(ms) {
      clock.now = new Date(Date.parse(clock.now) + ms).toISOString();
    },
    async fetch(input, init) {
      server.requests += 1;
      // The timeout signal belongs to the caller's clock, not to this in-process call.
      const { signal: _signal, ...rest } = init ?? {};
      return app.fetch(new Request(`https://caixa.test${input}`, rest), env);
    },
    async call<T>(
      method: string,
      path: string,
      options: { body?: unknown; token?: string; admin?: boolean } = {},
    ) {
      const headers = new Headers();
      if (options.token) headers.set('Authorization', `Bearer ${options.token}`);
      if (options.admin) headers.set('Cookie', cookie);
      const init: RequestInit = { method, headers };
      if (options.body !== undefined) {
        headers.set('Content-Type', 'application/json');
        init.body = JSON.stringify(options.body);
      }
      const response = await app.fetch(new Request(`https://caixa.test${path}`, init), env);
      const text = await response.text();
      return { status: response.status, body: (text === '' ? null : JSON.parse(text)) as T };
    },
    async salesOf(dayId) {
      const sales: SaleBundle[] = [];
      for (let query = ''; ;) {
        const page = await server.call<{ sales: SaleBundle[]; hasMore: boolean }>(
          'GET',
          `/api/admin/days/${dayId}/sales${query}`,
          { admin: true },
        );
        if (page.status !== 200) throw new Error(`sales failed: ${page.status}`);
        sales.push(...page.body.sales);
        const last = sales.at(-1)?.sale;
        if (!page.body.hasMore || !last) return sales;
        query = `?afterAt=${last.createdAt}&afterId=${last.id}`;
      }
    },
    browser(options = {}) {
      // Its own entry, as another device would have: made at the first request.
      let jar = '';
      let enter = options.signedIn === true;
      return async (input, init) => {
        server.requests += 1;
        if (enter) {
          enter = false;
          jar = await newSession();
        }
        const { signal: _signal, ...rest } = init ?? {};
        const headers = new Headers(rest.headers);
        if (jar !== '') headers.set('Cookie', jar);
        const response = await app.fetch(
          new Request(`https://caixa.test${input}`, { ...rest, headers }),
          env,
        );
        const set = response.headers.get('Set-Cookie');
        if (set !== null) {
          const pair = set.split(';')[0] ?? '';
          jar = pair.endsWith('=') || /max-age=0/i.test(set) ? '' : pair;
        }
        return response;
      };
    },
    async login() {
      cookie = await newSession();
    },
    async pairingCode() {
      const created = await server.call<{ code: string }>('POST', '/api/admin/pairing-codes', {
        admin: true,
      });
      if (created.status !== 200) throw new Error(`pairing code failed: ${created.status}`);
      return created.body.code;
    },
  };

  const reset = await server.call('POST', '/api/test/reset', {
    body: { adminPassword: ADMIN_PASSWORD },
  });
  if (reset.status !== 200) throw new Error(`reset failed: ${reset.status}`);
  await server.login();
  return server;
}
