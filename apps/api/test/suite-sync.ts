// What the terminals rely on: pairing, push, pull and the closing of the day.
import {
  PULL_MAX_ROWS,
  PUSH_MAX_BYTES,
  PUSH_MAX_OPS,
  type SyncOp,
} from '@charity-bazaar-pos/domain/sync';
import { beforeEach, describe, expect, it } from 'vitest';
import type { D1Like } from '../src/d1';
import { PAIRING_CODE_MS } from '../src/routes/pair';
import {
  ADMIN_PASSWORD,
  CLOSING,
  DAY,
  T0,
  cancelOp,
  cookieFrom,
  makeApi,
  movementOp,
  newId,
  openOp,
  saleOp,
  type Api,
} from './harness';

const MINUTE = 60_000;

export function syncSuite(getDb: () => D1Like): void {
  let api: Api;
  beforeEach(async () => {
    api = makeApi(getDb());
    await api.reset();
  });

  describe('pairing', () => {
    it('turns a code into a terminal with a token, and gives the codes A, B, C', async () => {
      const a = await api.pair('Caixa da frente');
      const b = await api.pair('Caixa do fundo');
      expect(a.terminal).toMatchObject({ name: 'Caixa da frente', shortCode: 'A', active: true });
      expect(b.terminal.shortCode).toBe('B');
      expect(a.token).not.toBe(b.token);
      expect(a.token.length).toBeGreaterThanOrEqual(40);
      // only the hash is stored
      const stored = await api.db
        .prepare('SELECT token_hash FROM terminals')
        .all<{ token_hash: string }>();
      expect(stored.results.map((row) => row.token_hash)).not.toContain(a.token);
      expect((await api.pull(a.token)).status).toBe(200);
    });

    it('a code works only once', async () => {
      const cookie = await api.login();
      const { body } = await api.call('POST', '/api/admin/pairing-codes', { cookie });
      const first = await api.call('POST', '/api/pair', {
        body: { code: body.code, name: 'Caixa 1' },
      });
      const second = await api.call('POST', '/api/pair', {
        body: { code: body.code, name: 'Caixa 2' },
      });
      expect(first.status).toBe(200);
      expect(second.status).toBe(400);
      expect(second.body.error).toBe('invalid_code');
    });

    it('a code expires after 10 minutes', async () => {
      const cookie = await api.login();
      const { body } = await api.call('POST', '/api/admin/pairing-codes', { cookie });
      expect(Date.parse(body.expiresAt) - Date.parse(T0)).toBe(PAIRING_CODE_MS);
      api.advance(PAIRING_CODE_MS + 1000);
      const late = await api.call('POST', '/api/pair', {
        body: { code: body.code, name: 'Caixa 1' },
      });
      expect(late.status).toBe(400);
    });

    it('refuses a wrong or malformed code and a name too short', async () => {
      const cookie = await api.login();
      const { body } = await api.call('POST', '/api/admin/pairing-codes', { cookie });
      const wrong = body.code === '000000' ? '000001' : '000000';
      expect(
        (await api.call('POST', '/api/pair', { body: { code: wrong, name: 'Caixa' } })).status,
      ).toBe(400);
      expect(
        (await api.call('POST', '/api/pair', { body: { code: '12ab', name: 'Caixa' } })).status,
      ).toBe(400);
      expect(
        (await api.call('POST', '/api/pair', { body: { code: body.code, name: 'x' } })).status,
      ).toBe(400);
      // the good code is still valid after those
      expect(
        (await api.call('POST', '/api/pair', { body: { code: body.code, name: 'Caixa' } })).status,
      ).toBe(200);
    });

    it('after too many wrong codes it stops answering and kills the valid codes', async () => {
      const cookie = await api.login();
      const { body } = await api.call('POST', '/api/admin/pairing-codes', { cookie });
      const wrong = body.code === '000000' ? '000001' : '000000';
      const guess = (ip: string) =>
        api.call('POST', '/api/pair', {
          body: { code: wrong, name: 'Caixa' },
          headers: { 'CF-Connecting-IP': ip },
        });
      for (let i = 0; i < 10; i += 1) expect((await guess('10.0.0.1')).status).toBe(400);
      expect((await guess('10.0.0.1')).status).toBe(429);
      // other addresses keep trying until the global limit...
      for (let i = 0; i < 20; i += 1) expect((await guess(`10.0.1.${i}`)).status).toBe(400);
      expect((await guess('10.0.2.1')).status).toBe(429);
      // ...and by then the code that was still valid has been killed
      const alive = await api.db
        .prepare(
          'SELECT COUNT(*) AS n FROM pairing_codes WHERE used_at IS NULL AND expires_at > ?1',
        )
        .bind(api.clock.now)
        .first<{ n: number }>();
      expect(alive?.n).toBe(0);
      // once the window passes, new codes work again
      api.advance(16 * MINUTE);
      expect((await api.pair('Caixa')).terminal.shortCode).toBe('A');
    });
  });

  describe('who can call what', () => {
    it('nothing works without a credential', async () => {
      for (const [method, path] of [
        ['POST', '/api/sync/push'],
        ['GET', '/api/sync/pull'],
        ['POST', '/api/sync/bye'],
        ['GET', `/api/days/${DAY}/status`],
        ['POST', `/api/days/${DAY}/close`],
        ['GET', '/api/admin/me'],
        ['GET', '/api/admin/month?month=2026-12'],
        ['GET', '/api/admin/tiers'],
        ['POST', '/api/admin/tiers'],
        ['GET', '/api/admin/backup'],
        ['POST', '/api/admin/pairing-codes'],
      ] as const) {
        const result = await api.call(method, path, { body: method === 'POST' ? {} : undefined });
        expect(result.status, `${method} ${path}`).toBe(401);
      }
      expect((await api.call('GET', '/api/sync/pull', { token: 'x'.repeat(43) })).status).toBe(401);
    });

    it('a terminal token does not open the admin panel', async () => {
      const { token } = await api.pair('Caixa 1');
      for (const path of [
        '/api/admin/me',
        '/api/admin/month?month=2026-12',
        '/api/admin/tiers',
        '/api/admin/backup',
      ]) {
        expect((await api.call('GET', path, { token })).status, path).toBe(401);
      }
      const created = await api.call('POST', '/api/admin/tiers', {
        token,
        body: { priceCents: 4000, colorKey: 'teal' },
      });
      expect(created.status).toBe(401);
      // not even as a cookie
      expect(
        (await api.call('GET', '/api/admin/me', { cookie: `caixa_admin=${token}` })).status,
      ).toBe(401);
    });

    it('the admin session does not synchronise as a terminal', async () => {
      const cookie = await api.login();
      expect((await api.call('GET', '/api/sync/pull', { cookie })).status).toBe(401);
      const token = cookie.split('=')[1] as string;
      expect((await api.pull(token)).status).toBe(401);
    });

    it('a terminal switched off in the panel is refused at once', async () => {
      const cookie = await api.login();
      const { terminal, token } = await api.pair('Caixa 1');
      expect((await api.pull(token)).status).toBe(200);
      const off = await api.call('PATCH', `/api/admin/terminals/${terminal.id}`, {
        cookie,
        body: { active: false },
      });
      expect(off.status).toBe(200);
      const refused = await api.push(token, [openOp()]);
      expect(refused.status).toBe(401);
      expect(refused.body.error).toBe('terminal_revoked');
      expect((await api.pull(token)).status).toBe(401);
      expect((await api.call('GET', `/api/days/${DAY}/status`, { token })).status).toBe(401);
      // nothing was written
      const days = await api.db
        .prepare('SELECT COUNT(*) AS n FROM cash_days')
        .first<{ n: number }>();
      expect(days?.n).toBe(0);
    });
  });

  describe('push', () => {
    it('stores the day, a sale with its items and payments, a movement and a cancellation', async () => {
      const { terminal, token } = await api.pair('Caixa 1');
      const sale = saleOp({ prices: [500, 1000], method: 'cash', received: 2000 });
      const other = saleOp({ number: 2, prices: [3000], method: 'pix' });
      const result = await api.push(token, [
        openOp(),
        sale,
        other,
        movementOp('withdrawal', 5000),
        cancelOp(other.sale.id),
      ]);
      expect(result.status).toBe(200);
      expect(result.body.results.map((r: { status: string }) => r.status)).toEqual([
        'ok',
        'ok',
        'ok',
        'ok',
        'ok',
      ]);
      expect(result.body.serverTime).toBe(T0);

      const pulled = (await api.pull(token)).body;
      expect(pulled.days).toHaveLength(1);
      expect(pulled.days[0]).toMatchObject({
        id: DAY,
        openingFloatCents: 10_000,
        openedByTerminalId: terminal.id,
        closedAt: null,
        openingConflicts: [],
      });
      expect(pulled.sales).toHaveLength(2);
      const stored = pulled.sales.find((b: { sale: { id: string } }) => b.sale.id === sale.sale.id);
      expect(stored.sale).toMatchObject({
        terminalId: terminal.id,
        terminalCode: 'A',
        number: 1,
        totalCents: 1500,
        itemCount: 2,
        status: 'completed',
        lateAfterClose: false,
        syncedAt: T0,
      });
      expect(stored.items).toEqual(sale.items);
      expect(stored.payments).toEqual(sale.payments);
      const cancelled = pulled.sales.find(
        (b: { sale: { id: string } }) => b.sale.id === other.sale.id,
      );
      expect(cancelled.sale).toMatchObject({
        status: 'cancelled',
        cancelReason: 'cliente desistiu',
        cancelledByTerminalId: terminal.id,
        cancelledByOperator: 'Maria',
      });
      expect(pulled.movements).toHaveLength(1);
      expect(pulled.movements[0]).toMatchObject({
        type: 'withdrawal',
        amountCents: 5000,
        terminalCode: 'A',
      });
    });

    it('sending the same batch again changes nothing', async () => {
      const { token } = await api.pair('Caixa 1');
      const ops = [openOp(), saleOp(), saleOp({ number: 2 }), movementOp('deposit', 2000)];
      const cancel = cancelOp(ops[1]?.type === 'sale.create' ? ops[1].sale.id : '');
      for (let round = 0; round < 3; round += 1) {
        const result = await api.push(token, [...ops, cancel]);
        expect(result.body.results.every((r: { status: string }) => r.status === 'ok')).toBe(true);
      }
      const count = async (table: string) =>
        (await api.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first<{ n: number }>())?.n;
      expect(await count('cash_days')).toBe(1);
      expect(await count('cash_day_openings')).toBe(1);
      expect(await count('sales')).toBe(2);
      expect(await count('sale_items')).toBe(2);
      expect(await count('payments')).toBe(2);
      expect(await count('cash_movements')).toBe(1);
    });

    it('an id already used by a different sale is a conflict, and the stored sale stays', async () => {
      const a = await api.pair('Caixa 1');
      const b = await api.pair('Caixa 2');
      const original = saleOp({ id: 'sale-shared-0001', prices: [1000] });
      await api.push(a.token, [openOp(), original]);
      const different = await api.push(a.token, [
        saleOp({ id: 'sale-shared-0001', prices: [2500] }),
      ]);
      expect(different.body.results[0]).toMatchObject({ status: 'conflict' });
      expect(different.body.results[0].current.totalCents).toBe(1000);
      // a computer paired again resends what had arrived under its old name: nothing changes
      const fromOther = await api.push(b.token, [{ ...original, opId: newId('op') }]);
      expect(fromOther.body.results[0].status).toBe('ok');
      const stored = await api.db.prepare('SELECT total_cents, terminal_code FROM sales').all();
      expect(stored.results).toEqual([{ total_cents: 1000, terminal_code: 'A' }]);
    });

    it('refuses what does not pass the shared schema, without stopping the good operations', async () => {
      const { token } = await api.pair('Caixa 1');
      const good = saleOp();
      const negative = saleOp({ number: 2 });
      negative.sale.totalCents = -1000;
      const float = saleOp({ number: 3 });
      float.items[0] = { ...float.items[0]!, priceCents: 10.5 };
      const wrongSum = saleOp({ number: 4, prices: [1000] });
      wrongSum.sale.totalCents = 900;
      const wrongPayments = saleOp({ number: 5, prices: [1000] });
      wrongPayments.payments[0] = {
        ...wrongPayments.payments[0]!,
        amountCents: 700,
        receivedCents: 700,
      };
      const changeOnCard = saleOp({ number: 6, method: 'credit' });
      changeOnCard.payments[0] = { ...changeOnCard.payments[0]!, changeCents: 500 };
      const noItems = saleOp({ number: 7 });
      noItems.items = [];
      const badMovement = movementOp('withdrawal', 0);
      const shortReason = movementOp('deposit', 1000, { reason: 'x' });
      const samePosition = saleOp({ number: 8, prices: [500, 500] });
      samePosition.items[1] = { ...samePosition.items[1]!, position: 0 };
      const result = await api.push(token, [
        openOp(),
        negative,
        float,
        wrongSum,
        wrongPayments,
        changeOnCard,
        noItems,
        badMovement,
        shortReason,
        samePosition,
        { opId: newId('op'), type: 'day.reopen', dayId: DAY } as unknown as SyncOp,
        good,
      ]);
      expect(result.status).toBe(200);
      const statuses = result.body.results.map((r: { status: string }) => r.status);
      expect(statuses).toEqual(['ok', ...Array(10).fill('rejected'), 'ok']);
      expect(
        result.body.results.slice(1, 11).every((r: { reason: string }) => r.reason === 'invalid'),
      ).toBe(true);
      const stored = await api.db.prepare('SELECT id FROM sales').all<{ id: string }>();
      expect(stored.results.map((row) => row.id)).toEqual([good.sale.id]);
    });

    it('ignores fields a terminal should not send', async () => {
      const a = await api.pair('Caixa 1');
      const b = await api.pair('Caixa 2');
      const sale = saleOp();
      const forged = {
        ...sale,
        sale: {
          ...sale.sale,
          terminalId: b.terminal.id,
          terminalCode: 'Z',
          lateAfterClose: true,
          status: 'cancelled',
        },
      } as unknown as SyncOp;
      await api.push(a.token, [openOp(), forged]);
      const stored = await api.db
        .prepare('SELECT terminal_id, terminal_code, late_after_close, status FROM sales')
        .first();
      expect(stored).toEqual({
        terminal_id: a.terminal.id,
        terminal_code: 'A',
        late_after_close: 0,
        status: 'completed',
      });
    });

    it('refuses a batch too long, a body too big and broken JSON', async () => {
      const { token } = await api.pair('Caixa 1');
      const many = Array.from({ length: PUSH_MAX_OPS + 1 }, (_, i) => saleOp({ number: i + 1 }));
      expect((await api.push(token, many)).status).toBe(400);
      const huge = await api.call('POST', '/api/sync/push', {
        token,
        body: JSON.stringify({
          ops: [],
          pending: 0,
          clientTime: T0,
          filler: 'x'.repeat(PUSH_MAX_BYTES),
        }),
      });
      expect(huge.status).toBe(413);
      expect((await api.call('POST', '/api/sync/push', { token, body: '{oops' })).status).toBe(400);
      expect(
        (await api.call('POST', '/api/sync/push', { token, body: { ops: 'no' } })).status,
      ).toBe(400);
    });

    it('a sale or movement for a day nobody opened is refused, and a future day too', async () => {
      const { token } = await api.pair('Caixa 1');
      const result = await api.push(token, [
        saleOp({ dayId: 'day-2026-12-14' }),
        movementOp('deposit', 1000, { dayId: 'day-2026-12-14' }),
        cancelOp('sale-never-seen-01'),
        openOp({ dayId: 'day-2026-12-17' }),
        openOp({ dayId: 'day-2026-12-16' }),
        openOp({ dayId: 'day-2026-12-10' }),
      ]);
      expect(
        result.body.results.map((r: { status: string; reason?: string }) => r.reason ?? r.status),
      ).toEqual([
        'unknown_day',
        'unknown_day',
        'unknown_sale',
        'future_day',
        // tomorrow is not today yet; the recent past is fine
        'future_day',
        'ok',
      ]);
      // close to midnight a clock a little ahead is tolerated (22:30 in São Paulo)
      api.clock.now = '2026-12-16T01:30:00.000Z';
      const late = await api.push(token, [openOp({ dayId: 'day-2026-12-16' })]);
      expect(late.body.results[0].status).toBe('ok');
    });

    it('a date that is not a date is refused: it would break every screen that shows it', async () => {
      const { token } = await api.pair('Caixa 1');
      const bad = '2026-12-15T10:00:00+00';
      const result = await api.push(token, [
        openOp({ openedAt: bad }),
        openOp(),
        saleOp({ createdAt: bad }),
      ]);
      expect(
        result.body.results.map((r: { status: string; reason?: string }) => r.reason ?? r.status),
      ).toEqual(['invalid', 'ok', 'invalid']);
    });

    it('a terminal cannot rewrite the distant past', async () => {
      const { token } = await api.pair('Caixa 1');
      const cookie = await api.login();
      const sale = saleOp();
      await api.push(token, [openOp(), sale]);
      await api.call('POST', `/api/days/${DAY}/close`, { cookie, body: CLOSING });
      const reasons = async (ops: Parameters<typeof api.push>[1]) =>
        (await api.push(token, ops)).body.results.map(
          (r: { status: string; reason?: string }) => r.reason ?? r.status,
        );
      // a computer put away for a month still delivers its sale, but cancels nothing any more
      api.advance(30 * 24 * 60 * MINUTE);
      expect(await reasons([saleOp({ number: 2 }), cancelOp(sale.sale.id)])).toEqual([
        'ok',
        'old_day',
      ]);
      api.advance(31 * 24 * 60 * MINUTE);
      expect(
        await reasons([
          saleOp({ number: 3 }),
          movementOp('withdrawal', 1000),
          openOp(),
          openOp({ dayId: 'day-2018-01-01' }),
          // what had already arrived is still a harmless repeat
          sale,
        ]),
      ).toEqual(['old_day', 'old_day', 'old_day', 'old_day', 'ok']);
    });

    it('a body without an announced size stops being read at the limit', async () => {
      let sent = 0;
      const body = new ReadableStream<Uint8Array>({
        pull(controller) {
          sent += 1;
          if (sent > 1000) controller.close();
          else controller.enqueue(new Uint8Array(16 * 1024).fill(32));
        },
      });
      const result = await api.call('POST', '/api/admin/login', { stream: body });
      expect(result.status).toBe(413);
      expect(sent).toBeLessThan(20);
    });

    it('two terminals open the same day: the first one stands and the difference is shown', async () => {
      const a = await api.pair('Caixa 1');
      const b = await api.pair('Caixa 2');
      await api.push(a.token, [openOp({ openingFloatCents: 10_000, openedBy: 'Maria' })]);
      api.advance(MINUTE);
      const second = await api.push(b.token, [
        openOp({ openingFloatCents: 15_000, openedBy: 'João' }),
        saleOp({ prices: [2000] }),
      ]);
      expect(second.body.results.map((r: { status: string }) => r.status)).toEqual(['ok', 'ok']);
      const day = (await api.pull(a.token)).body.days[0];
      expect(day).toMatchObject({
        openingFloatCents: 10_000,
        openedBy: 'Maria',
        openedByTerminalId: a.terminal.id,
      });
      expect(day.openingConflicts).toEqual([
        {
          terminalId: b.terminal.id,
          terminalCode: 'B',
          openedBy: 'João',
          openedAt: T0,
          openingFloatCents: 15_000,
        },
      ]);
    });

    it('any terminal can cancel a sale of another one, once', async () => {
      const a = await api.pair('Caixa 1');
      const b = await api.pair('Caixa 2');
      const sale = saleOp();
      await api.push(a.token, [openOp(), sale]);
      const first = await api.push(b.token, [
        { ...cancelOp(sale.sale.id, 'peça com defeito'), operatorName: 'João' },
      ]);
      const again = await api.push(a.token, [cancelOp(sale.sale.id, 'outro motivo')]);
      expect(first.body.results[0].status).toBe('ok');
      expect(again.body.results[0].status).toBe('ok');
      const stored = (await api.pull(a.token)).body.sales[0].sale;
      // the first cancellation is the one that counts
      expect(stored).toMatchObject({
        status: 'cancelled',
        cancelReason: 'peça com defeito',
        cancelledByTerminalId: b.terminal.id,
        cancelledByOperator: 'João',
      });
      const audit = await api.db
        .prepare("SELECT actor FROM audit_log WHERE action = 'sale.cancelled'")
        .all();
      expect(audit.results).toEqual([{ actor: b.terminal.id }]);
    });

    it('records how many operations the terminal still holds', async () => {
      const { terminal, token } = await api.pair('Caixa 1');
      await api.push(token, [openOp()], 7);
      const read = async () =>
        api.db
          .prepare('SELECT pending_count, left_at FROM terminals WHERE id = ?1')
          .bind(terminal.id)
          .first();
      expect(await read()).toEqual({ pending_count: 7, left_at: null });
      await api.call('GET', '/api/sync/pull?since=0&pending=2', { token });
      expect(await read()).toEqual({ pending_count: 2, left_at: null });
      await api.call('POST', '/api/sync/bye', { token, body: { pending: 0 } });
      expect(await read()).toEqual({ pending_count: 0, left_at: T0 });
    });
  });

  describe('pull', () => {
    it('returns only what changed since the cursor, and the configuration only when it changed', async () => {
      const cookie = await api.login();
      const a = await api.pair('Caixa 1');
      const b = await api.pair('Caixa 2');
      const first = (await api.pull(a.token)).body;
      expect(first.config.terminal).toMatchObject({ id: a.terminal.id, shortCode: 'A' });
      expect(first.config.terminals.map((t: { shortCode: string }) => t.shortCode)).toEqual([
        'A',
        'B',
      ]);
      expect(first.config.tiers.map((t: { code: string }) => t.code)).toEqual([
        'BZ001',
        'BZ002',
        'BZ003',
        'BZ004',
        'BZ005',
      ]);
      expect(first.config.settings.contacts.whatsapp).toBe('(11) 90000-0000');
      expect(first.config.settings.pinHash).toBe('');
      expect(first).toMatchObject({ days: [], sales: [], movements: [], hasMore: false });
      expect(JSON.stringify(first)).not.toContain('token');

      // nothing new: empty answer, same cursor
      const idle = (await api.pull(a.token, first.cursor)).body;
      expect(idle).toMatchObject({
        config: null,
        days: [],
        sales: [],
        movements: [],
        cursor: first.cursor,
      });

      // B sells: A receives B's sale, without configuration
      const sale = saleOp();
      await api.push(b.token, [openOp(), sale]);
      const afterSale = (await api.pull(a.token, first.cursor)).body;
      expect(afterSale.config).toBeNull();
      expect(afterSale.days.map((d: { id: string }) => d.id)).toEqual([DAY]);
      expect(
        afterSale.sales.map((s: { sale: { id: string; terminalCode: string } }) => [
          s.sale.id,
          s.sale.terminalCode,
        ]),
      ).toEqual([[sale.sale.id, 'B']]);
      expect(afterSale.cursor).toBeGreaterThan(first.cursor);

      // a new tier in the panel reaches the terminals
      await api.call('POST', '/api/admin/tiers', {
        cookie,
        body: { priceCents: 4000, colorKey: 'teal' },
      });
      const afterTier = (await api.pull(a.token, afterSale.cursor)).body;
      expect(afterTier.config.tiers).toHaveLength(6);
      expect(afterTier.sales).toEqual([]);

      // a cancellation by A reaches B as the same sale, changed
      await api.push(a.token, [cancelOp(sale.sale.id)]);
      const afterCancel = (await api.pull(b.token, afterTier.cursor)).body;
      expect(afterCancel.sales).toHaveLength(1);
      expect(afterCancel.sales[0].sale.status).toBe('cancelled');
      expect(afterCancel.sales[0].items).toHaveLength(1);
    });

    it('pages a long history without losing or repeating a sale', async () => {
      const { token } = await api.pair('Caixa 1');
      await api.push(token, [openOp()]);
      const pushes = 8;
      const total = pushes * PUSH_MAX_OPS;
      const sent: string[] = [];
      for (let start = 0; start < total; start += PUSH_MAX_OPS) {
        const ops = Array.from({ length: PUSH_MAX_OPS }, (_, i) =>
          saleOp({ number: start + i + 1 }),
        );
        sent.push(...ops.map((op) => op.sale.id));
        const result = await api.push(token, ops);
        expect(result.body.results.every((r: { status: string }) => r.status === 'ok')).toBe(true);
      }
      const received: string[] = [];
      let since = 0;
      let pages = 0;
      for (;;) {
        const page = (await api.pull(token, since)).body;
        pages += 1;
        expect(page.sales.length).toBeLessThanOrEqual(PULL_MAX_ROWS);
        received.push(...page.sales.map((bundle: { sale: { id: string } }) => bundle.sale.id));
        expect(
          page.sales.every(
            (bundle: { items: unknown[]; payments: unknown[] }) =>
              bundle.items.length === 1 && bundle.payments.length === 1,
          ),
        ).toBe(true);
        since = page.cursor;
        if (!page.hasMore) break;
        expect(pages).toBeLessThan(10);
      }
      // a page holds whole pushes only
      expect(pages).toBe(Math.ceil(pushes / Math.floor(PULL_MAX_ROWS / PUSH_MAX_OPS)));
      expect(received).toHaveLength(total);
      expect(new Set(received)).toEqual(new Set(sent));
    });

    it('does not send old closed days to a terminal that starts from zero', async () => {
      const { token } = await api.pair('Caixa 1');
      const old = 'day-2026-12-01';
      await api.push(token, [
        openOp({ dayId: old }),
        saleOp({ dayId: old }),
        openOp(),
        saleOp({ number: 2 }),
      ]);
      const closed = await api.call('POST', `/api/days/${old}/close`, {
        token,
        body: { ...CLOSING, countedCashCents: null },
      });
      expect(closed.status).toBe(200);
      const fresh = (await api.pull(token)).body;
      expect(fresh.days.map((d: { id: string }) => d.id)).toEqual([DAY]);
      expect(fresh.sales).toHaveLength(1);
      expect((await api.call('GET', '/api/sync/pull?since=-1', { token })).status).toBe(400);
      expect((await api.call('GET', '/api/sync/pull?since=abc', { token })).status).toBe(400);
    });
  });

  describe('a terminal that was away', () => {
    it('learns that an old day was closed, without its amounts', async () => {
      const a = await api.pair('Caixa 1');
      const b = await api.pair('Caixa 2');
      await api.push(a.token, [openOp(), saleOp()]);
      const before = (await api.pull(b.token)).body.cursor;
      const cookie = await api.login();
      await api.call('POST', `/api/days/${DAY}/close`, { cookie, body: CLOSING });
      api.advance(10 * 24 * 60 * MINUTE);
      const back = (await api.pull(b.token, before)).body;
      expect(back.days).toEqual([]);
      expect(back.closedBefore).toEqual([{ id: DAY, closedAt: T0, closedBy: 'Maria' }]);
      // a terminal that starts from zero does not need the history
      expect((await api.pull(b.token)).body.closedBefore).toEqual([]);
    });

    it('starts over when the database went back to an earlier point', async () => {
      const { token } = await api.pair('Caixa 1');
      await api.push(token, [openOp(), saleOp()]);
      const { cursor } = (await api.pull(token)).body;
      const again = (await api.pull(token, cursor + 500)).body;
      expect(again.cursor).toBe(cursor);
      expect(again.sales).toHaveLength(1);
      expect(again.config).not.toBeNull();
    });

    it('cannot read or close days outside its reach', async () => {
      const { token } = await api.pair('Caixa 1');
      const cookie = await api.login();
      await api.push(token, [openOp(), saleOp()]);
      await api.call('POST', `/api/days/${DAY}/close`, { cookie, body: CLOSING });
      const status = (as: { token: string } | { cookie: string }) =>
        api.call('GET', `/api/days/${DAY}/status`, as);
      expect((await status({ token })).status).toBe(200);
      api.advance(4 * 24 * 60 * MINUTE);
      expect((await status({ token })).status).toBe(404);
      const counts = { countedCashCents: 0, cardMachineTotals: [], pixCheckedCents: null };
      for (const [path, body] of [
        ['preview', counts],
        ['close', CLOSING],
      ] as const) {
        const refused = await api.call('POST', `/api/days/${DAY}/${path}`, { token, body });
        expect(refused.status).toBe(404);
        expect(JSON.stringify(refused.body)).not.toContain('countedCash');
      }
      const login = await api.call('POST', '/api/admin/login', {
        body: { password: ADMIN_PASSWORD },
      });
      expect((await status({ cookie: cookieFrom(login) })).status).toBe(200);
    });

    it('nobody closes a day that has not started', async () => {
      const { token } = await api.pair('Caixa 1');
      api.clock.now = '2026-12-16T01:30:00.000Z';
      const tomorrow = 'day-2026-12-16';
      await api.push(token, [openOp({ dayId: tomorrow })]);
      const closed = await api.call('POST', `/api/days/${tomorrow}/close`, {
        token,
        body: { ...CLOSING, force: true },
      });
      expect(closed).toMatchObject({ status: 400, body: { error: 'future_day' } });
    });
  });

  describe('closing the day', () => {
    async function dayWithSales() {
      const a = await api.pair('Caixa 1');
      const b = await api.pair('Caixa 2');
      await api.push(a.token, [
        openOp(),
        saleOp({ number: 1, prices: [1000, 500], method: 'cash', received: 2000 }),
        saleOp({ number: 2, prices: [3000], method: 'debit' }),
        movementOp('withdrawal', 4000),
      ]);
      await api.push(b.token, [
        saleOp({ number: 1, prices: [2000], method: 'pix' }),
        saleOp({ number: 2, prices: [1500], method: 'credit' }),
        movementOp('deposit', 2000, { reason: 'troco trazido' }),
      ]);
      return { a, b };
    }

    it('shows each terminal and computes the same summary the terminals compute', async () => {
      const { a } = await dayWithSales();
      const status = await api.call('GET', `/api/days/${DAY}/status`, { token: a.token });
      expect(status.status).toBe(200);
      expect(status.body.day.id).toBe(DAY);
      expect(
        status.body.terminals.map((t: { shortCode: string; pendingCount: number }) => [
          t.shortCode,
          t.pendingCount,
        ]),
      ).toEqual([
        ['A', 0],
        ['B', 0],
      ]);
      const preview = await api.call('POST', `/api/days/${DAY}/preview`, {
        token: a.token,
        body: {
          countedCashCents: 9000,
          cardMachineTotals: [{ label: 'Maquininha 1', totalCents: 4500 }],
          pixCheckedCents: 2000,
        },
      });
      expect(preview.status).toBe(200);
      expect(preview.body.summary).toMatchObject({
        salesCount: 4,
        itemsCount: 5,
        grossCents: 8000,
        byMethod: { cash: 1500, debit: 3000, credit: 1500, pix: 2000 },
        withdrawalsCents: 4000,
        depositsCents: 2000,
        // 100,00 + 15,00 + 20,00 - 40,00
        cash: { expectedCents: 9500, informedCents: 9000, differenceCents: -500, level: 'small' },
        card: { expectedCents: 4500, informedCents: 4500, differenceCents: 0, level: 'ok' },
        pix: { expectedCents: 2000, informedCents: 2000, differenceCents: 0, level: 'ok' },
      });
      expect(
        preview.body.summary.byTerminal.map((t: { terminalCode: string; grossCents: number }) => [
          t.terminalCode,
          t.grossCents,
        ]),
      ).toEqual([
        ['A', 4500],
        ['B', 3500],
      ]);
      // a preview closes nothing
      expect((await api.pull(a.token)).body.days[0].closedAt).toBeNull();
    });

    it('closes once; the others learn it on the next pull', async () => {
      const { a, b } = await dayWithSales();
      const before = (await api.pull(b.token)).body.cursor;
      api.advance(8 * 60 * MINUTE);
      // The closing screen looks at the terminals first: that asks them to report,
      // and both are in contact again at the end of the day.
      await api.call('GET', `/api/days/${DAY}/status`, { token: a.token });
      await api.pull(b.token, before);
      const closing = {
        ...CLOSING,
        countedCashCents: 9500,
        cardMachineTotals: [{ label: '', totalCents: 4500 }],
        closingNotes: '  tudo certo  ',
        recounts: 1,
      };
      const closed = await api.call('POST', `/api/days/${DAY}/close`, {
        token: a.token,
        body: closing,
      });
      expect(closed.status).toBe(200);
      expect(closed.body.day).toMatchObject({
        closedAt: api.clock.now,
        closedBy: 'Maria',
        closedByTerminalId: a.terminal.id,
        countedCashCents: 9500,
        cardMachineTotals: [{ label: 'Maquininha 1', totalCents: 4500 }],
        closingNotes: 'tudo certo',
        recounts: 1,
        forcedClose: false,
      });
      expect(closed.body.summary.cash).toMatchObject({
        expectedCents: 9500,
        differenceCents: 0,
        level: 'ok',
      });

      const again = await api.call('POST', `/api/days/${DAY}/close`, {
        token: b.token,
        body: { ...closing, countedCashCents: 1, closedBy: 'João' },
      });
      expect(again.status).toBe(409);
      expect(again.body.error).toBe('already_closed');
      expect(again.body.day).toMatchObject({ closedBy: 'Maria', countedCashCents: 9500 });

      const learned = (await api.pull(b.token, before)).body;
      expect(learned.days).toHaveLength(1);
      expect(learned.days[0]).toMatchObject({ id: DAY, closedBy: 'Maria', countedCashCents: 9500 });

      const audit = await api.db
        .prepare("SELECT actor, detail FROM audit_log WHERE action = 'day.closed'")
        .all<{ actor: string; detail: string }>();
      expect(audit.results).toHaveLength(1);
      expect(audit.results[0]?.actor).toBe(a.terminal.id);
      expect(JSON.parse(audit.results[0]?.detail ?? '{}')).toMatchObject({
        dayId: DAY,
        forced: false,
        grossCents: 8000,
        expectedCashCents: 9500,
        cashDifferenceCents: 0,
      });
    });

    it('does not close while a terminal still has sales to send or is out of contact, unless forced', async () => {
      const { a, b } = await dayWithSales();
      await api.push(b.token, [], 3);
      const pending = await api.call('POST', `/api/days/${DAY}/close`, {
        token: a.token,
        body: CLOSING,
      });
      expect(pending.status).toBe(409);
      expect(pending.body.error).toBe('terminals_pending');
      expect(
        pending.body.terminals.find((t: { shortCode: string }) => t.shortCode === 'B').pendingCount,
      ).toBe(3);

      // B sends everything and goes silent for a long time: "sem contato" also blocks
      await api.push(b.token, [], 0);
      api.advance(10 * MINUTE);
      const stale = await api.call('POST', `/api/days/${DAY}/close`, {
        token: a.token,
        body: CLOSING,
      });
      expect(stale.status).toBe(409);

      // ...but not if B closed the app cleanly
      await api.call('POST', '/api/sync/bye', { token: b.token, body: { pending: 0 } });
      api.advance(10 * MINUTE);
      const left = await api.call('GET', `/api/days/${DAY}/status`, { token: a.token });
      expect(
        left.body.terminals.find((t: { shortCode: string }) => t.shortCode === 'B').leftAt,
      ).not.toBeNull();
      const closed = await api.call('POST', `/api/days/${DAY}/close`, {
        token: a.token,
        body: CLOSING,
      });
      expect(closed.status).toBe(200);
      expect(closed.body.day.forcedClose).toBe(false);
    });

    it('asks about every computer: not seen today, or removed with something to send', async () => {
      const away = await api.pair('Caixa guardado');
      await api.call('POST', '/api/sync/bye', { token: away.token, body: { pending: 0 } });
      api.advance(3 * 60 * MINUTE);
      const a = await api.pair('Caixa 1');
      const b = await api.pair('Caixa 2');
      await api.push(a.token, [openOp()]);
      await api.push(b.token, [], 2);
      api.advance(1000);
      await api.call('PATCH', `/api/admin/terminals/${b.terminal.id}`, {
        cookie: await api.login(),
        body: { active: false },
      });
      const { body } = await api.call('GET', `/api/days/${DAY}/status`, { token: a.token });
      expect(
        body.terminals.map(
          (t: { shortCode: string; absent: boolean; active: boolean; pendingCount: number }) => [
            t.shortCode,
            t.absent,
            t.active,
            t.pendingCount,
          ],
        ),
      ).toEqual([
        ['A', true, true, 0],
        ['B', false, true, 0],
        ['C', false, false, 2],
      ]);
    });

    it('does not close over totals different from the ones on the screen', async () => {
      const { a, b } = await dayWithSales();
      const { summary } = (
        await api.call('POST', `/api/days/${DAY}/preview`, {
          token: a.token,
          body: { countedCashCents: 9500, cardMachineTotals: [], pixCheckedCents: null },
        })
      ).body;
      const seen = {
        grossCents: summary.grossCents,
        expectedCashCents: summary.cash.expectedCents,
        salesCount: summary.salesCount,
      };
      await api.push(b.token, [saleOp({ number: 3, prices: [1000] })]);
      const close = (body: object) =>
        api.call('POST', `/api/days/${DAY}/close`, {
          token: a.token,
          body: { ...CLOSING, countedCashCents: 9500, ...body },
        });
      const refused = await close({ seen });
      expect(refused).toMatchObject({ status: 409, body: { error: 'totals_changed' } });
      expect((await api.pull(a.token)).body.days[0].closedAt).toBeNull();
      const closed = await close({
        seen: {
          grossCents: seen.grossCents + 1000,
          expectedCashCents: seen.expectedCashCents + 1000,
          salesCount: seen.salesCount + 1,
        },
      });
      expect(closed.status).toBe(200);
      expect(closed.body.summary.cash.differenceCents).toBe(-1000);
      // written together with the closing
      const row = await api.db
        .prepare('SELECT closing_summary FROM cash_days WHERE id = ?1')
        .bind(DAY)
        .first<{ closing_summary: string }>();
      expect(JSON.parse(row?.closing_summary ?? 'null')).toEqual(closed.body.summary);
    });

    it('a forced closing is recorded as such', async () => {
      const { a, b } = await dayWithSales();
      await api.push(b.token, [], 2);
      const forced = await api.call('POST', `/api/days/${DAY}/close`, {
        token: a.token,
        body: { ...CLOSING, force: true },
      });
      expect(forced.status).toBe(200);
      expect(forced.body.day.forcedClose).toBe(true);
      const audit = await api.db
        .prepare("SELECT detail FROM audit_log WHERE action = 'day.closed'")
        .first<{ detail: string }>();
      expect(JSON.parse(audit?.detail ?? '{}')).toMatchObject({
        forced: true,
        pendingTerminals: ['B'],
      });
    });

    it('what arrives after the closing is accepted, counted and marked as late', async () => {
      const { a, b } = await dayWithSales();
      const onTime = saleOp({ number: 3, prices: [700] });
      await api.push(a.token, [onTime]);
      const closed = await api.call('POST', `/api/days/${DAY}/close`, {
        token: a.token,
        body: { ...CLOSING, countedCashCents: 10_200 },
      });
      expect(closed.body.summary).toMatchObject({ grossCents: 8700, late: { salesCount: 0 } });
      const cursor = (await api.pull(a.token)).body.cursor;

      // B was offline at the closing and sends its sales afterwards
      const late = saleOp({ number: 3, prices: [2500], method: 'cash' });
      const lateResult = await api.push(b.token, [
        late,
        movementOp('withdrawal', 1000),
        cancelOp(onTime.sale.id),
      ]);
      expect(lateResult.body.results.map((r: { status: string }) => r.status)).toEqual([
        'ok',
        'ok',
        'ok',
      ]);

      // the stored summary of the day is up to date right away, before anybody asks for a report
      const stored = await api.db
        .prepare('SELECT closing_summary FROM cash_days WHERE id = ?1')
        .bind(DAY)
        .first<{ closing_summary: string }>();
      expect(JSON.parse(stored?.closing_summary ?? 'null')).toMatchObject({
        grossCents: 10_500,
        late: { salesCount: 1, grossCents: 2500, cancelledCount: 1, movementsCount: 1 },
      });

      const pulled = (await api.pull(a.token, cursor)).body;
      const byId = new Map<string, { lateAfterClose: boolean; status: string }>(
        pulled.sales.map((bundle: { sale: { id: string } }) => [bundle.sale.id, bundle.sale]),
      );
      expect(byId.get(late.sale.id)).toMatchObject({ lateAfterClose: true, status: 'completed' });
      expect(byId.get(onTime.sale.id)).toMatchObject({ lateAfterClose: true, status: 'cancelled' });
      expect(pulled.movements[0].lateAfterClose).toBe(true);

      // the day stays closed, with what was counted; the totals include the late records
      const cookie = await api.login();
      const detail = (await api.call('GET', `/api/admin/days/${DAY}`, { cookie })).body;
      expect(detail.day).toMatchObject({ closedBy: 'Maria', countedCashCents: 10_200 });
      expect(detail.summary).toMatchObject({
        // 87,00 - 7,00 cancelled + 25,00 late
        grossCents: 10_500,
        cancelledCount: 1,
        late: { salesCount: 1, grossCents: 2500, cancelledCount: 1, movementsCount: 1 },
      });
      // 102,00 expected at closing; now -7,00 +25,00 -10,00
      expect(detail.summary.cash).toMatchObject({
        expectedCents: 11_000,
        informedCents: 10_200,
        differenceCents: -800,
      });
      const month = (await api.call('GET', '/api/admin/month?month=2026-12', { cookie })).body;
      expect(month.report.rows[0]).toMatchObject({ totalCents: 10_500, lateSalesCount: 1 });
      expect(month.report.rows[0].notes).toContain('1 venda após o fechamento');
    });

    it('only a forgotten day can be closed without counting the drawer', async () => {
      const { token } = await api.pair('Caixa 1');
      await api.push(token, [
        openOp({ dayId: 'day-2026-12-14' }),
        saleOp({ dayId: 'day-2026-12-14' }),
        openOp(),
      ]);
      const uncounted = { ...CLOSING, countedCashCents: null };
      const today = await api.call('POST', `/api/days/${DAY}/close`, { token, body: uncounted });
      expect(today.status).toBe(400);
      expect(today.body.error).toBe('count_required');
      const forgotten = await api.call('POST', '/api/days/day-2026-12-14/close', {
        token,
        body: uncounted,
      });
      expect(forgotten.status).toBe(200);
      expect(forgotten.body.day.countedCashCents).toBeNull();
      expect(forgotten.body.summary.cash).toMatchObject({
        expectedCents: 11_000,
        informedCents: null,
        differenceCents: null,
      });
    });

    it('refuses a closing with invalid numbers, and a day that does not exist', async () => {
      const { token } = await api.pair('Caixa 1');
      await api.push(token, [openOp()]);
      const close = (body: object, day = DAY) =>
        api.call('POST', `/api/days/${day}/close`, { token, body });
      expect((await close({ ...CLOSING, countedCashCents: -1 })).status).toBe(400);
      expect((await close({ ...CLOSING, countedCashCents: 10.5 })).status).toBe(400);
      expect((await close({ ...CLOSING, closedBy: '' })).status).toBe(400);
      expect(
        (
          await close({
            ...CLOSING,
            cardMachineTotals: Array(7).fill({ label: 'm', totalCents: 1 }),
          })
        ).status,
      ).toBe(400);
      expect((await close({ ...CLOSING, pixCheckedCents: 100_000_000 })).status).toBe(400);
      expect((await close(CLOSING, 'day-2026-12-09')).status).toBe(404);
      expect((await close(CLOSING, 'yesterday')).status).toBe(400);
      expect((await api.pull(token)).body.days[0].closedAt).toBeNull();
    });
  });
}
