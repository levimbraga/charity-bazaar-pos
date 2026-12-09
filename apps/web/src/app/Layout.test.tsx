// @vitest-environment jsdom
// The update prompt must never reload the app in the middle of a sale (spec 19).
import 'fake-indexeddb/auto'; // must come before anything that opens the database
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../components/Toast';
import { saveDraft } from '../db/repo/draftRepo';
import { SETTING_KEYS, setSetting } from '../db/repo/settingsRepo';
import { listTiers } from '../db/repo/tiersRepo';
import { addTier, emptyCart } from '@charity-bazaar-pos/domain/cart';
import { nowIso } from '../lib/format';
import { ageOutbox, at, emptyOutbox, resetDb, resetSellingDb } from '../test/db';
import { CartProvider } from './CartProvider';
import { useCart } from './cartContext';
import { Layout } from './Layout';

const pwa = vi.hoisted(() => ({ needRefresh: true, update: vi.fn(() => Promise.resolve()) }));
vi.mock('./pwa', () => ({ usePwaUpdate: () => pwa }));

function ClearButton() {
  const { apply } = useCart();
  return (
    <button type="button" onClick={() => apply(() => emptyCart())}>
      test: clear cart
    </button>
  );
}

function renderLayout() {
  render(
    <ToastProvider>
      <CartProvider>
        <MemoryRouter>
          <Routes>
            <Route element={<Layout />}>
              <Route index element={<ClearButton />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </CartProvider>
    </ToastProvider>,
  );
}

beforeEach(async () => {
  await resetSellingDb(nowIso());
  pwa.needRefresh = true;
  pwa.update.mockClear();
});

describe('update notice', () => {
  it('cannot update while there are pieces in the cart; can as soon as it is empty', async () => {
    const tier = (await listTiers())[0]!;
    await saveDraft(addTier(emptyCart(), tier, 'line-1'), at(1000));
    renderLayout();

    const button = await screen.findByRole('button', { name: 'Atualizar agora' });
    await waitFor(() => expect(button).toHaveProperty('disabled', true));
    expect(screen.getByText('Termine a venda para atualizar.')).toBeTruthy();
    await userEvent.click(button);
    expect(pwa.update).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole('button', { name: 'test: clear cart' }));
    await waitFor(() => expect(button).toHaveProperty('disabled', false));
    await userEvent.click(button);
    expect(pwa.update).toHaveBeenCalledOnce();
  });

  it('is not shown when there is no new version', async () => {
    pwa.needRefresh = false;
    renderLayout();
    await screen.findByRole('navigation', { name: 'Principal' });
    expect(screen.queryByText('Nova versão disponível.')).toBeNull();
  });
});

describe('who is at the register', () => {
  it('shows the computer, the operator and the synchronisation state', async () => {
    pwa.needRefresh = false;
    renderLayout();
    await waitFor(() =>
      expect(screen.getByRole('banner').textContent).toContain('Caixa 1 · Operador: Maria'),
    );
    // One operation (the opening of the day) is waiting to be sent.
    expect((await screen.findByTestId('sync-indicator')).textContent).toContain('1 a enviar');
  });

  it('another person takes over with "Trocar"', async () => {
    pwa.needRefresh = false;
    renderLayout();
    await userEvent.click(await screen.findByRole('button', { name: 'Trocar' }));
    const dialog = await screen.findByRole('dialog', { name: 'Trocar operador' });
    await userEvent.type(within(dialog).getByLabelText('Nome de quem vai atender'), 'Joana');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Trocar' }));
    await waitFor(() =>
      expect(screen.getByRole('banner').textContent).toContain('Caixa 1 · Operador: Joana'),
    );
  });

  it('a computer removed in the panel says so and offers to link it again', async () => {
    pwa.needRefresh = false;
    await setSetting(SETTING_KEYS.syncBlocked, 'terminal_revoked');
    renderLayout();
    expect(await screen.findByText(/foi retirado do bazar/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Ligar de novo com um código' })).toBeTruthy();
    expect((await screen.findByTestId('sync-indicator')).textContent).toContain(
      'Retirado do bazar · 1 a enviar',
    );
  });
});

describe('records that were not sent yet', () => {
  const leave = () => {
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  };

  it('asks before the window closes and explains to whoever stays', async () => {
    pwa.needRefresh = false;
    renderLayout();
    await screen.findByText(/1 a enviar/);
    await waitFor(() => expect(leave()).toBe(true));
    expect(
      (await screen.findAllByText(/Falta enviar 1 venda ou anotação\. Espere aparecer/)).length,
    ).toBeGreaterThan(0);
  });

  it('does not ask when everything was sent', async () => {
    pwa.needRefresh = false;
    await emptyOutbox();
    renderLayout();
    await screen.findByText('✓ Sincronizado');
    expect(leave()).toBe(false);
  });

  it('warns in the bar after five minutes without sending', async () => {
    pwa.needRefresh = false;
    await ageOutbox(6);
    renderLayout();
    expect((await screen.findByTestId('late-notice')).textContent).toContain(
      '1 venda ou anotação só neste computador há 6 min. Não limpe os dados do navegador.',
    );
    const indicator = screen.getByTestId('sync-indicator');
    expect(indicator.dataset.sync).toBe('late');
    expect(indicator.textContent).toBe('⚠ 1 a enviar há 6 min');
  });
});

describe('a computer that was never linked', () => {
  it('shows the pairing screen instead of the register, and no menu', async () => {
    pwa.needRefresh = false;
    await resetDb();
    renderLayout();
    expect(
      await screen.findByRole('heading', { name: 'Ligar este computador ao bazar' }),
    ).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Vender' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'test: clear cart' })).toBeNull();
  });
});
