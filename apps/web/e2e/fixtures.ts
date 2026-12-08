// Every e2e test starts from an empty server: no terminals, no sales, the five
// official price tiers. The server is the real Worker (wrangler dev) with a
// local D1 database used only by these tests.
import { randomBytes } from 'node:crypto';
import { test as base, expect, type APIRequestContext } from '@playwright/test';

/** What the tests use of the admin panel's API (the panel itself has its own tests). */
export class Server {
  private loggedIn = false;
  /** Made up for each test; it only exists in the local test database. */
  readonly adminPassword = randomBytes(12).toString('hex');

  private readonly request: APIRequestContext;

  constructor(request: APIRequestContext) {
    this.request = request;
  }

  async reset(): Promise<void> {
    const response = await this.request.post('/api/test/reset', {
      data: { adminPassword: this.adminPassword },
    });
    expect(response.ok(), 'the local test server must accept /api/test/reset').toBe(true);
    this.loggedIn = false;
  }

  private async login(): Promise<void> {
    if (this.loggedIn) return;
    const response = await this.request.post('/api/admin/login', {
      data: { password: this.adminPassword },
    });
    expect(response.ok()).toBe(true);
    this.loggedIn = true;
  }

  /** Calls the admin API as the person in charge would from the panel. */
  async admin<T>(
    method: 'GET' | 'POST' | 'PATCH' | 'PUT',
    path: string,
    data?: unknown,
  ): Promise<T> {
    await this.login();
    const response = await this.request.fetch(`/api/admin${path}`, { method, data });
    expect(response.ok(), `${method} /api/admin${path} -> ${response.status()}`).toBe(true);
    return (await response.json()) as T;
  }

  /**
   * Any route of the API: with a terminal's token, or (without one) as the
   * person in charge. For tests that need days and sales that already happened.
   */
  async call<T>(
    method: 'GET' | 'POST',
    path: string,
    options: { data?: unknown; token?: string } = {},
  ): Promise<T> {
    if (!options.token) await this.login();
    const response = await this.request.fetch(path, {
      method,
      data: options.data,
      headers: options.token ? { Authorization: `Bearer ${options.token}` } : {},
    });
    expect(response.ok(), `${method} ${path} -> ${response.status()}`).toBe(true);
    return (await response.json()) as T;
  }

  /** A 6-digit code to link one computer. */
  async pairingCode(): Promise<string> {
    return (await this.admin<{ code: string }>('POST', '/pairing-codes')).code;
  }
}

let current: Server | null = null;

/** The server of the test that is running (the helpers use it). */
export function server(): Server {
  if (!current) throw new Error('import `test` from ./fixtures, not from @playwright/test');
  return current;
}

export const test = base.extend<{ cleanServer: Server }>({
  cleanServer: [
    async ({ request }, use) => {
      current = new Server(request);
      await current.reset();
      await use(current);
      current = null;
    },
    { auto: true },
  ],
});

export { expect };
export type { Page, BrowserContext } from '@playwright/test';
