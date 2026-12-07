// @vitest-environment jsdom
// Component tests of the Caixa screen with the real cart, database (fake-indexeddb)
// and scan guard. The scanner is simulated the way it really works: a fast burst
// of key events on whatever has the focus, ending with Enter.
import 'fake-indexeddb/auto'; // must come before anything that opens the database
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CartProvider } from '../../app/CartProvider';
import { ToastProvider } from '../../components/Toast';
import { getDraft } from '../../db/repo/draftRepo';
import { getSessionSalesData, listSalesBySession } from '../../db/repo/salesRepo';
import { openSession } from '../../db/repo/sessionsRepo';
import { listTiers } from '../../db/repo/tiersRepo';
import type { PriceTier } from '../../domain/types';
import { setAudioEnabled } from '../../lib/audio';
import { installScanGuard, resetScanGuardForTests } from '../../lib/scanGuard';
import { simulateScan } from '../../lib/simulateScan';
import { resetDb } from '../../test/db';
import { T0 } from '../../test/factories';
import { SaleScreen } from './SaleScreen';

let tiers: PriceTier[];
let sessionId: string;

beforeEach(async () => {
  await resetDb();
  const session = await openSession(
    { registerName: 'Caixa 1', operatorName: 'Maria', openingFloatCents: 5000 },
    T0,
  );
  sessionId = session.id;
  tiers = await listTiers();
  setAudioEnabled(false);
  installScanGuard();
});

afterEach(() => {
  resetScanGuardForTests();
});

async function renderScreen() {
  render(
    <ToastProvider>
      <CartProvider>
        <SaleScreen tiers={tiers} />
      </CartProvider>
    </ToastProvider>,
  );
  // The draft cart is read from the database before the screen is usable.
  await waitFor(() => expect(document.activeElement).toBe(scanField()));
}

const scanField = () =>
  screen.getByLabelText<HTMLInputElement>('Leia a etiqueta ou digite o código');
/** Intl puts a no-break space after R$; compare with ordinary spaces. */
const plain = (text: string | null | undefined) => (text ?? '').replace(/\s/g, ' ');
const totalText = () => plain(screen.getByTestId('cart-total').textContent);
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('scanner on the Caixa screen', () => {
  it('adds the piece when a label is read', async () => {
    await renderScreen();
    await simulateScan('BZ003');
    await waitFor(() => expect(totalText()).toBe('R$ 10,00'));
    expect(screen.getByText('1 peça')).toBeTruthy();
    expect(scanField().value).toBe('');
  });

  it('reading the same label twice makes quantity 2 on one line', async () => {
    await renderScreen();
    await simulateScan('BZ003');
    await simulateScan('BZ003');
    await waitFor(() => expect(totalText()).toBe('R$ 20,00'));
    expect(screen.getAllByRole('button', { name: /^Remover/ })).toHaveLength(1);
    expect(screen.getByText('2 peças')).toBeTruthy();
  });

  it('accepts lower case and stray spaces from the scanner', async () => {
    await renderScreen();
    await simulateScan(' bz002 ');
    await waitFor(() => expect(totalText()).toBe('R$ 5,00'));
  });

  it('shows an error for an unknown code and adds nothing', async () => {
    await renderScreen();
    await simulateScan('XYZ999');
    expect(await screen.findByText('Etiqueta não reconhecida: XYZ999')).toBeTruthy();
    expect(totalText()).toBe('R$ 0,00');
    expect(document.activeElement).toBe(scanField());
  });

  it('keeps the cart in the database after every read', async () => {
    await renderScreen();
    await simulateScan('BZ001');
    await simulateScan('BZ007');
    await waitFor(async () => expect((await getDraft()).lines).toHaveLength(2));
  });

  it('a read with the focus on a button is still a normal read', async () => {
    await renderScreen();
    await simulateScan('BZ003');
    screen.getByRole('button', { name: /^PAGAR/ }).focus();
    await simulateScan('BZ002');
    await waitFor(() => expect(totalText()).toBe('R$ 15,00'));
    // The Enter of the scanner did not "click" PAGAR.
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('reader that ends with Enter twice (CR+LF)', () => {
  it('adds the piece once and does nothing else', async () => {
    await renderScreen();
    await simulateScan('BZ003', 4, ['Enter', 'Enter']);
    await waitFor(() => expect(totalText()).toBe('R$ 10,00'));
    await pause(50);
    expect(screen.getByText('1 peça')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByText(/Etiqueta não reconhecida/)).toBeNull();
  });
});

describe('scanner while the payment window is open', () => {
  async function openPaymentInCash() {
    const user = userEvent.setup();
    await renderScreen();
    await simulateScan('BZ003');
    await waitFor(() => expect(totalText()).toBe('R$ 10,00'));
    await user.keyboard('{F4}');
    const dialog = await screen.findByRole('dialog', { name: 'Pagamento' });
    await user.click(within(dialog).getByRole('button', { name: /^Dinheiro/ }));
    const received = await within(dialog).findByLabelText<HTMLInputElement>(
      'Dinheiro — valor recebido',
    );
    await waitFor(() => expect(document.activeElement).toBe(received));
    return { user, dialog, received };
  }

  it('a label read does not change the amount received and does not finalize', async () => {
    const { user, received } = await openPaymentInCash();
    await user.type(received, '20');
    await pause(80); // a person waits before the next customer's label is read by mistake
    await simulateScan('BZ003');

    expect(received.value).toBe('20');
    expect(await screen.findByText('Feche esta janela antes de ler etiquetas.')).toBeTruthy();
    expect(screen.getByRole('dialog', { name: 'Pagamento' })).toBeTruthy();
    expect(await listSalesBySession(sessionId)).toHaveLength(0);
    // Nothing was added to the sale either.
    expect((await getDraft()).lines).toHaveLength(1);
    expect((await getDraft()).lines[0]?.qty).toBe(1);
  });

  // Review finding: scanners set to CR+LF press Enter twice; the second one used to reach the window.
  it('a reader that sends Enter twice still cannot finalize the sale', async () => {
    const { user, received } = await openPaymentInCash();
    await user.type(received, '20');
    await pause(80);
    await simulateScan('BZ003', 4, ['Enter', 'Enter']);
    await pause(50);

    expect(received.value).toBe('20');
    expect(screen.getByRole('dialog', { name: 'Pagamento' })).toBeTruthy();
    expect(await listSalesBySession(sessionId)).toHaveLength(0);
  });

  it('a numeric barcode does not become the amount received', async () => {
    const { received } = await openPaymentInCash();
    await simulateScan('7891234567895');
    expect(received.value).toBe('');
    expect(await listSalesBySession(sessionId)).toHaveLength(0);
    expect((await getDraft()).payments).toHaveLength(0);
  });

  it('a numeric barcode does not trigger the 1-4 payment shortcuts', async () => {
    const user = userEvent.setup();
    await renderScreen();
    await simulateScan('BZ003');
    await waitFor(() => expect(totalText()).toBe('R$ 10,00'));
    await user.keyboard('{F4}');
    const dialog = await screen.findByRole('dialog', { name: 'Pagamento' });
    await pause(80);
    await simulateScan('2000123');
    await pause(120);
    expect((await getDraft()).payments).toHaveLength(0);
    expect(within(dialog).queryByText(/na maquininha/)).toBeNull();
    expect(await listSalesBySession(sessionId)).toHaveLength(0);
  });

  it('the shortcut still works for a person: 2 chooses Débito, Enter finalizes', async () => {
    const user = userEvent.setup();
    await renderScreen();
    await simulateScan('BZ003');
    await waitFor(() => expect(totalText()).toBe('R$ 10,00'));
    await user.keyboard('{F4}');
    const dialog = await screen.findByRole('dialog', { name: 'Pagamento' });
    await pause(80);
    await user.keyboard('2');
    expect(await within(dialog).findByText('Passe R$ 10,00 na maquininha (débito).')).toBeTruthy();
    await user.keyboard('{Enter}');
    expect(await screen.findByText(/Venda 1 registrada/)).toBeTruthy();
    const { sales, payments } = await getSessionSalesData(sessionId);
    expect(sales).toHaveLength(1);
    expect(payments.map((payment) => [payment.method, payment.amountCents])).toEqual([
      ['debit', 1000],
    ]);
    expect(totalText()).toBe('R$ 0,00');
  });

  it('cash with change: Enter finalizes and the change stays on screen', async () => {
    const { user, received } = await openPaymentInCash();
    await user.type(received, '50');
    expect(await screen.findByText('TROCO')).toBeTruthy();
    await pause(80);
    await user.keyboard('{Enter}');
    const banner = (await screen.findByText(/Venda 1 registrada/)).closest('[role="status"]');
    expect(plain(banner?.textContent)).toContain('Troco');
    expect(plain(banner?.textContent)).toContain('R$ 40,00');
    const { payments } = await getSessionSalesData(sessionId);
    expect(payments[0]).toMatchObject({
      method: 'cash',
      amountCents: 1000,
      receivedCents: 5000,
      changeCents: 4000,
    });
  });
});
