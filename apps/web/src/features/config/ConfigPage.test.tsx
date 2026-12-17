// @vitest-environment jsdom
// Configurações on a terminal: PIN gate, read-only price tiers and what belongs
// to this computer, against the real database.
import 'fake-indexeddb/auto'; // must come before anything that opens the database
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';
import { CartProvider } from '../../app/CartProvider';
import { ToastProvider } from '../../components/Toast';
import { SETTING_KEYS, setSetting } from '../../db/repo/settingsRepo';
import { EMPTY_SUPPORT } from '@charity-bazaar-pos/domain/support';
import type { SharedSettings } from '@charity-bazaar-pos/domain/sync';
import { hashPin } from '../../lib/pin';
import { resetPairedDb } from '../../test/db';
import ConfigPage from './ConfigPage';

beforeEach(() => resetPairedDb());

function renderPage() {
  render(
    <MemoryRouter>
      <ToastProvider>
        <CartProvider>
          <ConfigPage />
        </CartProvider>
      </ToastProvider>
    </MemoryRouter>,
  );
}

async function unlock(pin = '1234') {
  await screen.findByRole('group', { name: /Digite o PIN/ });
  await userEvent.keyboard(pin);
}

async function setPanelPin(pin: string): Promise<void> {
  const shared: SharedSettings = {
    pinHash: await hashPin(pin),
    storeName: 'Bazar de Exemplo',
    contacts: { whatsapp: '', facebook: '', instagram: '' },
    tagWidthMm: 49.8,
    tagHeightMm: 84.9,
    support: EMPTY_SUPPORT,
  };
  await setSetting(SETTING_KEYS.shared, shared);
}

describe('PIN gate', () => {
  it('shows nothing of the settings before the PIN and refuses a wrong one', async () => {
    renderPage();
    await unlock('0000');
    expect(await screen.findByText('PIN incorreto. Tente de novo.')).toBeTruthy();
    expect(screen.queryByRole('navigation', { name: 'Seções das configurações' })).toBeNull();
  });

  it('opens with the default PIN and says who can change it', async () => {
    renderPage();
    expect(await screen.findByText(/O PIN inicial é/)).toBeTruthy();
    await unlock();
    expect(await screen.findByText(/O PIN ainda é o padrão \(1234\)/)).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Faixas de preço' })).toBeTruthy();
  });

  it('the PIN chosen in the panel replaces the default one', async () => {
    await setPanelPin('8642');
    renderPage();
    await screen.findByRole('group', { name: /Digite o PIN/ });
    expect(screen.queryByText(/O PIN inicial é/)).toBeNull();
    await unlock('1234');
    expect(await screen.findByText('PIN incorreto. Tente de novo.')).toBeTruthy();
    await unlock('8642');
    await screen.findByRole('heading', { name: 'Faixas de preço' });
    expect(screen.queryByText(/O PIN ainda é o padrão/)).toBeNull();
  });
});

describe('what a terminal can and cannot do', () => {
  it('lists the official tiers without any way to change them', async () => {
    renderPage();
    await unlock();
    const row = (await screen.findByText('BZ003')).closest('tr')!;
    expect(within(row).getByText('Verde')).toBeTruthy();
    expect(within(row).queryByRole('button')).toBeNull();
    expect(screen.getAllByRole('row')).toHaveLength(6); // header + BZ001..BZ005
    expect(screen.queryByRole('button', { name: /Nova faixa|Editar|Desativar|Ativar/ })).toBeNull();
    expect(
      screen.getByText(/Quem cria ou muda uma faixa é a\s+responsável, no painel/),
    ).toBeTruthy();
  });

  it('shows which computer this is and the letter of its sales', async () => {
    renderPage();
    await unlock();
    await userEvent.click(await screen.findByRole('button', { name: 'Este computador' }));
    const section = screen.getByRole('region', { name: 'Este computador' });
    expect(section.textContent).toContain('Nome: Caixa 1');
    expect(section.textContent).toContain('A-1, A-2');
  });

  it('offers a local copy and spreadsheets, but no restore', async () => {
    renderPage();
    await unlock();
    await userEvent.click(await screen.findByRole('button', { name: 'Cópia e planilhas' }));
    expect(screen.getByRole('button', { name: 'Fazer cópia deste computador' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Baixar vendas (CSV)' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Restaurar/ })).toBeNull();
  });
});
