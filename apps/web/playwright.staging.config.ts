// `pnpm test:staging`: the published staging address, with its real database. Apart from
// `pnpm test` and `pnpm test:e2e`, which only use this computer.
import { defineConfig } from '@playwright/test';
import { STAGING } from './e2e-staging/admin';

export default defineConfig({
  testDir: './e2e-staging',
  globalSetup: './e2e-staging/setup.ts',
  globalTeardown: './e2e-staging/teardown.ts',
  timeout: 300_000,
  // Real internet: an answer takes longer than on this computer.
  expect: { timeout: 20_000 },
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: STAGING,
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo',
    viewport: { width: 1366, height: 768 },
    serviceWorkers: 'allow',
    // No trace: it would keep the requests, with their keys, in a file.
    trace: 'off',
    screenshot: 'only-on-failure',
  },
});
