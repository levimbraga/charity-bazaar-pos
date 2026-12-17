#!/usr/bin/env node
// Publishes the app and the API, always in the same order.
//
//   pnpm deploy:staging     -> the test address
//   pnpm deploy:production  -> the address the bazaar uses, https://caixa.<account>.workers.dev
//                              (asks to type PUBLICAR)
//
// Order: check -> build -> database changes -> new version. The database goes
// first because the new version may need the new columns; the changes of the
// database must keep the version that is still running working.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';

const API_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const ROOT = path.join(API_DIR, '..', '..');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The configuration of the published environments: ignored by git, made from wrangler.example.jsonc. */
export const PUBLISH_CONFIG = 'wrangler.local.jsonc';
/** `--config` for every wrangler command that touches the account. */
export const PUBLISH_CONFIG_ARGS = ['--config', PUBLISH_CONFIG];

/** The text of wrangler.local.jsonc, or a message saying how to make it. */
export function readPublishConfig() {
  try {
    return readFileSync(path.join(API_DIR, PUBLISH_CONFIG), 'utf8');
  } catch {
    throw new Error(
      `Falta apps/api/${PUBLISH_CONFIG}. Copie apps/api/wrangler.example.jsonc com esse nome e preencha os números dos bancos (docs/pt-BR/README.md, seção 6).`,
    );
  }
}

export function parseTarget(argv) {
  const [target, ...rest] = argv;
  if ((target !== 'staging' && target !== 'production') || rest.length > 0) {
    throw new Error('Use: pnpm deploy:staging ou pnpm deploy:production.');
  }
  return target;
}

/** The database id of the environment, taken from the text of wrangler.local.jsonc. */
export function databaseId(configText, target) {
  // caixa-bazar-staging and caixa-bazar-production: the same rule, so one can never be taken for the other.
  const name = `caixa-bazar-${target}`;
  const match = new RegExp(`"database_name":\\s*"${name}",\\s*"database_id":\\s*"([^"]*)"`).exec(
    configText,
  );
  const id = match?.[1] ?? '';
  if (!UUID.test(id) || /^[0-]+$/.test(id)) {
    throw new Error(
      `Falta o número do banco de dados "${name}" em apps/api/${PUBLISH_CONFIG}. Veja em docs/pt-BR/README.md, seção 6, o passo "Criar o banco de dados".`,
    );
  }
  return id;
}

const run = (args, cwd = API_DIR) => execFileSync('pnpm', args, { cwd, stdio: 'inherit' });

async function confirmProduction() {
  if (!process.stdin.isTTY) throw new Error('A publicação de verdade só roda com uma pessoa.');
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question(
    '\nIsto muda o sistema que o bazar usa. Não publique com o caixa aberto.\nDigite PUBLICAR para continuar: ',
  );
  rl.close();
  if (answer.trim() !== 'PUBLICAR') throw new Error('Cancelado. Nada foi publicado.');
}

async function main() {
  const target = parseTarget(process.argv.slice(2));
  databaseId(readPublishConfig(), target);

  console.log(`Ambiente: ${target}. Conta da Cloudflare que será usada:`);
  try {
    // With --json it fails when nobody is logged in; without it, it only says so.
    execFileSync('pnpm', ['exec', 'wrangler', 'whoami', '--json', ...PUBLISH_CONFIG_ARGS], {
      cwd: API_DIR,
      stdio: 'ignore',
    });
  } catch {
    throw new Error(
      'Sem acesso à conta. Confira o token em apps/api/.env (docs/pt-BR/README.md, seção 6).',
    );
  }
  run(['exec', 'wrangler', 'whoami', ...PUBLISH_CONFIG_ARGS]);
  if (target === 'production') await confirmProduction();

  run(['typecheck'], ROOT);
  run(['test'], ROOT);
  run(['build'], ROOT);
  run([
    ...['exec', 'wrangler', 'd1', 'migrations', 'apply', 'DB', '--remote', '--env', target],
    ...PUBLISH_CONFIG_ARGS,
  ]);
  run(['exec', 'wrangler', 'deploy', '--env', target, ...PUBLISH_CONFIG_ARGS]);
  console.log('\nPublicado. Confira com: pnpm smoke <endereço que apareceu acima>');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(`\n${error instanceof Error ? error.message : error}`);
    process.exit(1);
  });
}
