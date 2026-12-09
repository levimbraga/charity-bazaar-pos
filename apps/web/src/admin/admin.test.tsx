// @vitest-environment jsdom
// The panel of the person in charge against the real server code: what she
// types and taps on one side, what ends up stored on the other.
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import type { PriceTier } from '@charity-bazaar-pos/domain/types';
import { DAY_ID, T0 } from '@charity-bazaar-pos/domain/test/factories';
import { configureApi } from '../sync/api';
import { ADMIN_PASSWORD, startTestServer, type TestServer } from '../test/server';
import AdminApp from './AdminApp';

let server: TestServer;

function openPanel(path: string, options: { signedIn: boolean }) {
  window.history.replaceState(null, '', path);
  configureApi({ fetch: server.browser(options) });
  render(<AdminApp />);
}

/** The message of the screen itself (the toasts have their own corner). */
const pageAlert = () => within(screen.getByRole('main')).findByRole('alert');

let counter = 0;
const id = (prefix: string) => `${prefix}-${String(++counter).padStart(8, '0')}`;

function sale(number: number, priceCents: number, method: 'cash' | 'pix') {
  return {
    opId: id('op'),
    type: 'sale.create',
    sale: {
      id: id('sale'),
      cashDayId: DAY_ID,
      number,
      operatorName: 'Maria',
      totalCents: priceCents,
      itemCount: 1,
      createdAt: T0,
    },
    items: [
      {
        id: id('item'),
        tierId: null,
        label: `R$ ${priceCents / 100}`,
        priceCents,
        qty: 1,
        position: 0,
      },
    ],
    payments: [
      {
        id: id('pay'),
        method,
        amountCents: priceCents,
        receivedCents: method === 'cash' ? priceCents : null,
        changeCents: method === 'cash' ? 0 : null,
        position: 0,
      },
    ],
  };
}

/** One computer opens the day, sells R$ 30 in cash and R$ 15 in Pix, and goes home. */
async function seedOpenDay() {
  const paired = await server.call<{ token: string }>('POST', '/api/pair', {
    body: { code: await server.pairingCode(), name: 'Caixa 1' },
  });
  expect(paired.status).toBe(200);
  const pushed = await server.call('POST', '/api/sync/push', {
    token: paired.body.token,
    body: {
      ops: [
        {
          opId: id('op'),
          type: 'day.open',
          dayId: DAY_ID,
          openingFloatCents: 5000,
          openedBy: 'Maria',
          openedAt: T0,
        },
        sale(1, 3000, 'cash'),
        sale(2, 1500, 'pix'),
      ],
      pending: 0,
      clientTime: server.clock.now,
    },
  });
  expect(pushed.status).toBe(200);
}

beforeEach(async () => {
  server = await startTestServer();
});

describe('entering the panel', () => {
  it('refuses a wrong password in plain words and opens with the right one', async () => {
    const user = userEvent.setup();
    openPanel('/admin', { signedIn: false });

    const password = await screen.findByLabelText('Senha do painel');
    await user.type(password, 'senha-errada-000');
    await user.click(screen.getByRole('button', { name: 'Entrar' }));
    expect((await pageAlert()).textContent).toBe('Senha errada. Confira e tente de novo.');
    expect(screen.queryByRole('heading', { name: 'Hoje' })).toBeNull();

    await user.type(screen.getByLabelText('Senha do painel'), ADMIN_PASSWORD);
    await user.click(screen.getByRole('button', { name: 'Entrar' }));
    expect(await screen.findByRole('heading', { name: 'Hoje' })).toBeDefined();
    expect((await screen.findByTestId('today-state')).textContent).toBe(
      'O caixa ainda não abriu hoje.',
    );
  });

  it('warns when few tries are left, then asks to wait', async () => {
    const user = userEvent.setup();
    openPanel('/admin', { signedIn: false });
    const attempt = async () => {
      await user.type(await screen.findByLabelText('Senha do painel'), 'senha-errada-000');
      await user.click(screen.getByRole('button', { name: 'Entrar' }));
      await waitFor(() => expect(screen.getByRole('button', { name: 'Entrar' })).toBeDefined());
      return (await pageAlert()).textContent;
    };
    expect(await attempt()).toBe('Senha errada. Confira e tente de novo.');
    expect(await attempt()).toBe('Senha errada. Confira e tente de novo.');
    expect(await attempt()).toMatch(/Restam 2 tentativas/);
    expect(await attempt()).toMatch(/Resta 1 tentativa/);
    expect(await attempt()).toMatch(/esperar 1 hora/);
    // Even the right password waits now.
    await user.type(screen.getByLabelText('Senha do painel'), ADMIN_PASSWORD);
    await user.click(screen.getByRole('button', { name: 'Entrar' }));
    expect((await pageAlert()).textContent).toMatch(/Espere \d+ minutos/);
  });

  it('goes back to the password when the entry is no longer valid', async () => {
    const user = userEvent.setup();
    openPanel('/admin', { signedIn: true });
    expect(await screen.findByRole('heading', { name: 'Hoje' })).toBeDefined();
    // Another device changed the password: every entry is over.
    const changed = await server.call('POST', '/api/admin/password', {
      admin: true,
      body: { newPassword: 'outra-senha-bem-longa' },
    });
    expect(changed.status).toBe(200);
    const sections = screen.getByRole('navigation', { name: 'Seções do painel' });
    await user.click(within(sections).getByRole('link', { name: 'Faixas' }));
    expect(await screen.findByLabelText('Senha do painel')).toBeDefined();
    expect(within(screen.getByRole('main')).getByRole('status').textContent).toMatch(/venceu/);
  });
});

describe('password of the panel', () => {
  it('asks for 14 characters, suggests a phrase and then changes it', async () => {
    const user = userEvent.setup();
    openPanel('/admin/config', { signedIn: true });
    const next = await screen.findByLabelText('Senha nova');
    const hint = document.getElementById(next.getAttribute('aria-describedby') ?? '');
    expect(hint?.textContent).toContain(
      "Pelo menos 14 caracteres: use uma frase, por exemplo 'bazar casa transitória 2027'",
    );
    const change = async (password: string) => {
      await user.clear(next);
      await user.type(next, password);
      await user.clear(screen.getByLabelText('Repita a senha nova'));
      await user.type(screen.getByLabelText('Repita a senha nova'), password);
      await user.click(screen.getByRole('button', { name: 'Trocar a senha' }));
    };
    await user.type(screen.getByLabelText('Senha atual'), ADMIN_PASSWORD);
    await change('treze letras!');
    expect((await pageAlert()).textContent).toMatch(/pelo menos 14 caracteres/);
    await change('catorze letras');
    expect(await screen.findByText(/Senha alterada/)).toBeDefined();
    const entered = await server.call('POST', '/api/admin/login', {
      body: { password: 'catorze letras' },
    });
    expect(entered.status).toBe(200);
  });
});

describe('name of the bazaar', () => {
  it('is a setting of the panel, shown in its frame and sent to the computers', async () => {
    const user = userEvent.setup();
    openPanel('/admin/config', { signedIn: true });
    const name = await screen.findByLabelText('Nome');
    expect((name as HTMLInputElement).value).toBe('Bazar Casa Transitória');
    await user.clear(name);
    await user.click(screen.getByRole('button', { name: 'Salvar nome' }));
    expect((await pageAlert()).textContent).toBe('Escreva o nome do bazar.');
    await user.type(name, 'Bazar Beneficente');
    await user.click(screen.getByRole('button', { name: 'Salvar nome' }));
    expect(await screen.findByText(/Nome salvo/)).toBeDefined();
    expect(within(screen.getByRole('banner')).getByText('Bazar Beneficente')).toBeDefined();
    const stored = await server.call<{ settings: { storeName: string } }>(
      'GET',
      '/api/admin/settings',
      { admin: true },
    );
    expect(stored.body.settings.storeName).toBe('Bazar Beneficente');
  });
});

describe('price tiers', () => {
  it('warns about the labels and the print-shop tags before changing a price', async () => {
    const user = userEvent.setup();
    openPanel('/admin/faixas', { signedIn: true });

    await user.click(await screen.findByRole('button', { name: 'Editar faixa R$ 10 (BZ002)' }));
    const value = screen.getByLabelText('Valor');
    await user.clear(value);
    await user.type(value, '12');
    await user.click(screen.getByRole('button', { name: 'Salvar' }));

    const warning = await screen.findByRole('dialog', { name: 'Mudar o valor desta faixa?' });
    const text = (warning.textContent ?? '').replaceAll('\u00a0', ' ');
    expect(text).toContain('As etiquetas já impressas desta faixa mostram R$ 10,00.');
    expect(text).toContain('As tags da gráfica desta faixa mostram R$ 10,00.');
    // Nothing changed yet.
    const before = await server.call<{ tiers: PriceTier[] }>('GET', '/api/admin/tiers', {
      admin: true,
    });
    expect(before.body.tiers.find((tier) => tier.code === 'BZ002')?.priceCents).toBe(1000);

    await user.click(within(warning).getByRole('button', { name: 'Mudar mesmo assim' }));
    await waitFor(async () => {
      const after = await server.call<{ tiers: PriceTier[] }>('GET', '/api/admin/tiers', {
        admin: true,
      });
      expect(after.body.tiers.find((tier) => tier.code === 'BZ002')?.priceCents).toBe(1200);
      expect(after.body.tiers).toHaveLength(5);
    });
    expect(await screen.findByText(/Valor da faixa alterado/)).toBeDefined();
  });
});

describe('a day forgotten open', () => {
  it('is shown the next day and can be closed from the panel without counting', async () => {
    await seedOpenDay();
    server.advance(24 * 60 * 60 * 1000);
    await server.login();
    const user = userEvent.setup();
    openPanel('/admin', { signedIn: true });

    await user.click(await screen.findByRole('link', { name: 'Ver e fechar esse dia' }));
    expect(await screen.findByRole('heading', { name: 'Dia 15/12/2026' })).toBeDefined();
    expect(screen.getByRole('heading', { name: 'Vendas (2)' })).toBeDefined();

    // The name is the only thing that cannot stay blank.
    await user.click(screen.getByRole('button', { name: 'Conferir' }));
    expect((await pageAlert()).textContent).toMatch(/Escreva o seu nome/);
    expect(screen.getByRole('button', { name: 'Fechar o dia' })).toHaveProperty('disabled', true);

    await user.type(screen.getByLabelText('Quem está fechando'), 'Coordenação');
    await user.type(screen.getByLabelText(/Total de Pix conferido/), '15');
    await user.click(screen.getByRole('button', { name: 'Conferir' }));
    expect(await screen.findByTestId('close-preview')).toBeDefined();

    await user.click(screen.getByRole('button', { name: 'Fechar o dia' }));
    const confirm = await screen.findByRole('dialog', { name: 'Fechar este dia?' });
    await user.click(within(confirm).getByRole('button', { name: 'Fechar o dia' }));

    expect(await screen.findByText('Dia fechado.')).toBeDefined();
    expect(await screen.findByRole('heading', { name: 'Conferência do fechamento' })).toBeDefined();
    const stored = await server.call<{
      day: { closedAt: string | null; closedBy: string; countedCashCents: number | null };
      summary: { grossCents: number };
    }>('GET', `/api/admin/days/${DAY_ID}`, { admin: true });
    expect(stored.body.day.closedAt).not.toBeNull();
    expect(stored.body.day.closedBy).toBe('Coordenação');
    expect(stored.body.day.countedCashCents).toBeNull();
    expect(stored.body.summary.grossCents).toBe(4500);
  });

  it('does not offer to close the day that is still going on', async () => {
    await seedOpenDay();
    openPanel(`/admin/dias/${DAY_ID}`, { signedIn: true });
    expect(await screen.findByRole('heading', { name: 'Dia 15/12/2026' })).toBeDefined();
    expect(screen.getByText(/O dia de hoje ainda está aberto/)).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Fechar o dia' })).toBeNull();
  });
});
