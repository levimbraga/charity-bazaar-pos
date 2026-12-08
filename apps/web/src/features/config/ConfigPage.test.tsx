// @vitest-environment jsdom
// Configurações: PIN gate, price tiers and restore, against the real database.
import 'fake-indexeddb/auto'; // must come before anything that opens the database
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CartProvider } from '../../app/CartProvider';
import { ToastProvider } from '../../components/Toast';
import { exportBackup } from '../../db/repo/backupRepo';
import { openSession } from '../../db/repo/sessionsRepo';
import { changePin, getAppSettings, setRegisterName } from '../../db/repo/settingsRepo';
import { listTiers } from '../../db/repo/tiersRepo';
import { at, resetDb } from '../../test/db';
import { T0 } from '@caixa/domain/v1/test/factories';
import ConfigPage from './ConfigPage';
import { RestoreModal } from './RestoreModal';

beforeEach(resetDb);

const plain = (text: string | null | undefined) => (text ?? '').replace(/\s/g, ' ');

function renderPage() {
  render(
    <ToastProvider>
      <CartProvider>
        <ConfigPage />
      </CartProvider>
    </ToastProvider>,
  );
}

async function unlock(pin = '1234') {
  await screen.findByRole('group', { name: /Digite o PIN/ });
  await userEvent.keyboard(pin);
}

describe('PIN gate', () => {
  it('shows nothing of the settings before the PIN and refuses a wrong one', async () => {
    renderPage();
    await unlock('0000');
    expect(await screen.findByText('PIN incorreto. Tente de novo.')).toBeTruthy();
    expect(screen.queryByRole('navigation', { name: 'Seções das configurações' })).toBeNull();
  });

  it('opens with the default PIN and asks to change it', async () => {
    renderPage();
    expect(await screen.findByText(/O PIN inicial é/)).toBeTruthy();
    await unlock();
    expect(await screen.findByText(/Troque o PIN padrão \(1234\)/)).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Faixas de preço' })).toBeTruthy();
  });

  it('with a changed PIN there is no hint and no banner', async () => {
    await changePin('8642');
    renderPage();
    await screen.findByRole('group', { name: /Digite o PIN/ });
    expect(screen.queryByText(/O PIN inicial é/)).toBeNull();
    await unlock('8642');
    await screen.findByRole('heading', { name: 'Faixas de preço' });
    expect(screen.queryByText(/Troque o PIN padrão/)).toBeNull();
  });
});

describe('price tiers', () => {
  it('changing a price warns about printed labels and can create a new tier instead', async () => {
    renderPage();
    await unlock();
    const row = (await screen.findByText('BZ003')).closest('tr')!;
    await userEvent.click(within(row).getByRole('button', { name: /^Editar/ }));
    const form = await screen.findByRole('dialog', { name: 'Editar faixa BZ003' });
    const price = within(form).getByLabelText('Valor');
    await userEvent.clear(price);
    await userEvent.type(price, '12');
    await userEvent.click(within(form).getByRole('button', { name: 'Salvar' }));

    const warning = await screen.findByRole('dialog', { name: 'Mudar o valor desta faixa?' });
    expect(plain(warning.textContent)).toContain(
      'As etiquetas já impressas desta faixa mostram R$ 10,00. Se mudar o valor, troque as etiquetas ou crie uma faixa nova.',
    );
    await userEvent.click(within(warning).getByRole('button', { name: 'Criar faixa nova' }));

    await waitFor(async () => {
      const tiers = await listTiers();
      expect(tiers.find((tier) => tier.code === 'BZ003')!.priceCents).toBe(1000);
      expect(tiers.some((tier) => tier.priceCents === 1200 && tier.code !== 'BZ003')).toBe(true);
    });
  });

  it('"Mudar mesmo assim" changes the price and keeps the code', async () => {
    renderPage();
    await unlock();
    const row = (await screen.findByText('BZ002')).closest('tr')!;
    await userEvent.click(within(row).getByRole('button', { name: /^Editar/ }));
    const form = await screen.findByRole('dialog', { name: 'Editar faixa BZ002' });
    const price = within(form).getByLabelText('Valor');
    await userEvent.clear(price);
    await userEvent.type(price, '6,50');
    await userEvent.click(within(form).getByRole('button', { name: 'Salvar' }));
    const warning = await screen.findByRole('dialog', { name: 'Mudar o valor desta faixa?' });
    await userEvent.click(within(warning).getByRole('button', { name: 'Mudar mesmo assim' }));
    await waitFor(async () => {
      const tier = (await listTiers()).find((candidate) => candidate.code === 'BZ002')!;
      expect(tier.priceCents).toBe(650);
      expect(tier.isExample).toBe(false);
    });
  });

  it('the example banner goes away when the values are confirmed', async () => {
    renderPage();
    await unlock();
    expect(await screen.findByText(/Estes valores são exemplos/)).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Os valores já estão certos' }));
    await waitFor(() => expect(screen.queryByText(/Estes valores são exemplos/)).toBeNull());
  });
});

describe('restore', () => {
  it('shows the summary and only restores after RESTAURAR is typed', async () => {
    await openSession({ registerName: 'Caixa 1', operatorName: 'Maria', openingFloatCents: 0 }, T0);
    await setRegisterName('Caixa antigo');
    const backup = await exportBackup(at(1000), '0.1.0');
    await setRegisterName('Caixa novo');
    const onRestored = vi.fn();
    render(
      <ToastProvider>
        <RestoreModal
          backup={backup}
          fileName="backup.json"
          onClose={() => undefined}
          onRestored={onRestored}
        />
      </ToastProvider>,
    );
    const dialog = screen.getByRole('dialog', { name: 'Restaurar este backup?' });
    expect(plain(within(dialog).getByTestId('backup-summary').textContent)).toBe(
      'Contém 1 abertura de caixa, 0 vendas, 7 faixas de preço e 2 modelos de etiqueta.',
    );
    const confirm = within(dialog).getByRole('button', { name: 'Restaurar backup' });
    expect(confirm).toHaveProperty('disabled', true);

    const field = within(dialog).getByLabelText(/Para confirmar, digite RESTAURAR/);
    await userEvent.type(field, 'restaura');
    expect(confirm).toHaveProperty('disabled', true);
    await userEvent.type(field, 'r');
    expect(confirm).toHaveProperty('disabled', false);
    await userEvent.click(confirm);

    await waitFor(() => expect(onRestored).toHaveBeenCalledOnce());
    expect((await getAppSettings()).registerName).toBe('Caixa antigo');
  });
});
