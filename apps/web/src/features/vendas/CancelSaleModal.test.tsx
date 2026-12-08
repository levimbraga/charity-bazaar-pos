// @vitest-environment jsdom
import 'fake-indexeddb/auto'; // must come before anything that opens the database
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../../components/Toast';
import { finalizeSale, getSaleDetail } from '../../db/repo/salesRepo';
import { openSession } from '../../db/repo/sessionsRepo';
import { addCustom, emptyCart } from '@caixa/domain/cart';
import { addPayment } from '@caixa/domain/payment';
import type { Sale } from '@caixa/domain/v1/types';
import { at, resetDb } from '../../test/db';
import { T0 } from '@caixa/domain/v1/test/factories';
import { CancelSaleModal } from './CancelSaleModal';

let sale: Sale;

beforeEach(async () => {
  await resetDb();
  await openSession({ registerName: 'Caixa 1', operatorName: 'Maria', openingFloatCents: 0 }, T0);
  const cart = addPayment(addCustom(emptyCart(), 3700, 'line-1'), { method: 'pix' });
  sale = await finalizeSale(cart, at(1000));
});

const dialogAlert = () => within(screen.getByRole('dialog')).getByRole('alert');

function renderModal() {
  const onCancelled = vi.fn();
  render(
    <ToastProvider>
      <CancelSaleModal sale={sale} onClose={() => undefined} onCancelled={onCancelled} />
    </ToastProvider>,
  );
  return { onCancelled, user: userEvent.setup() };
}

describe('CancelSaleModal', () => {
  it('asks the question with the sale number and amount', () => {
    renderModal();
    expect(screen.getByRole('dialog').getAttribute('aria-labelledby')).toBeTruthy();
    expect(screen.getByRole('heading').textContent?.replace(/\s/g, ' ')).toBe(
      'Cancelar a venda 1 de R$ 37,00?',
    );
  });

  it('does not cancel without a reason', async () => {
    const { user, onCancelled } = renderModal();
    await user.click(screen.getByRole('button', { name: 'Cancelar venda' }));
    expect(dialogAlert().textContent).toBe('Escolha o motivo do cancelamento.');
    expect(onCancelled).not.toHaveBeenCalled();
    expect((await getSaleDetail(sale.id))?.sale.status).toBe('completed');
  });

  it('requires at least 3 letters for "Outro…"', async () => {
    const { user, onCancelled } = renderModal();
    await user.click(screen.getByRole('button', { name: 'Outro…' }));
    await user.type(screen.getByLabelText('Escreva o motivo'), 'ab');
    await user.click(screen.getByRole('button', { name: 'Cancelar venda' }));
    expect(dialogAlert().textContent).toContain('Escreva o motivo');
    expect(onCancelled).not.toHaveBeenCalled();
  });

  it('cancels with a quick reason and keeps the sale in the database', async () => {
    const { user, onCancelled } = renderModal();
    await user.click(screen.getByRole('button', { name: 'Valor errado' }));
    await user.click(screen.getByRole('button', { name: 'Cancelar venda' }));
    await waitFor(() => expect(onCancelled).toHaveBeenCalledOnce());
    const detail = await getSaleDetail(sale.id);
    expect(detail?.sale.status).toBe('cancelled');
    expect(detail?.sale.cancelReason).toBe('Valor errado');
    expect(detail?.items).toHaveLength(1);
    expect(detail?.payments).toHaveLength(1);
  });

  it('cancels with a typed reason', async () => {
    const { user, onCancelled } = renderModal();
    await user.click(screen.getByRole('button', { name: 'Outro…' }));
    await user.type(screen.getByLabelText('Escreva o motivo'), '  Cobrado em dobro  {Enter}');
    await waitFor(() => expect(onCancelled).toHaveBeenCalledOnce());
    expect((await getSaleDetail(sale.id))?.sale.cancelReason).toBe('Cobrado em dobro');
  });
});
