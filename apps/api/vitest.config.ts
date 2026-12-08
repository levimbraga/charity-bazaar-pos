import path from 'node:path';
import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vitest/config';

const migrations = await readD1Migrations(path.join(import.meta.dirname, 'migrations'));

// Two projects run the same suites: `workers` inside the real Workers runtime
// with a local D1 (what production runs) and `node` over node:sqlite (the
// adapter the terminals' property test uses). They must agree.
export default defineConfig({
  test: {
    projects: [
      {
        plugins: [
          cloudflareTest({
            main: './src/index.ts',
            miniflare: {
              compatibilityDate: '2026-11-01',
              d1Databases: ['DB'],
              bindings: {
                ENVIRONMENT: 'local',
                ALLOW_TEST_RESET: '1',
                TEST_MIGRATIONS: migrations,
              },
            },
          }),
        ],
        test: { name: 'workers', include: ['test/**/*.test.ts'] },
      },
      {
        test: { name: 'node', include: ['testing/**/*.test.ts'], environment: 'node' },
      },
    ],
  },
});
