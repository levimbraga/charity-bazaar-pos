// @vitest-environment jsdom
// The update prompt must never reload the app in the middle of a sale (spec 19).
import 'fake-indexeddb/auto'; // must come before anything that opens the database
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../components/Toast';
import { saveDraft } from '../db/repo/draftRepo';
import { openSession } from '../db/repo/sessionsRepo';
import { markBackupDone } from '../db/repo/settingsRepo';
import { listTiers } from '../db/repo/tiersRepo';
import { addTier, emptyCart } from '@caixa/domain/cart';
import { at, resetDb } from '../test/db';
import { T0 } from '@caixa/domain/v1/test/factories';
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
  await resetDb();
  pwa.needRefresh = true;
  pwa.update.mockClear();
  await openSession({ registerName: 'Caixa 1', operatorName: 'Maria', openingFloatCents: 0 }, T0);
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

describe('backup reminder in the top bar', () => {
  it('appears only when the last backup is more than a week old', async () => {
    pwa.needRefresh = false;
    await markBackupDone(new Date(Date.now() - 2 * 86_400_000).toISOString());
    renderLayout();
    await screen.findByRole('navigation', { name: 'Principal' });
    expect(screen.queryByText(/não é feito um backup/)).toBeNull();

    await markBackupDone(new Date(Date.now() - 9 * 86_400_000).toISOString());
    expect(await screen.findByText('Faz mais de 7 dias que não é feito um backup.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Fazer backup nas Configurações' })).toBeTruthy();
  });
});
