#!/usr/bin/env node
// How much processor time each kind of request takes on Cloudflare, for real.
//
//   pnpm measure:staging https://caixa-bazar-staging.<conta>.workers.dev
//
// Only for staging: it links computers, makes about 1,000 sales and closes days.
// It takes about 10 minutes, one request at a time.
//
// HEAVY: about 15,000 rows written to D1. The free limit (100,000 a day) is per
// ACCOUNT, shared with production: it asks to type MEDIR, and never run it on a
// day the bazaar is open. For a light check use `pnpm smoke` or `pnpm test:staging`.
// It asks for the password of the panel (or reads it from the standard input),
// sends the requests and reads the `cpuTime` of each one from `wrangler tail`.
// The free plan stops a request that goes over 10 ms too often (error 1102).
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { PUBLISH_CONFIG_ARGS } from './publish.mjs';

const BUDGET_MS = 10;
/** `wrangler tail` shows about one request per second and drops the others. */
const GAP_MS = 1200;
/** The same as PUSH_MAX_OPS in the domain. */
export const PUSH_OPS = 20;
const BUSY_DAY_SALES = 300;
const AGENT = 'caixa-medicao';
const cwd = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function parseStaging(text) {
  let url;
  try {
    url = new URL(text ?? '');
  } catch {
    throw new Error('Use: pnpm measure:staging https://endereço-do-staging');
  }
  if (url.protocol !== 'https:' || !url.hostname.startsWith('caixa-bazar-staging.')) {
    throw new Error('A medição cria vendas: só roda no endereço do staging.');
  }
  return url.origin;
}

/** Takes complete JSON objects out of a stream of text; returns them and what is left. */
export function takeObjects(text) {
  const objects = [];
  let depth = 0;
  let start = 0;
  let inString = false;
  let consumed = 0;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (inString) {
      if (char === '\\') i += 1;
      else if (char === '"') inString = false;
    } else if (char === '"') inString = depth > 0;
    else if (char === '{') {
      if (depth === 0) start = i;
      depth += 1;
    } else if (char === '}' && depth > 0) {
      depth -= 1;
      if (depth === 0) {
        objects.push(JSON.parse(text.slice(start, i + 1)));
        consumed = i + 1;
      }
    }
  }
  return { objects, rest: text.slice(consumed) };
}

export function summarizeSamples(samples) {
  const cpu = samples.map((sample) => sample.cpu).sort((a, b) => a - b);
  const at = (share) => cpu[Math.min(cpu.length - 1, Math.floor(cpu.length * share))];
  return {
    pedidos: cpu.length,
    mediana: at(0.5),
    p95: at(0.95),
    maior: cpu.at(-1),
    [`acima de ${BUDGET_MS} ms`]: cpu.filter((value) => value > BUDGET_MS).length,
    erros: samples.filter((sample) => sample.outcome !== 'ok').length,
  };
}

/** Collects the events of `wrangler tail`. Nothing else of the request is kept. */
function openTail() {
  const samples = [];
  const child = spawn(
    'pnpm',
    ['exec', 'wrangler', 'tail', '--env', 'staging', '--format', 'json', ...PUBLISH_CONFIG_ARGS],
    { cwd, stdio: ['ignore', 'pipe', 'inherit'], detached: true },
  );
  let text = '';
  child.stdout.on('data', (chunk) => {
    const taken = takeObjects(text + chunk);
    text = taken.rest;
    for (const event of taken.objects) {
      const agent = event.event?.request?.headers?.['user-agent'] ?? '';
      if (!agent.startsWith(`${AGENT}/`)) continue;
      const label = decodeURIComponent(agent.slice(AGENT.length + 1));
      samples.push({ label, cpu: event.cpuTime, outcome: event.outcome });
    }
  });
  return { samples, close: () => process.kill(-child.pid, 'SIGTERM') };
}

async function readPassword() {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  if (process.stdin.isTTY) {
    rl._writeToOutput = (text) => {
      if (text.includes('Senha')) process.stdout.write('Senha do painel (staging): ');
    };
  }
  const answer = await new Promise((resolve) => rl.question('Senha do painel: ', resolve));
  rl.close();
  process.stdout.write('\n');
  return answer;
}

/** The word to type before the heavy measurement. */
export const HEAVY_CONFIRMATION = 'MEDIR';

export function confirmsHeavyRun(answer) {
  return answer.trim() === HEAVY_CONFIRMATION;
}

async function confirmHeavyRun() {
  if (!process.stdin.isTTY) {
    throw new Error('Esta medição é pesada e só roda com uma pessoa no terminal. Nada foi feito.');
  }
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await new Promise((resolve) =>
    rl.question(
      '\nEsta medição grava cerca de 15 mil linhas no banco. O limite gratuito do dia (100 mil) é da conta\n' +
        'inteira e é dividido com a PRODUÇÃO. Não rode em dia de funcionamento do bazar.\n' +
        `Digite ${HEAVY_CONFIRMATION} para continuar: `,
      resolve,
    ),
  );
  rl.close();
  if (!confirmsHeavyRun(answer)) throw new Error('Cancelado. Nada foi enviado ao staging.');
}

async function main() {
  const origin = parseStaging(process.argv[2]);
  await confirmHeavyRun();
  const password = await readPassword();
  const tail = openTail();
  const sent = new Map();
  let cookie = '';

  const call = async (label, method, route, { body, token } = {}) => {
    sent.set(label, (sent.get(label) ?? 0) + 1);
    await pause(GAP_MS);
    const response = await fetch(origin + route, {
      method,
      headers: {
        'User-Agent': `${AGENT}/${encodeURIComponent(label)}`,
        Origin: origin,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(token ? { Authorization: `Bearer ${token}` } : cookie ? { Cookie: cookie } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await response.text();
    if (!response.ok) throw new Error(`${label}: ${response.status} ${text.slice(0, 120)}`);
    const set = response.headers.get('Set-Cookie');
    if (set) cookie = set.split(';')[0];
    return JSON.parse(text);
  };
  const repeat = async (times, run) => {
    for (let i = 0; i < times; i += 1) await run(i);
  };

  const day = (ago) => {
    const at = new Date(Date.now() - ago * 86_400_000);
    return `day-${at.toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' })}`;
  };
  const now = () => new Date().toISOString();
  const open = (dayId) => ({
    opId: randomUUID(),
    type: 'day.open',
    dayId,
    openingFloatCents: 10_000,
    openedBy: 'Medição',
    openedAt: now(),
  });
  const METHODS = ['cash', 'debit', 'credit', 'pix'];
  let number = 0;
  const sale = (dayId) => {
    number += 1;
    const prices = [500, 1500, 3000].slice(0, 1 + (number % 3));
    const total = prices.reduce((sum, price) => sum + price, 0);
    const method = METHODS[number % 4];
    const cash = method === 'cash';
    return {
      opId: randomUUID(),
      type: 'sale.create',
      sale: {
        id: randomUUID(),
        cashDayId: dayId,
        number,
        operatorName: 'Medição',
        totalCents: total,
        itemCount: prices.length,
        createdAt: now(),
      },
      items: prices.map((priceCents, position) => ({
        id: randomUUID(),
        tierId: null,
        label: `R$ ${priceCents / 100}`,
        priceCents,
        qty: 1,
        position,
      })),
      payments: [
        {
          id: randomUUID(),
          method,
          amountCents: total,
          receivedCents: cash ? total + 500 : null,
          changeCents: cash ? 500 : null,
          position: 0,
        },
      ],
    };
  };
  const push = async (label, token, ops) => {
    const { results } = await call(label, 'POST', '/api/sync/push', {
      token,
      body: { ops, pending: 0, clientTime: now() },
    });
    const refused = results.find((result) => result.status !== 'ok');
    if (refused) throw new Error(`recusado: ${JSON.stringify(refused)}`);
  };
  const busyDay = async (token, dayId) => {
    await push('abrir o dia', token, [open(dayId)]);
    for (let done = 0; done < BUSY_DAY_SALES; done += PUSH_OPS) {
      await push(
        'enviar 20 vendas (o máximo)',
        token,
        Array.from({ length: PUSH_OPS }, () => sale(dayId)),
      );
    }
  };
  const closing = {
    countedCashCents: 10_000,
    cardMachineTotals: [{ label: 'Maquininha', totalCents: 100_000 }],
    pixCheckedCents: 50_000,
    closingNotes: 'medição',
    closedBy: 'Medição',
    recounts: 0,
    force: true,
  };
  const close = (label, dayId) =>
    call(label, 'POST', `/api/days/${dayId}/close`, { body: closing });

  try {
    await pause(10_000); // the tail takes a moment to connect
    const login = (label) => call(label, 'POST', '/api/admin/login', { body: { password } });
    // What the panel asks when it opens, before anybody types: without a session it is a 401.
    sent.set('abrir o painel', 1);
    await fetch(`${origin}/api/admin/me`, {
      headers: { 'User-Agent': `${AGENT}/${encodeURIComponent('abrir o painel')}` },
    });
    await pause(GAP_MS);
    await login('entrar no painel (1ª vez)');
    await repeat(30, () => login('entrar no painel'));

    const tokens = [];
    await repeat(4, async (i) => {
      const { code } = await call('criar código', 'POST', '/api/admin/pairing-codes');
      const body = { code, name: `Medição ${i + 1}` };
      tokens.push((await call('parear', 'POST', '/api/pair', { body })).token);
    });
    const [token] = tokens;

    console.log('Criando vendas…');
    const today = day(0);
    await busyDay(token, today);
    const busy = [1, 2].map(day);
    for (const dayId of busy) await busyDay(token, dayId);
    const quiet = Array.from({ length: 36 }, (_, i) => day(i + 3));
    for (const dayId of quiet) {
      await push('enviar dia pequeno', token, [open(dayId), ...[1, 2, 3].map(() => sale(dayId))]);
    }
    await repeat(30, () => push('enviar 1 venda', token, [sale(today)]));

    // First load of a new computer: every page, for each one.
    for (const fresh of tokens.slice(1)) {
      for (let since = 0, page = 1, more = true; more; page += 1) {
        const label = page === 1 ? 'primeira carga, 1ª página' : 'primeira carga, outras páginas';
        const answer = await call(label, 'GET', `/api/sync/pull?since=${since}&pending=0`, {
          token: fresh,
        });
        since = answer.cursor;
        more = answer.hasMore;
        if (!more) {
          await repeat(5, () =>
            call('perguntar se há novidade', 'GET', `/api/sync/pull?since=${since}&pending=0`, {
              token: fresh,
            }),
          );
        }
      }
    }

    // Days forgotten open have no summary: the month computes them in lots.
    const month = day(0).slice(4, 11);
    const before = new Date(`${month}-15T12:00:00Z`);
    before.setUTCMonth(before.getUTCMonth() - 1);
    const lastMonth = before.toISOString().slice(0, 7);
    const askMonth = (label, key) => call(label, 'GET', `/api/admin/month?month=${key}`);
    const lots = async (key) => {
      let answer;
      do answer = await askMonth('mês: recalcular até 5 dias', key);
      while (answer.preparing > 0);
    };
    await lots(lastMonth);
    await lots(month);

    const preview = {
      countedCashCents: closing.countedCashCents,
      cardMachineTotals: closing.cardMachineTotals,
      pixCheckedCents: closing.pixCheckedCents,
    };
    await repeat(15, () =>
      call('prévia do fechamento (300 vendas)', 'POST', `/api/days/${today}/preview`, {
        body: preview,
      }),
    );
    await repeat(15, () => call('painel: hoje (300 vendas)', 'GET', '/api/admin/today'));
    await repeat(15, () =>
      call('painel: página de vendas', 'GET', `/api/admin/days/${today}/sales`),
    );
    for (const dayId of [today, ...busy]) await close('fechar o dia (300 vendas)', dayId);
    for (const dayId of quiet) await close('fechar o dia (3 vendas)', dayId);
    for (const dayId of busy) {
      await repeat(4, () => push('venda após o fechamento', token, [sale(dayId)]));
    }
    await repeat(30, () => askMonth('relatório do mês', lastMonth));
    await repeat(10, () => askMonth('relatório do mês', month));
    await pause(10_000); // the last events
  } finally {
    tail.close();
  }

  const rows = {};
  for (const [label, count] of sent) {
    const samples = tail.samples.filter((sample) => sample.label === label);
    rows[label] =
      samples.length === 0
        ? { enviados: count }
        : { enviados: count, ...summarizeSamples(samples) };
  }
  console.table(rows);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then(
    () => process.exit(0),
    (error) => {
      console.error(error instanceof Error ? error.message : error);
      process.exit(1);
    },
  );
}
