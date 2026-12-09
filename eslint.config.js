// @ts-check
import js from '@eslint/js';
import { defineConfig, globalIgnores } from 'eslint/config';
import reactHooks from 'eslint-plugin-react-hooks';
import { reactRefresh } from 'eslint-plugin-react-refresh';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default defineConfig(
  globalIgnores([
    '**/dist',
    '**/dev-dist',
    '**/coverage',
    '**/playwright-report',
    '**/test-results',
    '**/.wrangler',
    '**/worker-configuration.d.ts',
  ]),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
    ],
    languageOptions: {
      ecmaVersion: 2023,
      globals: globals.browser,
    },
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },
  {
    files: ['apps/web/src/**/*.tsx'],
    plugins: { 'react-refresh': reactRefresh.plugin },
    rules: {
      'react-refresh/only-export-components': ['error', { allowConstantExport: true }],
    },
  },
  {
    // UI must never touch Dexie directly: only through src/db/repo/* (spec 7.3).
    files: [
      'apps/web/src/features/**',
      'apps/web/src/components/**',
      'apps/web/src/hooks/**',
      'apps/web/src/app/**',
    ],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { group: ['**/db/schema', '**/db/schema.ts'], message: 'Use src/db/repo/* instead.' },
          ],
          paths: [{ name: 'dexie', message: 'Use src/db/repo/* instead.' }],
        },
      ],
    },
  },
  {
    // The domain is pure: no browser, no database, no UI (spec 7.1).
    files: ['packages/domain/src/**'],
    ignores: ['packages/domain/src/**/*.test.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                '@charity-bazaar-pos/web/*',
                '@charity-bazaar-pos/api/*',
                '**/db/*',
                '**/lib/*',
                '**/app/*',
                '**/features/*',
                '**/components/*',
                '**/hooks/*',
              ],
              message: 'packages/domain must not depend on the database, the browser or the UI.',
            },
          ],
          paths: [
            { name: 'dexie', message: 'packages/domain must stay pure.' },
            { name: 'react', message: 'packages/domain must stay pure.' },
          ],
        },
      ],
      'no-restricted-globals': [
        'error',
        ...['window', 'document', 'navigator', 'localStorage', 'sessionStorage', 'indexedDB'].map(
          (name) => ({ name, message: 'packages/domain must not use browser globals.' }),
        ),
      ],
    },
  },
  {
    // The Worker has no Node and no browser UI: only Web APIs, Hono and the domain.
    files: ['apps/api/src/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['node:*', '@charity-bazaar-pos/web/*', '**/testing/*', '**/test/*'],
              message: 'apps/api/src runs on Cloudflare Workers: no Node modules, no test code.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['**/scripts/**/*.mjs', '**/*.config.{js,ts}', 'apps/web/{e2e,e2e-staging,kit}/**/*.ts'],
    extends: [js.configs.recommended],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
  },
);
