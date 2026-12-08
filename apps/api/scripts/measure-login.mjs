#!/usr/bin/env node
// How much processor time the admin login takes on the real local runtime
// (workerd, started by `wrangler dev`).
//
//   node scripts/measure-login.mjs [iterations...]
//
// The free plan stops a request at 10 ms of CPU (error 1102). The local runtime
// does not enforce it (not even with `limits.cpu_ms`), so this reads the V8
// profiler of the Worker around each request and compares it with the budget.
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ITERATIONS, hashAdminPassword, passwordSql } from './set-admin-password.mjs';

const PORT = 8790;
const INSPECTOR_PORT = 9330;
const BUDGET_MS = 10;
const WARM_UP = 20;
const SAMPLES = 60;
const PASSWORD = 'senha-so-da-medicao';
const NEW_PASSWORD = 'outra-senha-da-medicao';
const address = `http://localhost:${PORT}`;
const cwd = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const numbers = process.argv.slice(2).map(Number).filter(Number.isInteger);
const cases = numbers.length > 0 ? numbers : [ITERATIONS];

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function wrangler(args) {
  execFileSync('pnpm', ['exec', 'wrangler', ...args], { cwd, stdio: 'ignore' });
}

/** The V8 profiler of the Worker, through the inspector of `wrangler dev`. */
async function openProfiler() {
  const targets = await (await fetch(`http://127.0.0.1:${INSPECTOR_PORT}/json`)).json();
  // Wrangler only lets local pages in, and Node says where it comes from only if told to.
  const socket = new WebSocket(targets[0].webSocketDebuggerUrl, {
    headers: { Origin: 'http://localhost' },
  });
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', () => reject(new Error('Sem acesso ao perfilador.')), {
      once: true,
    });
  });
  const waiting = new Map();
  socket.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    waiting.get(message.id)?.(message);
    waiting.delete(message.id);
  });
  let last = 0;
  const command = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = (last += 1);
      waiting.set(id, (message) =>
        message.error ? reject(new Error(message.error.message)) : resolve(message.result),
      );
      socket.send(JSON.stringify({ id, method, params }));
    });
  await command('Profiler.enable');
  await command('Profiler.setSamplingInterval', { interval: 100 });
  return {
    /** Processor time of the Worker while `work` runs, in milliseconds. */
    async cpuMs(work) {
      await command('Profiler.start');
      await work();
      const { profile } = await command('Profiler.stop');
      const names = new Map(profile.nodes.map((node) => [node.id, node.callFrame.functionName]));
      let busy = 0;
      profile.samples.forEach((id, index) => {
        // samples[i] lasts until the next one: timeDeltas[i + 1].
        if (names.get(id) !== '(idle)') busy += profile.timeDeltas[index + 1] ?? 0;
      });
      return busy / 1000;
    },
    close: () => socket.close(),
  };
}

async function measure(profiler, send) {
  for (let i = 0; i < WARM_UP; i += 1) await send(i);
  const samples = [];
  for (let i = 0; i < SAMPLES; i += 1) samples.push(await profiler.cpuMs(() => send(WARM_UP + i)));
  samples.sort((a, b) => a - b);
  const at = (share) => samples[Math.min(SAMPLES - 1, Math.floor(SAMPLES * share))].toFixed(1);
  const over = samples.filter((value) => value > BUDGET_MS).length;
  return { mediana: at(0.5), p95: at(0.95), maior: at(1), [`acima de ${BUDGET_MS} ms`]: over };
}

async function post(route, body, cookie) {
  const response = await fetch(`${address}${route}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
    body: JSON.stringify(body),
  });
  const text = await response.text();
  if (response.status !== 200) throw new Error(`${route}: ${response.status} ${text}`);
  return response;
}

async function run(iterations) {
  const folder = mkdtempSync(path.join(tmpdir(), 'caixa-cpu-'));
  const persist = ['--persist-to', folder];
  let server;
  try {
    wrangler(['d1', 'migrations', 'apply', 'DB', '--local', ...persist]);
    const sql = passwordSql(hashAdminPassword(PASSWORD, undefined, iterations));
    wrangler(['d1', 'execute', 'DB', '--local', ...persist, '--yes', '--command', sql]);
    server = spawn(
      'pnpm',
      [
        ...['exec', 'wrangler', 'dev', '--port', String(PORT)],
        ...['--inspector-port', String(INSPECTOR_PORT), ...persist],
      ],
      { cwd, stdio: 'ignore', detached: true },
    );
    for (let tries = 0; ; tries += 1) {
      const up = await fetch(`${address}/api/health`).catch(() => null);
      if (up?.ok) break;
      if (tries > 120) throw new Error('O servidor local não respondeu.');
      await pause(500);
    }
    const profiler = await openProfiler();
    const rows = {};
    // A published Worker that nobody used for a while starts cold: its code is slower at first.
    const cold = await profiler.cpuMs(() => post('/api/admin/login', { password: PASSWORD }));
    rows['primeira entrada, servidor frio'] = { mediana: cold.toFixed(1) };
    rows['sem senha (/api/health)'] = await measure(profiler, () =>
      fetch(`${address}/api/health`).then((response) => response.text()),
    );
    let cookie = '';
    rows[`entrar (${iterations})`] = await measure(profiler, async () => {
      const response = await post('/api/admin/login', { password: PASSWORD });
      cookie = (response.headers.get('Set-Cookie') ?? '').split(';')[0];
    });
    if (iterations === ITERATIONS) {
      // The new password is always stored with the current number of iterations.
      const pair = [PASSWORD, NEW_PASSWORD];
      rows['trocar a senha'] = await measure(profiler, (i) =>
        post('/api/admin/password', { newPassword: pair[i % 2] }, cookie),
      );
    }
    profiler.close();
    console.table(rows);
  } finally {
    if (server) process.kill(-server.pid, 'SIGTERM');
    await pause(1500);
    rmSync(folder, { recursive: true, force: true });
  }
}

for (const iterations of cases) await run(iterations);
