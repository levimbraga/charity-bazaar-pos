// The admin panel: session, limits, tiers, terminals, settings, reports, backup.
import { summarizeDay } from '@charity-bazaar-pos/domain/closing';
import {
  PIN_SALT,
  PUSH_MAX_OPS,
  recordsFromBundle,
  type PullResponse,
  type SaleBundle,
  type SyncOp,
} from '@charity-bazaar-pos/domain/sync';
import type { CashDay, CashMovement } from '@charity-bazaar-pos/domain/types';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  PBKDF2_ITERATIONS,
  hashPassword,
  randomDigits,
  randomToken,
  sha256Hex,
  verifyPassword,
} from '../src/crypto';
import { addressKey } from '../src/limits';
import type { D1Like } from '../src/d1';
import {
  ADMIN_PASSWORD,
  CLOSING,
  DAY,
  T0,
  cancelOp,
  cookieFrom,
  makeApi,
  movementOp,
  openOp,
  saleOp,
  type Api,
} from './harness';

const MINUTE = 60_000;
const STAGING = { ENVIRONMENT: 'staging', ALLOW_TEST_RESET: undefined };
const ORIGIN = { Origin: 'https://caixa.test' };

export function adminSuite(getDb: () => D1Like): void {
  let api: Api;
  beforeEach(async () => {
    api = makeApi(getDb());
    await api.reset();
  });

  describe('passwords and tokens', () => {
    it('hashes with PBKDF2 and a random salt, and verifies', async () => {
      const first = await hashPassword('uma senha comprida');
      const second = await hashPassword('uma senha comprida');
      expect(first).toMatch(
        new RegExp(`^pbkdf2-sha256\\$${PBKDF2_ITERATIONS}\\$[\\w-]{22}\\$[\\w-]{43}$`),
      );
      expect(first).not.toBe(second);
      expect(await verifyPassword('uma senha comprida', first)).toBe(true);
      expect(await verifyPassword('uma senha comprids', first)).toBe(false);
      expect(await verifyPassword('', first)).toBe(false);
    });

    it('refuses a stored hash that is malformed or too weak', async () => {
      const weak = await hashPassword('abc', 1000);
      expect(await verifyPassword('abc', weak)).toBe(false);
      expect(await verifyPassword('abc', weak, 1000)).toBe(true);
      for (const bad of [
        '',
        'abc',
        'pbkdf2-sha256$x$y$z',
        'md5$100000$aaaa$bbbb',
        'pbkdf2-sha256$100000$$',
      ]) {
        expect(await verifyPassword('abc', bad)).toBe(false);
      }
    });

    it('makes tokens and codes that do not repeat', async () => {
      const tokens = new Set(Array.from({ length: 50 }, () => randomToken()));
      expect(tokens.size).toBe(50);
      expect([...tokens].every((token) => /^[\w-]{43}$/.test(token))).toBe(true);
      const codes = Array.from({ length: 200 }, () => randomDigits(6));
      expect(codes.every((code) => /^\d{6}$/.test(code))).toBe(true);
      expect(new Set(codes).size).toBeGreaterThan(190);
      expect(await sha256Hex('abc')).toBe(
        'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
      );
    });
  });

  describe('session', () => {
    it('logs in with the right password only, and the session ends', async () => {
      const wrong = await api.call('POST', '/api/admin/login', {
        body: { password: 'errada-errada' },
      });
      expect(wrong.status).toBe(401);
      expect(wrong.body).toMatchObject({ error: 'wrong_password', attemptsLeft: 4 });
      expect(wrong.headers.get('Set-Cookie')).toBeNull();

      const cookie = await api.login();
      expect((await api.call('GET', '/api/admin/me', { cookie })).status).toBe(200);
      api.advance(11 * 60 * MINUTE);
      expect((await api.call('GET', '/api/admin/me', { cookie })).status).toBe(200);
      api.advance(2 * 60 * MINUTE);
      expect((await api.call('GET', '/api/admin/me', { cookie })).status).toBe(401);
    });

    it('logging out ends the session on the server', async () => {
      const cookie = await api.login();
      const out = await api.call('POST', '/api/admin/logout', { cookie });
      expect(out.status).toBe(200);
      expect(out.headers.get('Set-Cookie')).toContain('Max-Age=0');
      expect((await api.call('GET', '/api/admin/me', { cookie })).status).toBe(401);
    });

    it('stops answering after 5 wrong passwords from one address, for an hour', async () => {
      const attempt = (password: string, ip = '10.0.0.9') =>
        api.call('POST', '/api/admin/login', {
          body: { password },
          headers: { 'CF-Connecting-IP': ip },
        });
      for (let i = 0; i < 5; i += 1) {
        const result = await attempt('errada-errada');
        expect(result.status).toBe(401);
        expect(result.body.attemptsLeft).toBe(4 - i);
      }
      // even the right password is refused now
      const blocked = await attempt(ADMIN_PASSWORD);
      expect(blocked.status).toBe(429);
      expect(blocked.body.waitMinutes).toBe(60);
      // another address is not affected
      expect((await attempt(ADMIN_PASSWORD, '10.0.0.10')).status).toBe(200);
      api.advance(59 * MINUTE);
      expect((await attempt(ADMIN_PASSWORD)).body.waitMinutes).toBe(1);
      api.advance(2 * MINUTE);
      expect((await attempt(ADMIN_PASSWORD)).status).toBe(200);
      const failed = await api.db
        .prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'admin.login_failed'")
        .first<{ n: number }>();
      expect(failed?.n).toBe(5);
    });

    it('locks the account after 15 wrong passwords from many addresses', async () => {
      const attempt = (password: string, ip: string) =>
        api.call('POST', '/api/admin/login', {
          body: { password },
          headers: { 'CF-Connecting-IP': ip },
        });
      for (let i = 0; i < 15; i += 1) {
        expect((await attempt('errada-errada', `10.0.1.${i}`)).status).toBe(401);
      }
      expect((await attempt(ADMIN_PASSWORD, '10.0.2.1')).status).toBe(429);
      api.advance(61 * MINUTE);
      expect((await attempt(ADMIN_PASSWORD, '10.0.2.1')).status).toBe(200);
    });

    it('wrong passwords sent all at once do not pass the limit', async () => {
      const results = await Promise.all(
        Array.from({ length: 20 }, () =>
          api.call('POST', '/api/admin/login', {
            body: { password: 'errada-errada' },
            headers: { 'CF-Connecting-IP': '10.0.0.9' },
          }),
        ),
      );
      const statuses = results.map((result) => result.status);
      expect(statuses.filter((status) => status === 401)).toHaveLength(5);
      expect(statuses.filter((status) => status === 429)).toHaveLength(15);
    });

    it('counts the whole /64 of an IPv6 connection as one address', async () => {
      expect(addressKey('203.0.113.7')).toBe('203.0.113.7');
      expect(addressKey('::ffff:203.0.113.7')).toBe('203.0.113.7');
      expect(addressKey('2001:0db8:0:1:aaaa:bbbb:cccc:dddd')).toBe('2001:db8:0:1::/64');
      expect(addressKey('2001:db8:0:1::5')).toBe('2001:db8:0:1::/64');
      expect(addressKey('2001:db8::5')).toBe('2001:db8:0:0::/64');
      expect(addressKey('::1')).toBe('0:0:0:0::/64');
      for (let i = 1; i <= 5; i += 1) {
        await api.call('POST', '/api/admin/login', {
          body: { password: 'errada-errada' },
          headers: { 'CF-Connecting-IP': `2001:db8:0:1::${i}` },
        });
      }
      const result = await api.call('POST', '/api/admin/login', {
        body: { password: ADMIN_PASSWORD },
        headers: { 'CF-Connecting-IP': '2001:db8:0:1::99' },
      });
      expect(result.status).toBe(429);
    });

    it('a successful login clears the wrong attempts of that address', async () => {
      const attempt = (password: string) =>
        api.call('POST', '/api/admin/login', {
          body: { password },
          headers: { 'CF-Connecting-IP': '10.0.0.9' },
        });
      for (let i = 0; i < 4; i += 1) await attempt('errada-errada');
      expect((await attempt(ADMIN_PASSWORD)).status).toBe(200);
      for (let i = 0; i < 4; i += 1) expect((await attempt('errada-errada')).status).toBe(401);
      expect((await attempt(ADMIN_PASSWORD)).status).toBe(200);
    });

    it('says so when no password was ever set', async () => {
      await api.db.prepare("DELETE FROM settings WHERE key = 'admin_password'").run();
      const result = await api.call('POST', '/api/admin/login', {
        body: { password: ADMIN_PASSWORD },
      });
      expect(result.status).toBe(503);
      expect(result.body.error).toBe('admin_not_configured');
    });

    it('published: the cookie is __Host-, HttpOnly, Secure, SameSite=Strict, and the origin is checked', async () => {
      const noOrigin = await api.call('POST', '/api/admin/login', {
        body: { password: ADMIN_PASSWORD },
        env: STAGING,
      });
      expect(noOrigin.status).toBe(403);
      const foreign = await api.call('POST', '/api/admin/login', {
        body: { password: ADMIN_PASSWORD },
        env: STAGING,
        headers: { Origin: 'https://evil.example' },
      });
      expect(foreign.status).toBe(403);

      const ok = await api.call('POST', '/api/admin/login', {
        body: { password: ADMIN_PASSWORD },
        env: STAGING,
        headers: ORIGIN,
      });
      expect(ok.status).toBe(200);
      const setCookie = ok.headers.get('Set-Cookie') ?? '';
      expect(setCookie).toMatch(/^__Host-caixa_admin=[\w-]{43};/);
      expect(setCookie).toContain('HttpOnly');
      expect(setCookie).toContain('Secure');
      expect(setCookie).toContain('SameSite=Strict');
      expect(setCookie).toContain('Path=/');
      expect(setCookie).toContain('Max-Age=43200');
      expect(setCookie).not.toContain('Domain');
      // the token is not in the body
      expect(JSON.stringify(ok.body)).not.toContain(setCookie.slice(19, 40));

      const cookie = cookieFrom(ok);
      expect((await api.call('GET', '/api/admin/tiers', { cookie, env: STAGING })).status).toBe(
        200,
      );
      const body = { priceCents: 4000, colorKey: 'teal' };
      expect(
        (await api.call('POST', '/api/admin/tiers', { cookie, env: STAGING, body })).status,
      ).toBe(403);
      expect(
        (
          await api.call('POST', '/api/admin/tiers', {
            cookie,
            env: STAGING,
            body,
            headers: { Origin: 'https://evil.example' },
          })
        ).status,
      ).toBe(403);
      expect(
        (
          await api.call('POST', '/api/admin/tiers', {
            cookie,
            env: STAGING,
            body,
            headers: ORIGIN,
          })
        ).status,
      ).toBe(201);
      // the local cookie name is not accepted when published
      expect(
        (
          await api.call('GET', '/api/admin/me', {
            cookie: cookie.replace('__Host-', ''),
            env: STAGING,
          })
        ).status,
      ).toBe(401);
    });

    it('published: the test helpers do not exist', async () => {
      const reset = await api.call('POST', '/api/test/reset', { body: {}, env: STAGING });
      expect(reset.status).toBe(404);
      expect(
        (
          await api.call('POST', '/api/test/reset', {
            body: {},
            env: { ENVIRONMENT: 'production' },
          })
        ).status,
      ).toBe(404);
      expect(
        (
          await api.call('POST', '/api/test/reset', {
            body: {},
            env: { ALLOW_TEST_RESET: undefined },
          })
        ).status,
      ).toBe(404);
      const health = await api.call('GET', '/api/health', {
        env: STAGING,
        headers: { 'x-test-now': '2030-01-01T00:00:00.000Z' },
      });
      expect(health.body).toEqual({ ok: true, serverTime: T0, environment: 'staging' });
      // locally the header moves the clock (the e2e tests use a fixed date)
      const local = await api.call('GET', '/api/health', {
        headers: { 'x-test-now': '2030-01-01T00:00:00.000Z' },
      });
      expect(local.body.serverTime).toBe('2030-01-01T00:00:00.000Z');
      // the admin password survived the refused resets
      expect(
        (await api.call('POST', '/api/admin/login', { body: { password: ADMIN_PASSWORD } })).status,
      ).toBe(200);
    });

    it('changes the password and ends the other sessions', async () => {
      const mine = await api.login();
      const other = cookieFrom(
        await api.call('POST', '/api/admin/login', { body: { password: ADMIN_PASSWORD } }),
      );
      const change = (newPassword: string) =>
        api.call('POST', '/api/admin/password', { cookie: mine, body: { newPassword } });
      expect((await change('curta')).status).toBe(400);
      expect((await change('nova-senha-bem-grande')).status).toBe(200);
      expect((await api.call('GET', '/api/admin/me', { cookie: mine })).status).toBe(200);
      expect((await api.call('GET', '/api/admin/me', { cookie: other })).status).toBe(401);
      expect(
        (await api.call('POST', '/api/admin/login', { body: { password: ADMIN_PASSWORD } })).status,
      ).toBe(401);
      expect(
        (
          await api.call('POST', '/api/admin/login', {
            body: { password: 'nova-senha-bem-grande' },
          })
        ).status,
      ).toBe(200);
      const stored = await api.db
        .prepare("SELECT value FROM settings WHERE key = 'admin_password'")
        .first<{ value: string }>();
      expect(stored?.value).toMatch(/^pbkdf2-sha256\$10000\$/);
      expect(stored?.value).not.toContain('nova-senha');
    });

    it('a new password needs the current one typed in the last minute', async () => {
      const cookie = await api.login();
      api.advance(2 * MINUTE);
      const body = { newPassword: 'nova-senha-bem-grande' };
      const stale = await api.call('POST', '/api/admin/password', { cookie, body });
      expect(stale.status).toBe(403);
      expect(stale.body.error).toBe('login_again');
      const again = cookieFrom(
        await api.call('POST', '/api/admin/login', { body: { password: ADMIN_PASSWORD } }),
      );
      expect((await api.call('POST', '/api/admin/password', { cookie: again, body })).status).toBe(
        200,
      );
      expect((await api.call('GET', '/api/admin/me', { cookie })).status).toBe(401);
    });
  });

  describe('price tiers', () => {
    it('starts with the five official tiers', async () => {
      const cookie = await api.login();
      const { body } = await api.call('GET', '/api/admin/tiers', { cookie });
      expect(
        body.tiers.map(
          (t: {
            code: string;
            priceCents: number;
            colorKey: string;
            label: string;
            isExample: boolean;
            active: boolean;
          }) => [t.code, t.priceCents, t.colorKey, t.label, t.isExample, t.active],
        ),
      ).toEqual([
        ['BZ001', 500, 'blue', 'R$ 5', false, true],
        ['BZ002', 1000, 'red', 'R$ 10', false, true],
        ['BZ003', 1500, 'green', 'R$ 15', false, true],
        ['BZ004', 2000, 'purple', 'R$ 20', false, true],
        ['BZ005', 3000, 'orange', 'R$ 30', false, true],
      ]);
    });

    it('creates the next code and never reuses one, even of a tier switched off', async () => {
      const cookie = await api.login();
      const create = (body: object) => api.call('POST', '/api/admin/tiers', { cookie, body });
      const sixth = await create({ priceCents: 4000, colorKey: 'teal' });
      expect(sixth.status).toBe(201);
      expect(sixth.body.tier).toMatchObject({
        id: 'tier-bz006',
        code: 'BZ006',
        label: 'R$ 40',
        priceCents: 4000,
        sortOrder: 6,
      });
      const off = await api.call('PATCH', '/api/admin/tiers/tier-bz006', {
        cookie,
        body: { active: false },
      });
      expect(off.body.tier.active).toBe(false);
      const seventh = await create({ priceCents: 250, label: 'Miudezas', colorKey: 'pink' });
      expect(seventh.body.tier).toMatchObject({
        code: 'BZ007',
        label: 'Miudezas',
        priceCents: 250,
      });

      expect((await create({ priceCents: 0, colorKey: 'teal' })).status).toBe(400);
      expect((await create({ priceCents: 10.5, colorKey: 'teal' })).status).toBe(400);
      expect((await create({ priceCents: 1000, colorKey: 'rainbow' })).status).toBe(400);
      expect((await create({ priceCents: 1000 })).status).toBe(400);
    });

    it('changes price, label and colour but never the code, and logs who changed what', async () => {
      const cookie = await api.login();
      const patch = (id: string, body: object) =>
        api.call('PATCH', `/api/admin/tiers/${id}`, { cookie, body });
      const repriced = await patch('tier-bz001', { priceCents: 600, code: 'BZ999' });
      expect(repriced.body.tier).toMatchObject({ code: 'BZ001', priceCents: 600, label: 'R$ 6' });
      const named = await patch('tier-bz001', { label: 'Camisetas' });
      expect(named.body.tier).toMatchObject({ label: 'Camisetas', priceCents: 600 });
      // a written label survives a price change
      expect((await patch('tier-bz001', { priceCents: 700 })).body.tier.label).toBe('Camisetas');
      expect((await patch('tier-bz001', { priceCents: -5 })).status).toBe(400);
      expect((await patch('tier-nope', { priceCents: 700 })).status).toBe(404);
      const log = await api.db
        .prepare("SELECT detail FROM audit_log WHERE action = 'tier.updated' ORDER BY id")
        .all<{ detail: string }>();
      expect(log.results).toHaveLength(3);
      expect(JSON.parse(log.results[0]?.detail ?? '{}')).toMatchObject({
        code: 'BZ001',
        priceCents: { from: 500, to: 600 },
      });
    });
  });

  describe('terminals and settings', () => {
    it('lists, renames and switches terminals off; a code is never given twice', async () => {
      const cookie = await api.login();
      const a = await api.pair('Caixa 1');
      await api.pair('Caixa 2');
      const renamed = await api.call('PATCH', `/api/admin/terminals/${a.terminal.id}`, {
        cookie,
        body: { name: '  Caixa   da frente ' },
      });
      expect(renamed.body.terminal).toMatchObject({
        name: 'Caixa da frente',
        shortCode: 'A',
        active: true,
      });
      await api.call('PATCH', `/api/admin/terminals/${a.terminal.id}`, {
        cookie,
        body: { active: false },
      });
      const third = await api.pair('Caixa 3');
      expect(third.terminal.shortCode).toBe('C');
      const { body } = await api.call('GET', '/api/admin/terminals', { cookie });
      expect(
        body.terminals.map((t: { shortCode: string; name: string; active: boolean }) => [
          t.shortCode,
          t.name,
          t.active,
        ]),
      ).toEqual([
        ['A', 'Caixa da frente', false],
        ['B', 'Caixa 2', true],
        ['C', 'Caixa 3', true],
      ]);
      expect(JSON.stringify(body)).not.toMatch(/token/i);
      // removed is removed: whoever has that computer never gets in again
      const gone = body.terminals[0].id;
      const back = await api.call('PATCH', `/api/admin/terminals/${gone}`, {
        cookie,
        body: { active: true },
      });
      expect(back.status).toBe(400);
      await api.call('PATCH', `/api/admin/terminals/${gone}`, {
        cookie,
        body: { name: 'Caixa da frente' },
      });
      const still = await api.call('GET', '/api/admin/terminals', { cookie });
      expect(still.body.terminals[0].active).toBe(false);
      expect(
        (await api.call('PATCH', '/api/admin/terminals/nope', { cookie, body: { active: false } }))
          .status,
      ).toBe(404);
      // the rename reaches the other terminals
      const pulled = (await api.pull(third.token)).body;
      expect(pulled.config.terminals[0]).toMatchObject({ name: 'Caixa da frente', active: false });
    });

    it('saves the support contact and sends it to the terminals', async () => {
      const cookie = await api.login();
      const { token } = await api.pair('Caixa 1');
      const cursor = (await api.pull(token)).body.cursor;
      // Fictitious contact: the real one is only typed in the panel.
      const support = {
        name: ' Suporte ',
        whatsapp: '(11) 90000-0000',
        hours: 'sábados, das 9h às 17h',
        showCall: true,
      };
      const saved = await api.call('PUT', '/api/admin/settings', { cookie, body: { support } });
      expect(saved.status).toBe(200);
      expect(saved.body.settings.support).toEqual({ ...support, name: 'Suporte' });
      const pulled = (await api.pull(token, cursor)).body;
      expect(pulled.config.settings.support).toEqual(saved.body.settings.support);
      const broken = await api.call('PUT', '/api/admin/settings', {
        cookie,
        body: { support: { ...support, whatsapp: '9000' } },
      });
      expect(broken.status).toBe(400);
      const emptied = await api.call('PUT', '/api/admin/settings', {
        cookie,
        body: { support: { name: '', whatsapp: '', hours: '', showCall: false } },
      });
      expect(emptied.body.settings.support).toEqual({
        name: '',
        whatsapp: '',
        hours: '',
        showCall: false,
      });
    });

    it('keeps the PIN as a hash and sends the settings to the terminals', async () => {
      const cookie = await api.login();
      const { token } = await api.pair('Caixa 1');
      const cursor = (await api.pull(token)).body.cursor;
      const saved = await api.call('PUT', '/api/admin/settings', {
        cookie,
        body: {
          pin: '4321',
          storeName: '  Bazar Beneficente  ',
          contacts: { whatsapp: '(11) 90000-0000', facebook: 'Bazar', instagram: 'bazar' },
          tagWidthMm: 50,
        },
      });
      expect(saved.status).toBe(200);
      expect(saved.body.settings).toEqual({
        pinHash: await sha256Hex(`${PIN_SALT}4321`),
        storeName: 'Bazar Beneficente',
        contacts: { whatsapp: '(11) 90000-0000', facebook: 'Bazar', instagram: 'bazar' },
        tagWidthMm: 50,
        tagHeightMm: 84.9,
        // Nobody chose a support contact yet: empty, never a number written in the code.
        support: { name: '', whatsapp: '', hours: '', showCall: false },
      });
      expect((await api.pull(token, cursor)).body.config.settings).toEqual(saved.body.settings);
      expect(
        (await api.call('PUT', '/api/admin/settings', { cookie, body: { pin: '12' } })).status,
      ).toBe(400);
      const log = await api.db
        .prepare("SELECT detail FROM audit_log WHERE action = 'settings.updated'")
        .first<{ detail: string }>();
      expect(log?.detail).toBe('{"changed":["pin","storeName","contacts","tagSize"]}');
      for (const storeName of ['   ', 'x'.repeat(41)]) {
        const refused = await api.call('PUT', '/api/admin/settings', {
          cookie,
          body: { storeName },
        });
        expect(refused.status).toBe(400);
      }
      // nothing to change: nothing written, nothing sent again
      const after = (await api.pull(token, cursor)).body.cursor;
      await api.call('PUT', '/api/admin/settings', { cookie, body: {} });
      expect((await api.pull(token, after)).body.config).toBeNull();
    });
  });

  describe('reports', () => {
    async function twoMonths() {
      const cookie = await api.login();
      const { token } = await api.pair('Caixa 1');
      const days = [
        // November: R$ 100,00
        { id: 'day-2026-11-28', sales: [{ prices: [10_000], method: 'pix' as const }] },
        // December
        {
          id: 'day-2026-12-01',
          sales: [
            { prices: [1000, 1000], method: 'cash' as const },
            { prices: [3000], method: 'debit' as const },
          ],
        },
        { id: 'day-2026-12-05', sales: [{ prices: [2000], method: 'credit' as const }] },
        { id: DAY, sales: [{ prices: [500], method: 'cash' as const }] },
      ];
      for (const day of days) {
        await api.push(token, [
          openOp({ dayId: day.id }),
          ...day.sales.map((sale, index) => saleOp({ dayId: day.id, number: index + 1, ...sale })),
        ]);
      }
      await api.push(token, [movementOp('withdrawal', 1500, { dayId: 'day-2026-12-01' })]);
      const close = (id: string, countedCashCents: number | null) =>
        api.call('POST', `/api/days/${id}/close`, {
          cookie,
          body: { ...CLOSING, countedCashCents, closedBy: 'Coordenação' },
        });
      expect((await close('day-2026-11-28', 10_000)).status).toBe(200);
      expect((await close('day-2026-12-01', 10_300)).status).toBe(200);
      expect((await close('day-2026-12-05', null)).status).toBe(200);
      return { cookie, token };
    }

    it('builds the month day by day, with the previous month to compare', async () => {
      const { cookie } = await twoMonths();
      const { status, body } = await api.call('GET', '/api/admin/month?month=2026-12', { cookie });
      expect(status).toBe(200);
      expect(body.report.title).toBe('Bazar Casa Transitória — Relatório de dezembro de 2026');
      await api.call('PUT', '/api/admin/settings', {
        cookie,
        body: { storeName: 'Bazar Beneficente' },
      });
      const renamed = await api.call('GET', '/api/admin/month?month=2026-12', { cookie });
      expect(renamed.body.report.title).toBe('Bazar Beneficente — Relatório de dezembro de 2026');
      expect(
        body.report.rows.map(
          (row: {
            date: string;
            weekday: string;
            salesCount: number;
            totalCents: number;
            cashDifferenceCents: number | null;
            closed: boolean;
          }) => [
            row.date,
            row.weekday,
            row.salesCount,
            row.totalCents,
            row.cashDifferenceCents,
            row.closed,
          ],
        ),
      ).toEqual([
        // expected 100,00 + 20,00 - 15,00 = 105,00; counted 103,00
        ['01/12/2026', 'terça-feira', 2, 5000, -200, true],
        ['05/12/2026', 'sábado', 1, 2000, null, true],
        ['15/12/2026', 'terça-feira', 1, 500, null, false],
      ]);
      expect(body.report.totals).toMatchObject({
        salesCount: 4,
        itemsCount: 5,
        cashCents: 2500,
        debitCents: 3000,
        creditCents: 2000,
        pixCents: 0,
        totalCents: 7500,
        cashDifferenceCents: -200,
      });
      expect(body.report).toMatchObject({
        daysOpen: 3,
        previousMonthTotalCents: 10_000,
        changeFromPreviousPct: -25,
      });
      expect(body.report.rows[0].notes).toContain('Sangria R$ 15,00');
      expect(body.report.rows[1].notes).toContain('Gaveta não contada');
      expect(body.report.rows[2].notes).toContain('Dia ainda não fechado');
      expect(body.days).toHaveLength(3);
      expect(body.days[0].day.closedByTerminalId).toBeNull();

      const november = (await api.call('GET', '/api/admin/month?month=2026-11', { cookie })).body
        .report;
      expect(november).toMatchObject({
        daysOpen: 1,
        previousMonthTotalCents: null,
        changeFromPreviousPct: null,
      });
      expect(november.totals.totalCents).toBe(10_000);
      const empty = (await api.call('GET', '/api/admin/month?month=2027-01', { cookie })).body
        .report;
      expect(empty).toMatchObject({ daysOpen: 0, rows: [], previousMonthTotalCents: 7500 });
      expect((await api.call('GET', '/api/admin/month?month=2026-13', { cookie })).status).toBe(
        400,
      );
      expect((await api.call('GET', '/api/admin/month', { cookie })).status).toBe(400);
    });

    it('the stored summary of a closed day is the same as a fresh computation', async () => {
      const { cookie } = await twoMonths();
      const cached = (await api.call('GET', '/api/admin/month?month=2026-12', { cookie })).body;
      const stored = await api.db
        .prepare('SELECT COUNT(*) AS n FROM cash_days WHERE closing_summary IS NOT NULL')
        .first<{ n: number }>();
      expect(stored?.n).toBe(3);
      await api.db.prepare('UPDATE cash_days SET closing_summary = NULL').run();
      // computed apart from the report: the panel asks again
      expect((await api.call('GET', '/api/admin/month?month=2026-12', { cookie })).body).toEqual({
        preparing: 0,
      });
      const fresh = (await api.call('GET', '/api/admin/month?month=2026-12', { cookie })).body;
      expect(fresh.report).toEqual(cached.report);
      expect(fresh.days).toEqual(cached.days);
    });

    it('many days without a summary are computed in lots, only those days, and kept', async () => {
      const cookie = await api.login();
      const { token } = await api.pair('Caixa 1');
      const dayIds = Array.from(
        { length: 12 },
        (_, i) => `day-2026-12-${String(i + 1).padStart(2, '0')}`,
      );
      for (const [index, dayId] of dayIds.entries()) {
        await api.push(token, [openOp({ dayId }), saleOp({ dayId, number: index + 1 })]);
        // the last one was forgotten open: it has no summary until somebody asks for the month
        if (index === 11) continue;
        const closed = await api.call('POST', `/api/days/${dayId}/close`, {
          token,
          body: { ...CLOSING, countedCashCents: null },
        });
        expect(closed.status).toBe(200);
      }
      const mark = { marked: true };
      const month = async () =>
        (await api.call('GET', '/api/admin/month?month=2026-12', { cookie })).body;
      const summaryOf = async (dayId: string) =>
        (
          await api.db
            .prepare('SELECT closing_summary FROM cash_days WHERE id = ?1')
            .bind(dayId)
            .first<{ closing_summary: string | null }>()
        )?.closing_summary ?? null;

      // day 1 keeps what the closing wrote: the mark shows nobody computed it again
      const first = JSON.parse((await summaryOf(dayIds[0]!))!) as object;
      await api.db
        .prepare('UPDATE cash_days SET closing_summary = ?1 WHERE id = ?2')
        .bind(JSON.stringify({ ...first, ...mark }), dayIds[0])
        .run();
      await api.db
        .prepare("UPDATE cash_days SET closing_summary = NULL WHERE id > 'day-2026-12-01'")
        .run();
      expect(await month()).toEqual({ preparing: 6 });
      expect(await month()).toEqual({ preparing: 1 });
      expect(await month()).toEqual({ preparing: 0 });
      const ready = await month();
      expect(ready.report.totals).toMatchObject({ salesCount: 12, totalCents: 12_000 });
      expect(ready.days[0].summary).toMatchObject(mark);

      // the forgotten day was kept too; a sale that arrives erases it and the month is right again
      const forgotten = dayIds[11]!;
      expect(JSON.parse((await summaryOf(forgotten))!)).toMatchObject({ salesCount: 1 });
      await api.push(token, [saleOp({ dayId: forgotten, number: 99, prices: [500] })]);
      expect(await summaryOf(forgotten)).toBeNull();
      expect(await month()).toEqual({ preparing: 0 });
      expect((await month()).report.totals).toMatchObject({ salesCount: 13, totalCents: 12_500 });

      // and closing it replaces the summary
      await api.call('POST', `/api/days/${forgotten}/close`, {
        token,
        body: { ...CLOSING, countedCashCents: 11_000 },
      });
      expect(JSON.parse((await summaryOf(forgotten))!)).toMatchObject({
        salesCount: 2,
        cash: { expectedCents: 11_500, differenceCents: -500 },
      });
    });

    it('today is never kept: it changes with every sale', async () => {
      const cookie = await api.login();
      const { token } = await api.pair('Caixa 1');
      await api.push(token, [openOp(), saleOp()]);
      const month = (await api.call('GET', '/api/admin/month?month=2026-12', { cookie })).body;
      expect(month.report.totals.totalCents).toBe(1000);
      const next = (await api.call('GET', '/api/admin/month?month=2027-01', { cookie })).body;
      expect(next.report.previousMonthTotalCents).toBe(1000);
      const kept = await api.db
        .prepare('SELECT COUNT(*) AS n FROM cash_days WHERE closing_summary IS NOT NULL')
        .first<{ n: number }>();
      expect(kept?.n).toBe(0);
    });

    it('the database adds up exactly what the terminals add up', async () => {
      const cookie = await api.login();
      const terminals = [
        await api.pair('Caixa 1'),
        await api.pair('Caixa 2'),
        await api.pair('Caixa 3'),
      ];
      await api.push(terminals[0]!.token, [openOp()]);
      // a small generator with a fixed seed: the same day every time
      let seed = 20261215;
      const random = (max: number) => {
        seed = (seed * 1103515245 + 12345) % 2147483648;
        return seed % max;
      };
      const methods = ['cash', 'debit', 'credit', 'pix'] as const;
      const batch = (terminal: { token: string }, start: number) => {
        const ops: SyncOp[] = [];
        // at most 9 sales, 9 cancellations and 1 movement: one push
        for (let i = 0; i < 9; i += 1) {
          const prices = Array.from({ length: 1 + random(4) }, () => 500 * (1 + random(6)));
          const total = prices.reduce((sum, price) => sum + price, 0);
          const sale = saleOp({
            number: start + i,
            prices,
            method: methods[random(4)]!,
            received: total + 100 * random(20),
          });
          ops.push(sale);
          if (random(6) === 0) ops.push(cancelOp(sale.sale.id));
        }
        ops.push(movementOp(random(2) === 0 ? 'withdrawal' : 'deposit', 100 * (1 + random(30))));
        return api.push(terminal.token, ops);
      };
      for (const start of [1, 10, 19]) {
        for (const terminal of terminals) await batch(terminal, start);
      }
      const closed = await api.call('POST', `/api/days/${DAY}/close`, {
        cookie,
        body: {
          ...CLOSING,
          countedCashCents: 50_000,
          cardMachineTotals: [{ label: 'Maquininha', totalCents: 12_345 }],
          pixCheckedCents: 6789,
        },
      });
      expect(closed.status).toBe(200);

      const compare = async () => {
        let since = 0;
        const bundles: SaleBundle[] = [];
        const movements: CashMovement[] = [];
        let day: CashDay | undefined;
        for (let more = true; more;) {
          const page = (await api.pull(terminals[0]!.token, since)).body as PullResponse;
          bundles.push(...page.sales);
          movements.push(...page.movements);
          day = page.days[0] ?? day;
          since = page.cursor;
          more = page.hasMore;
        }
        const records = bundles.map(recordsFromBundle);
        const expected = summarizeDay(
          day as CashDay,
          records.map((record) => record.sale),
          records.flatMap((record) => record.payments),
          movements,
        );
        const stored = await api.db
          .prepare('SELECT closing_summary FROM cash_days WHERE id = ?1')
          .bind(DAY)
          .first<{ closing_summary: string | null }>();
        expect(JSON.parse(stored?.closing_summary ?? 'null')).toEqual(expected);
        return expected;
      };
      const atClosing = await compare();
      expect(atClosing.byTerminal).toHaveLength(3);
      expect(atClosing.late.salesCount).toBe(0);

      // late sales, cancellations and movements: the stored summary follows at once
      await batch(terminals[1]!, 100);
      const after = await compare();
      expect(after.late.salesCount).toBeGreaterThan(0);
      expect(after.late.movementsCount).toBe(1);
      expect(after.grossCents).toBeGreaterThan(atClosing.grossCents);
    });

    it('shows today, the terminals and the days forgotten open', async () => {
      const { cookie, token } = await twoMonths();
      await api.push(token, [
        openOp({ dayId: 'day-2026-12-12' }),
        saleOp({ dayId: 'day-2026-12-12', prices: [800] }),
      ]);
      const { body } = await api.call('GET', '/api/admin/today', { cookie });
      expect(body.todayId).toBe(DAY);
      expect(body.today.day).toMatchObject({ id: DAY, closedAt: null });
      expect(body.today.summary).toMatchObject({ salesCount: 1, grossCents: 500 });
      expect(
        body.forgotten.map((entry: { day: { id: string }; summary: { grossCents: number } }) => [
          entry.day.id,
          entry.summary.grossCents,
        ]),
      ).toEqual([['day-2026-12-12', 800]]);
      expect(body.terminals).toEqual([
        {
          terminalId: expect.any(String),
          name: 'Caixa 1',
          shortCode: 'A',
          lastSeenAt: T0,
          pendingCount: 0,
          leftAt: null,
          active: true,
          absent: false,
          checking: false,
        },
      ]);
      // a day with nothing yet
      api.advance(24 * 60 * MINUTE);
      expect((await api.call('GET', '/api/admin/today', { cookie })).status).toBe(401);
      const again = cookieFrom(
        await api.call('POST', '/api/admin/login', { body: { password: ADMIN_PASSWORD } }),
      );
      const tomorrow = (await api.call('GET', '/api/admin/today', { cookie: again })).body;
      expect(tomorrow.todayId).toBe('day-2026-12-16');
      expect(tomorrow.today).toBeNull();
      expect(tomorrow.forgotten).toHaveLength(2);
    });

    it('shows everything of one day', async () => {
      const { cookie } = await twoMonths();
      const { status, body } = await api.call('GET', '/api/admin/days/day-2026-12-01', { cookie });
      expect(status).toBe(200);
      expect(body.day).toMatchObject({ closedBy: 'Coordenação', countedCashCents: 10_300 });
      const page = (await api.call('GET', '/api/admin/days/day-2026-12-01/sales', { cookie })).body;
      expect(page.hasMore).toBe(false);
      expect(page.sales).toHaveLength(2);
      expect(page.sales[0].items).toHaveLength(2);
      expect(page.sales[0].payments[0]).toMatchObject({ method: 'cash', amountCents: 2000 });
      expect(body.movements).toHaveLength(1);
      expect(body.summary.cash).toMatchObject({ expectedCents: 10_500, differenceCents: -200 });
      expect((await api.call('GET', '/api/admin/days/day-2026-12-02', { cookie })).status).toBe(
        404,
      );
      expect((await api.call('GET', '/api/admin/days/nope', { cookie })).status).toBe(400);
    });

    it('the sales of a busy day come in pages, each one once', async () => {
      const cookie = await api.login();
      const { token } = await api.pair('Caixa 1');
      await api.push(token, [openOp()]);
      const sent: string[] = [];
      for (let batch = 0; batch < 13; batch += 1) {
        const ops = Array.from({ length: PUSH_MAX_OPS }, (_, index) =>
          // the same instant for many sales: the id decides the order
          saleOp({ number: batch * PUSH_MAX_OPS + index + 1, createdAt: T0 }),
        );
        sent.push(...ops.map((op) => op.sale.id));
        await api.push(token, ops);
      }
      const received: string[] = [];
      let query = '';
      for (let pages = 1; ; pages += 1) {
        const { body } = await api.call('GET', `/api/admin/days/${DAY}/sales${query}`, { cookie });
        received.push(...body.sales.map((bundle: { sale: { id: string } }) => bundle.sale.id));
        expect(body.sales.every((b: { items: unknown[] }) => b.items.length === 1)).toBe(true);
        if (!body.hasMore) {
          expect(pages).toBe(3);
          break;
        }
        const last = body.sales.at(-1).sale;
        query = `?afterAt=${last.createdAt}&afterId=${last.id}`;
      }
      expect(received).toHaveLength(13 * PUSH_MAX_OPS);
      expect(new Set(received)).toEqual(new Set(sent));
    });

    it('the backup has every day and no secret', async () => {
      const { cookie, token } = await twoMonths();
      await api.call('PUT', '/api/admin/settings', { cookie, body: { pin: '4321' } });
      const { status, body } = await api.call('GET', '/api/admin/backup', { cookie });
      expect(status).toBe(200);
      expect(body).toMatchObject({
        app: 'caixa-bazar',
        kind: 'server',
        environment: 'local',
        exportedAt: T0,
      });
      expect(body.days.map((day: { id: string }) => day.id)).toEqual([
        'day-2026-11-28',
        'day-2026-12-01',
        'day-2026-12-05',
        DAY,
      ]);
      expect(body.tiers).toHaveLength(5);
      expect(body.terminals).toHaveLength(1);
      // Four digits are guessed in a moment from their hash: the PIN stays out of the file.
      expect(body.settings).not.toHaveProperty('pinHash');
      const text = JSON.stringify(body);
      const secrets = await api.db
        .prepare(
          "SELECT token_hash FROM terminals UNION ALL SELECT value FROM settings WHERE key = 'admin_password' UNION ALL SELECT token_hash FROM admin_sessions",
        )
        .all<{ token_hash: string }>();
      expect(secrets.results.length).toBeGreaterThanOrEqual(3);
      for (const row of secrets.results) expect(text).not.toContain(row.token_hash);
      expect(text).not.toContain(token);
      expect(text).not.toContain('pbkdf2');
    });

    it('lists the audit log, newest first, in pages', async () => {
      const { cookie } = await twoMonths();
      const first = (await api.call('GET', '/api/admin/audit?limit=3', { cookie })).body;
      expect(first.entries).toHaveLength(3);
      expect(first.entries[0].action).toBe('day.closed');
      expect(first.entries[0].detail).toMatchObject({
        dayId: 'day-2026-12-05',
        closedBy: 'Coordenação',
      });
      expect(first.entries[0].actor).toBe('admin');
      const second = (
        await api.call('GET', `/api/admin/audit?limit=3&before=${first.nextBefore}`, { cookie })
      ).body;
      expect(second.entries[0].id).toBeLessThan(first.entries[2].id);
      const actions = new Set<string>();
      let before: number | null = Number.MAX_SAFE_INTEGER;
      while (before !== null) {
        const page: { entries: { action: string }[]; nextBefore: number | null } = (
          await api.call('GET', `/api/admin/audit?limit=200&before=${before}`, { cookie })
        ).body;
        for (const entry of page.entries) actions.add(entry.action);
        before = page.nextBefore;
      }
      expect([...actions].sort()).toEqual([
        'admin.login',
        'day.closed',
        'pairing_code.created',
        'terminal.paired',
      ]);
    });
  });
}
