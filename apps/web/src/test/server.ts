// The real server code (apps/api) over an in-memory SQLite, inside the test
// process. The terminals' tests talk to it through the same `fetch` contract
// the browser uses, so client and server are tested together.
import { createApp } from '@caixa/api/app';
import type { Env } from '@caixa/api/env';
import { createSqliteD1, type SqliteD1 } from '@caixa/api/testing/sqliteD1';
import { T0 } from '@caixa/domain/test/factories';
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
  /** A fresh pairing code, created as the administrator. */
  pairingCode(): Promise<string>;
}

export async function startTestServer(): Promise<TestServer> {
  const d1 = createSqliteD1();
  const clock = { now: T0 };
  const app = createApp({ now: () => clock.now });
  const env: Env = { DB: d1, ENVIRONMENT: 'local', ALLOW_TEST_RESET: '1' };
  let cookie = '';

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
  const login = await app.fetch(
    new Request('https://caixa.test/api/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: ADMIN_PASSWORD }),
    }),
    env,
  );
  if (login.status !== 200) throw new Error(`login failed: ${login.status}`);
  cookie = (login.headers.get('Set-Cookie') ?? '').split(';')[0] ?? '';
  return server;
}
