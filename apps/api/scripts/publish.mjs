#!/usr/bin/env node
// Publishes the app and the API, always in the same order.
//
//   pnpm deploy:staging     -> the test address
//   pnpm deploy:production  -> the address the bazaar uses (asks to type PUBLICAR)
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

export function parseTarget(argv) {
  const [target, ...rest] = argv;
  if ((target !== 'staging' && target !== 'production') || rest.length > 0) {
    throw new Error('Use: pnpm deploy:staging ou pnpm deploy:production.');
  }
  return target;
}

/** The database id of the environment, taken from the text of wrangler.jsonc. */
export function databaseId(configText, target) {
  const name = target === 'production' ? 'caixa-bazar' : `caixa-bazar-${target}`;
  const match = new RegExp(`"database_name":\\s*"${name}",\\s*"database_id":\\s*"([^"]*)"`).exec(
    configText,
  );
  const id = match?.[1] ?? '';
  if (!UUID.test(id) || /^[0-]+$/.test(id)) {
    throw new Error(
      `Falta o número do banco de dados "${name}" em apps/api/wrangler.jsonc. Veja no README, "Publicar", o passo "Criar o banco de dados".`,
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
  databaseId(readFileSync(path.join(API_DIR, 'wrangler.jsonc'), 'utf8'), target);

  console.log(`Ambiente: ${target}. Conta da Cloudflare que será usada:`);
  try {
    // With --json it fails when nobody is logged in; without it, it only says so.
    execFileSync('pnpm', ['exec', 'wrangler', 'whoami', '--json'], {
      cwd: API_DIR,
      stdio: 'ignore',
    });
  } catch {
    throw new Error('Sem acesso à conta. Confira o token em apps/api/.env (README, "Publicar").');
  }
  run(['exec', 'wrangler', 'whoami']);
  if (target === 'production') await confirmProduction();

  run(['typecheck'], ROOT);
  run(['test'], ROOT);
  run(['build'], ROOT);
  run(['exec', 'wrangler', 'd1', 'migrations', 'apply', 'DB', '--remote', '--env', target]);
  run(['exec', 'wrangler', 'deploy', '--env', target]);
  console.log('\nPublicado. Confira com: pnpm smoke <endereço que apareceu acima>');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(`\n${error instanceof Error ? error.message : error}`);
    process.exit(1);
  });
}
