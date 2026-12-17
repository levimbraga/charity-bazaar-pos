// The scripts used by who publishes: they must refuse to start half-configured,
// and the check of a published address must notice what is wrong.
import { readFileSync } from 'node:fs';
import { PUSH_MAX_OPS } from '@charity-bazaar-pos/domain/sync';
import { describe, expect, it } from 'vitest';
import {
  PUSH_OPS,
  confirmsHeavyRun,
  parseStaging,
  summarizeSamples,
  takeObjects,
} from '../scripts/measure-cpu.mjs';
import { databaseId, parseTarget } from '../scripts/publish.mjs';
import { parseAddress, smoke } from '../scripts/smoke.mjs';

const config = readFileSync(new URL('../wrangler.example.jsonc', import.meta.url), 'utf8');
const localConfig = readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8');

/** JSONC to an object: no comment holds code here, and no string holds `//`. */
function parseJsonc(text: string): Record<string, unknown> {
  const json = text
    .split('\n')
    .filter((line) => !line.trim().startsWith('//'))
    .join('\n')
    .replace(/\s+\/\/.*$/gm, '')
    .replace(/,(\s*[}\]])/g, '$1');
  return JSON.parse(json) as Record<string, unknown>;
}
const ID = '3f2b8c1e-5a6d-4c7b-9e0f-1a2b3c4d5e6f';

describe('publish script', () => {
  it('only knows the two published environments', () => {
    expect(parseTarget(['staging'])).toBe('staging');
    expect(parseTarget(['production'])).toBe('production');
    for (const wrong of [[], ['local'], ['staging', 'production']]) {
      expect(() => parseTarget(wrong)).toThrow('pnpm deploy:staging');
    }
  });

  it('reads the database id of the right environment and refuses an empty one', () => {
    const fill = (name: string, id: string) =>
      config.replace(
        new RegExp(`("database_name": "${name}",\\s*"database_id": ")[^"]*`),
        `$1${id}`,
      );
    const staging = fill('caixa-bazar-staging', ID);
    expect(databaseId(staging, 'staging')).toBe(ID);
    expect(databaseId(fill('caixa-bazar-production', ID), 'production')).toBe(ID);
    expect(() => databaseId(fill('caixa-bazar-production', 'PREENCHER'), 'production')).toThrow(
      'Falta o número do banco',
    );
    expect(() =>
      databaseId(
        fill('caixa-bazar-production', '00000000-0000-0000-0000-000000000000'),
        'production',
      ),
    ).toThrow('Falta o número do banco');
  });

  it('the template has the same local environment as wrangler.jsonc, and no real ids', () => {
    const { env, ...local } = parseJsonc(config);
    expect(local).toEqual(parseJsonc(localConfig));
    expect(JSON.stringify(env)).not.toMatch(
      /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i,
    );
    expect(parseJsonc(localConfig)).not.toHaveProperty('env');
  });

  it('production is the Worker "caixa" with the database caixa-bazar-production', () => {
    const env = parseJsonc(config).env as Record<
      string,
      { name: string; d1_databases: { database_name: string }[] }
    >;
    expect(env.production?.name).toBe('caixa');
    expect(env.production?.d1_databases[0]?.database_name).toBe('caixa-bazar-production');
    expect(env.staging?.name).toBe('caixa-bazar-staging');
    expect(env.staging?.d1_databases[0]?.database_name).toBe('caixa-bazar-staging');
  });

  it('the published environments never have the test helpers', () => {
    const published = config.slice(config.indexOf('"env"'));
    expect(published.match(/"ALLOW_TEST_RESET": "[^"]*"/g)).toEqual([
      '"ALLOW_TEST_RESET": "0"',
      '"ALLOW_TEST_RESET": "0"',
    ]);
  });
});

describe('smoke check', () => {
  const page = () =>
    new Response('<meta http-equiv="Content-Security-Policy"><div id="root"></div>', {
      headers: { 'X-Frame-Options': 'DENY' },
    });
  const json = (body: unknown, status = 200) => Response.json(body, { status });
  const good = (path: string): Response => {
    if (path === '/api/health') {
      return json({ ok: true, environment: 'staging', serverTime: new Date().toISOString() });
    }
    if (path === '/api/test/reset') return json({ error: 'not_found' }, 404);
    if (path.startsWith('/api/')) return json({ error: 'unauthorized' }, 401);
    return page();
  };
  const problems = async (answer: (path: string) => Response) => {
    const request = ((url: string) =>
      Promise.resolve(answer(new URL(url).pathname))) as typeof fetch;
    const results = await smoke('https://caixa.example', request);
    return results.filter((result) => result.problem).map((result) => result.problem);
  };

  it('accepts only a https address (or this computer)', () => {
    expect(parseAddress('http://localhost:8788/x')).toEqual({
      origin: 'http://localhost:8788',
      local: true,
    });
    expect(() => parseAddress('http://caixa.example')).toThrow('https');
    expect(() => parseAddress(undefined)).toThrow('pnpm smoke');
  });

  it('finds nothing wrong in a healthy address', async () => {
    expect(await problems(good)).toEqual([]);
  });

  it('notices test helpers, an open panel, a missing password and lack of processing time', async () => {
    const but = (path: string, response: () => Response) =>
      problems((asked) => (asked === path ? response() : good(asked)));
    expect(await but('/api/test/reset', () => json({ ok: true }))).toEqual([
      'respondeu 200, esperado 404',
    ]);
    expect(await but('/api/admin/settings', () => json({}))).toEqual([
      'respondeu 200, esperado 401',
    ]);
    expect(
      await but('/api/admin/login', () => json({ error: 'admin_not_configured' }, 503)),
    ).toEqual([expect.stringContaining('falta definir a senha')]);
    expect(
      await but('/api/admin/login', () => new Response('error code: 1102', { status: 503 })),
    ).toEqual([expect.stringContaining('1102')]);
  });
});

describe('measuring on staging', () => {
  it('sends the biggest push a terminal can send', () => {
    expect(PUSH_OPS).toBe(PUSH_MAX_OPS);
  });

  it('is heavy: it only starts after the person types MEDIR', () => {
    expect(confirmsHeavyRun(' MEDIR ')).toBe(true);
    for (const answer of ['', 's', 'sim', 'medir']) expect(confirmsHeavyRun(answer)).toBe(false);
  });

  it('refuses any address that is not staging: it creates sales', () => {
    expect(parseStaging('https://caixa-bazar-staging.conta.workers.dev/admin')).toBe(
      'https://caixa-bazar-staging.conta.workers.dev',
    );
    for (const wrong of [
      undefined,
      'https://caixa.conta.workers.dev',
      'http://caixa-bazar-staging.conta.workers.dev',
    ]) {
      expect(() => parseStaging(wrong)).toThrow('staging');
    }
  });

  it('reads whole events out of a stream cut anywhere', () => {
    const first = { cpuTime: 3, logs: ['a } in a "text"'] };
    const text = `${JSON.stringify(first, null, 2)}\n{"cpuTime": 4}\n{"cpu`;
    expect(takeObjects(text)).toEqual({ objects: [first, { cpuTime: 4 }], rest: '\n{"cpu' });
    expect(takeObjects('\n{"cpuTime": 5}').objects).toEqual([{ cpuTime: 5 }]);
  });

  it('counts what went over the limit and what failed', () => {
    const samples = [1, 2, 3, 12].map((cpu) => ({ cpu, outcome: cpu > 10 ? 'exceededCpu' : 'ok' }));
    expect(summarizeSamples(samples)).toMatchObject({
      pedidos: 4,
      mediana: 3,
      maior: 12,
      'acima de 10 ms': 1,
      erros: 1,
    });
  });
});
