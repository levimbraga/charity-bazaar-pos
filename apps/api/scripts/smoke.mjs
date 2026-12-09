#!/usr/bin/env node
// Quick check of a published address. It creates nothing and needs no password:
//
//   pnpm smoke https://caixa-bazar-staging.<conta>.workers.dev
//
// One check tries a wrong panel password on purpose: it proves that the server
// has enough processing time for the password calculation. It counts as one of
// the 5 wrong attempts allowed every hour.
import { pathToFileURL } from 'node:url';

// Cloudflare refuses the default names of some programs (error 1010).
const HEADERS = { 'User-Agent': 'caixa-bazar-smoke/1.0' };

export function parseAddress(text) {
  let url;
  try {
    url = new URL(text ?? '');
  } catch {
    throw new Error('Use: pnpm smoke https://endereço-publicado');
  }
  const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
  if (url.protocol !== 'https:' && !local) throw new Error('O endereço precisa começar com https.');
  return { origin: url.origin, local };
}

/** Runs every check; returns the list of results instead of stopping at the first problem. */
export async function smoke(address, request = fetch) {
  const { origin, local } = parseAddress(address);
  const call = (path, init = {}) =>
    request(origin + path, {
      redirect: 'manual',
      ...init,
      headers: { ...HEADERS, ...init.headers },
    });
  const post = (path, body) =>
    call(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: origin },
      body: JSON.stringify(body),
    });
  const results = [];
  const check = async (name, run) => {
    try {
      const problem = await run();
      results.push({ name, problem: problem ?? null });
    } catch (error) {
      results.push({ name, problem: error instanceof Error ? error.message : String(error) });
    }
  };
  const expectStatus = (response, status) =>
    response.status === status ? null : `respondeu ${response.status}, esperado ${status}`;

  await check('O servidor responde', async () => {
    const response = await call('/api/health');
    const wrong = expectStatus(response, 200);
    if (wrong) return wrong;
    const body = await response.json();
    if (body.ok !== true) return 'resposta inesperada';
    if (!local && body.environment !== 'staging' && body.environment !== 'production') {
      return `ambiente "${body.environment}" não devia estar publicado`;
    }
    const skew = Math.abs(Date.parse(body.serverTime) - Date.now());
    return skew < 5 * 60_000 ? null : 'o relógio deste computador está muito diferente do servidor';
  });
  for (const path of ['/', '/vendas', '/admin']) {
    await check(`A tela ${path} abre`, async () => {
      const response = await call(path);
      const wrong = expectStatus(response, 200);
      if (wrong) return wrong;
      const html = await response.text();
      if (!html.includes('id="root"')) return 'não é o aplicativo';
      if (!html.includes('Content-Security-Policy')) return 'sem a proteção de conteúdo';
      return response.headers.get('x-frame-options') === 'DENY' ? null : 'sem X-Frame-Options';
    });
  }
  await check('O aplicativo pode ser instalado (sw.js)', async () =>
    expectStatus(await call('/sw.js'), 200),
  );
  await check('O painel exige senha', async () =>
    expectStatus(await call('/api/admin/settings'), 401),
  );
  await check('As vendas exigem um computador ligado ao bazar', async () =>
    expectStatus(await post('/api/sync/push', {}), 401),
  );
  if (!local) {
    await check('As ajudas de teste não existem aqui', async () =>
      expectStatus(await post('/api/test/reset', {}), 404),
    );
  }
  await check('O banco responde e a senha errada é recusada', async () => {
    const response = await post('/api/admin/login', { password: 'conferencia-senha-errada' });
    if (response.status === 401) return null;
    const text = (await response.text()).slice(0, 200);
    if (response.status === 429) return 'muitas tentativas seguidas; espere 1 hora e repita';
    if (text.includes('admin_not_configured')) {
      return 'falta definir a senha do painel (docs/pt-BR/README.md, seção 6)';
    }
    if (text.includes('1102')) return 'o plano gratuito não teve processamento para a senha (1102)';
    return `respondeu ${response.status}: ${text}`;
  });
  return results;
}

async function main() {
  const results = await smoke(process.argv[2]);
  for (const { name, problem } of results) {
    console.log(`${problem ? '✘' : '✓'} ${name}${problem ? `: ${problem}` : ''}`);
  }
  const failed = results.filter((result) => result.problem).length;
  console.log(failed === 0 ? '\nTudo certo.' : `\n${failed} problema(s).`);
  process.exitCode = failed === 0 ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
