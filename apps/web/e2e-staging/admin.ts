// The person in charge, as the staging test needs them: straight to the API.
// The password comes from the environment, stays in memory and is never printed.
import type { TodayResponse } from '@charity-bazaar-pos/api/routes/admin';
import type { SaleBundle } from '@charity-bazaar-pos/domain/sync';
import type { PriceTier } from '@charity-bazaar-pos/domain/types';
import { parseStaging } from '../../api/scripts/measure-cpu.mjs';

function stagingAddress(): string {
  const address = process.env.STAGING_URL;
  if (!address) {
    throw new Error(
      'Set STAGING_URL to the staging address, e.g. https://<your-worker>.workers.dev',
    );
  }
  return address;
}

/** `parseStaging` refuses any address that is not the staging one. */
export const STAGING: string = parseStaging(stagingAddress());
// Cloudflare refuses the default names of some programs (error 1010).
const HEADERS = { 'User-Agent': 'caixa-bazar-staging-test/1.0', Origin: STAGING };

export async function environmentOf(address: string): Promise<string> {
  const response = await fetch(`${address}/api/health`, { headers: HEADERS });
  return ((await response.json()) as { environment: string }).environment;
}

export class Admin {
  private readonly cookie: string;

  private constructor(cookie: string) {
    this.cookie = cookie;
  }

  static async login(): Promise<Admin> {
    const password = process.env.STAGING_ADMIN_PASSWORD;
    if (!password) {
      throw new Error(
        'Falta a senha do painel do staging. No terminal, defina STAGING_ADMIN_PASSWORD (docs/pt-BR/README.md, seção 4).',
      );
    }
    const response = await fetch(`${STAGING}/api/admin/login`, {
      method: 'POST',
      headers: { ...HEADERS, 'Content-Type': 'application/json' },
      body: JSON.stringify({ password }),
    });
    if (response.status === 401) {
      // Not tried again: after 5 mistakes the panel locks for up to an hour.
      throw new Error('A senha em STAGING_ADMIN_PASSWORD não é a do painel do staging.');
    }
    if (!response.ok) throw new Error(`Entrar no painel do staging: ${response.status}`);
    return new Admin((response.headers.get('Set-Cookie') ?? '').split(';')[0] ?? '');
  }

  async call<T>(method: 'GET' | 'POST', path: string): Promise<T> {
    const response = await fetch(`${STAGING}/api/admin${path}`, {
      method,
      headers: { ...HEADERS, Cookie: this.cookie },
    });
    if (!response.ok) throw new Error(`${method} ${path}: ${response.status}`);
    return (await response.json()) as T;
  }

  async pairingCode(): Promise<string> {
    return (await this.call<{ code: string }>('POST', '/pairing-codes')).code;
  }

  today(): Promise<TodayResponse> {
    return this.call('GET', '/today');
  }

  async tiers(): Promise<PriceTier[]> {
    return (await this.call<{ tiers: PriceTier[] }>('GET', '/tiers')).tiers;
  }

  /** Few sales: they fit in the first page. */
  async salesOf(dayId: string): Promise<SaleBundle[]> {
    return (await this.call<{ sales: SaleBundle[] }>('GET', `/days/${dayId}/sales`)).sales;
  }

  async logout(): Promise<void> {
    await this.call('POST', '/logout');
  }
}

/** What the test must leave as it found. */
export async function pictureOf(admin: Admin): Promise<string> {
  const today = await admin.today();
  return JSON.stringify({
    tiers: (await admin.tiers()).map((tier) => [tier.code, tier.priceCents, tier.active]),
    computers: today.terminals.map((terminal) => terminal.terminalId).sort(),
    days: [today.today, ...today.forgotten].flatMap((entry) => (entry ? [entry.day.id] : [])),
  });
}
