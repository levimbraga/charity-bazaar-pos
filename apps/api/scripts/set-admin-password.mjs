#!/usr/bin/env node
// Sets (or replaces) the password of the admin panel.
//
//   pnpm admin:set-password                  -> local database (wrangler dev)
//   pnpm admin:set-password --env staging    -> published staging database
//   pnpm admin:set-password --env production -> published production database
//
// The password is typed here and never stored: only its PBKDF2 hash leaves this
// computer, in the same format src/crypto.ts verifies. In a published
// environment the hash is a secret of the Worker (ADMIN_PASSWORD_HASH), sent
// through the standard input of Wrangler; a password changed later in the panel
// lives in the database and wins over the secret, so this script erases it.
// Everyone logged in to the panel is logged out, and a panel locked by wrong
// passwords opens.
import { execFileSync } from 'node:child_process';
import { pbkdf2Sync, randomBytes } from 'node:crypto';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { PUBLISH_CONFIG_ARGS, readPublishConfig } from './publish.mjs';

/** The same as PBKDF2_ITERATIONS in src/crypto.ts, which says why. */
export const ITERATIONS = 10_000;
export const MIN_LENGTH = 14;
export const MAX_LENGTH = 200;
/** The same as ADMIN_PASSWORD_HINT in the domain. */
export const HINT = "use uma frase, por exemplo 'bazar casa transitória 2027'";
const SECRET = 'ADMIN_PASSWORD_HASH';

const base64Url = (buffer) => buffer.toString('base64url');

/** `pbkdf2-sha256$<iterations>$<salt>$<hash>` */
export function hashAdminPassword(password, salt = randomBytes(16), iterations = ITERATIONS) {
  const hash = pbkdf2Sync(password.normalize('NFC'), salt, iterations, 32, 'sha256');
  return `pbkdf2-sha256$${iterations}$${base64Url(salt)}$${base64Url(hash)}`;
}

export function passwordProblem(password) {
  if (password.length < MIN_LENGTH) {
    return `A senha precisa ter pelo menos ${MIN_LENGTH} caracteres: ${HINT}.`;
  }
  if (password.length > MAX_LENGTH) return `A senha pode ter no máximo ${MAX_LENGTH} caracteres.`;
  return null;
}

/**
 * What changes in the database. With a hash, it is stored there (local database);
 * without one, the password stored there is erased and the secret is the one that
 * counts. The hash only has letters, digits, `$`, `-` and `_`.
 */
export function passwordSql(hash, now = new Date().toISOString()) {
  if (hash !== null && !/^pbkdf2-sha256\$\d+\$[\w-]+\$[\w-]+$/.test(hash)) {
    throw new Error('hash inesperado');
  }
  const password =
    hash === null
      ? [`DELETE FROM settings WHERE key = 'admin_password';`]
      : [
          `INSERT INTO settings (key, value, updated_at) VALUES ('admin_password', '${hash}', '${now}')`,
          `  ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at;`,
        ];
  return [
    ...password,
    `DELETE FROM admin_sessions;`,
    // Also the way out when someone else's wrong passwords locked the panel.
    `DELETE FROM login_attempts;`,
    `INSERT INTO audit_log (at, actor, action, detail)`,
    `  VALUES ('${now}', 'system', 'admin.password_set_by_script', '{}');`,
  ].join('\n');
}

export function parseArgs(argv) {
  const envIndex = argv.indexOf('--env');
  const env = envIndex === -1 ? null : argv[envIndex + 1];
  if (envIndex !== -1 && env !== 'staging' && env !== 'production') {
    throw new Error('Use --env staging ou --env production.');
  }
  return { env };
}

function ask(question, hidden) {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (hidden) {
      // Do not show what is typed.
      rl._writeToOutput = (text) => {
        if (text.includes(question)) process.stdout.write(question);
      };
    }
    rl.question(question, (answer) => {
      rl.close();
      if (hidden) process.stdout.write('\n');
      resolve(answer);
    });
  });
}

async function readPassword() {
  if (!process.stdin.isTTY) {
    // Piped in (a password manager, a test): one line.
    const chunks = [];
    for await (const chunk of process.stdin) chunks.push(chunk);
    return Buffer.concat(chunks)
      .toString('utf8')
      .replace(/\r?\n$/, '');
  }
  console.log(`Pelo menos ${MIN_LENGTH} caracteres: ${HINT}. Invente a sua, não use o exemplo.`);
  const first = await ask('Nova senha do painel: ', true);
  const second = await ask('Repita a senha: ', true);
  if (first !== second) throw new Error('As duas senhas não são iguais. Nada foi alterado.');
  return first;
}

async function main() {
  const { env } = parseArgs(process.argv.slice(2));
  const password = await readPassword();
  const problem = passwordProblem(password);
  if (problem) throw new Error(problem);

  const hash = hashAdminPassword(password);
  const cwd = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
  // No shell: the arguments go straight to the program.
  const wrangler = (args, input) =>
    execFileSync('pnpm', ['exec', 'wrangler', ...args], {
      cwd,
      input: input ?? '',
      stdio: ['pipe', 'ignore', 'inherit'],
    });
  const execute = ['d1', 'execute', 'DB', '--yes', '--command'];
  if (env === null) {
    wrangler([...execute, passwordSql(hash), '--local']);
  } else {
    readPublishConfig();
    wrangler(['secret', 'put', SECRET, '--env', env, ...PUBLISH_CONFIG_ARGS], hash);
    wrangler([...execute, passwordSql(null), '--remote', '--env', env, ...PUBLISH_CONFIG_ARGS]);
  }
  console.log(
    `Senha do painel definida (${env ?? 'banco local'}). Quem estava logado precisa entrar de novo.`,
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
