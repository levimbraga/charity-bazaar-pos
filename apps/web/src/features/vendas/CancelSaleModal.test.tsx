// @vitest-environment jsdom
import 'fake-indexeddb/auto'; // must come before anything that opens the database
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../../components/Toast';
import { finalizeSale, getSaleDetail } from '../../db/repo/salesRepo';
import { addCustom, emptyCart } from '@charity-bazaar-pos/domain/cart';
import { addPayment } from '@charity-bazaar-pos/domain/payment';
import type { Payment, Sale } from '@charity-bazaar-pos/domain/types';
import { nowIso } from '../../lib/format';
import { resetSellingDb } from '../../test/db';
import { CancelSaleModal } from './CancelSaleModal';
import { refundText } from './refundText';

let sale: Sale;
let payments: Payment[];

beforeEach(async () => {
  // The modal cancels with the real clock, so the day is opened "today".
  await resetSellingDb(nowIso());
  const cart = addPayment(addCustom(emptyCart(), 3700, 'line-1'), { method: 'pix' });
  sale = await finalizeSale(cart, nowIso());
  payments = (await getSaleDetail(sale.id))?.payments ?? [];
});

const dialogAlert = () => within(screen.getByRole('dialog')).getByRole('alert');

function renderModal(terminalName: string | null = null) {
  const onCancelled = vi.fn();
  render(
    <ToastProvider>
      <CancelSaleModal
        sale={sale}
        payments={payments}
        terminalName={terminalName}
        onClose={() => undefined}
        onCancelled={onCancelled}
      />
    </ToastProvider>,
  );
  return { onCancelled, user: userEvent.setup() };
}

describe('CancelSaleModal', () => {
  it('asks the question with the sale number and amount', () => {
    renderModal();
    expect(screen.getByRole('dialog').getAttribute('aria-labelledby')).toBeTruthy();
    expect(screen.getByRole('heading').textContent?.replace(/\s/g, ' ')).toBe(
      'Cancelar a venda A-1 de R$ 37,00?',
    );
  });

  it('says what goes back to the customer, per form of payment', () => {
    renderModal();
    expect(screen.getByTestId('refund').textContent?.replace(/\s/g, ' ')).toBe(
      'Se o cliente já pagou: devolva R$ 37,00 por Pix.',
    );
    expect(
      refundText([
        { method: 'cash', amountCents: 1500 },
        { method: 'debit', amountCents: 2000 },
      ]).replace(/\s/g, ' '),
    ).toBe(
      'Se o cliente já pagou: devolva R$ 15,00 em dinheiro e estorne R$ 20,00 na maquininha (débito).',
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

  it('says where the sale was made when it is from another computer, and records who cancelled', async () => {
    const { user, onCancelled } = renderModal('Caixa 2');
    expect(screen.getByRole('dialog').textContent).toContain('Esta venda foi feita em Caixa 2');
    await user.click(screen.getByRole('button', { name: 'Valor errado' }));
    await user.click(screen.getByRole('button', { name: 'Cancelar venda' }));
    await waitFor(() => expect(onCancelled).toHaveBeenCalledOnce());
    expect((await getSaleDetail(sale.id))?.sale).toMatchObject({
      status: 'cancelled',
      cancelledByOperator: 'Maria',
      cancelledByTerminalId: 'term-0000000a',
    });
  });
});
