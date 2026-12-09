import { defineConfig } from '@playwright/test';

// Not the port of `pnpm --filter @charity-bazaar-pos/api dev` (8787): the tests erase their database.
// E2E_PORT: a second server with its own database, to repeat tests in parallel.
const PORT = Number(process.env.E2E_PORT ?? 8788);
const PERSIST = `--persist-to .wrangler/e2e${PORT === 8788 ? '' : `-${PORT}`}`;
const API = 'pnpm --filter @charity-bazaar-pos/api exec wrangler';

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: `http://localhost:${PORT}`,
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo',
    viewport: { width: 1366, height: 768 },
    serviceWorkers: 'allow',
    // E2E_TRACE=1: to hunt a test that fails now and then (they cost time, so not by default).
    ...(process.env.E2E_TRACE ? { trace: 'retain-on-failure', video: 'retain-on-failure' } : {}),
  },
  projects: [
    { name: 'e2e', testIgnore: /screenshots\.spec\.ts/ },
    { name: 'screenshots', testMatch: /screenshots\.spec\.ts/ },
  ],
  // Always the production build served by the real Worker: app (CSP + service worker) and
  // API on the same origin, with a local D1 database that the tests erase before each test.
  webServer: {
    command: `pnpm build && ${API} d1 migrations apply DB --local ${PERSIST} && ${API} dev --port ${PORT} ${PERSIST}`,
    url: `http://localhost:${PORT}/api/health`,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
});
