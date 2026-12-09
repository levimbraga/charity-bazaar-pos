#!/usr/bin/env node
// Erases what the automatic test (`pnpm test:staging`) left in the STAGING database.
//
//   pnpm clean:staging
//
// The test runs it by itself at the end; by hand it is only needed when the test
// was interrupted. It erases the computers named "Teste automático …" and what
// they made: sales, drawer movements and the day they opened. Nothing else: the
// price tiers, the password, the settings and what people did stay.
//
// It has no way of reaching production: the environment is written here, not
// asked, it takes no arguments, and it stops if the configuration is not the
// staging one.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { databaseId } from './publish.mjs';

const API_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Only computers with this at the start of the name are erased. The test uses it. */
export const TEST_NAME = 'Teste automático';

/** Throws unless the database about to be changed is the staging one, and only that one. */
export function assertStagingOnly(argv, configText) {
  if (argv.length > 0) {
    throw new Error(
      'Use só: pnpm clean:staging. Ele não aceita outro ambiente, e não existe para a produção.',
    );
  }
  const staging = databaseId(configText, 'staging');
  let production = null;
  try {
    production = databaseId(configText, 'production');
  } catch {
    // Production was not created yet.
  }
  if (staging === production) {
    throw new Error(
      'O staging e a produção estão com o mesmo banco em wrangler.jsonc. Nada foi apagado.',
    );
  }
}

const MINE = `(SELECT id FROM terminals WHERE name LIKE '${TEST_NAME}%')`;
const MY_SALES = `(SELECT id FROM sales WHERE terminal_id IN ${MINE})`;

/**
 * In the order the references between tables ask for. The computers go last: if it
 * stops halfway, running it again finishes the job.
 */
export const CLEAN_SQL = [
  `DELETE FROM sale_items WHERE sale_id IN ${MY_SALES}`,
  `DELETE FROM payments WHERE sale_id IN ${MY_SALES}`,
  `DELETE FROM sales WHERE terminal_id IN ${MINE}`,
  `DELETE FROM cash_movements WHERE terminal_id IN ${MINE}`,
  `DELETE FROM cash_day_openings WHERE terminal_id IN ${MINE}`,
  // A person joined the test's day: the day stays, with its totals added up again.
  `UPDATE cash_days SET closing_summary = NULL WHERE opened_by_terminal_id IN ${MINE}`,
  `DELETE FROM cash_days WHERE opened_by_terminal_id IN ${MINE}
     AND NOT EXISTS (SELECT 1 FROM sales s WHERE s.cash_day_id = cash_days.id)
     AND NOT EXISTS (SELECT 1 FROM cash_movements m WHERE m.cash_day_id = cash_days.id)
     AND NOT EXISTS (SELECT 1 FROM cash_day_openings o WHERE o.cash_day_id = cash_days.id)`,
  `DELETE FROM pairing_codes WHERE used_by_terminal_id IN ${MINE}`,
  `DELETE FROM audit_log WHERE actor IN ${MINE}`,
  `DELETE FROM terminals WHERE name LIKE '${TEST_NAME}%'`,
  // The other computers receive the list of computers again, without these.
  `UPDATE meta SET value = value + 1 WHERE key = 'seq'`,
  `UPDATE meta SET value = (SELECT value FROM meta WHERE key = 'seq') WHERE key = 'config_seq'`,
];

export function cleanStaging(argv = []) {
  assertStagingOnly(argv, readFileSync(path.join(API_DIR, 'wrangler.jsonc'), 'utf8'));
  execFileSync(
    'pnpm',
    [
      ...['exec', 'wrangler', 'd1', 'execute', 'caixa-bazar-staging', '--env', 'staging'],
      ...['--remote', '--yes', '--command', `${CLEAN_SQL.join(';\n')};`],
    ],
    { cwd: API_DIR, stdio: ['ignore', 'ignore', 'inherit'] },
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    cleanStaging(process.argv.slice(2));
    console.log('Staging limpo: saiu só o que o teste automático tinha criado.');
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}
