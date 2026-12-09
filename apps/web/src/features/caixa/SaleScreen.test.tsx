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
import { getDayData } from '../../db/repo/cashDaysRepo';
import { listTiers } from '../../db/repo/tiersRepo';
import type { PriceTier } from '@charity-bazaar-pos/domain/types';
import { setAudioEnabled } from '../../lib/audio';
import { installScanGuard, resetScanGuardForTests } from '../../lib/scanGuard';
import { simulateScan } from '../../lib/simulateScan';
import { nowIso } from '../../lib/format';
import { SEVEN_TIERS, resetSellingDb, setTiers } from '../../test/db';
import { SaleScreen } from './SaleScreen';

let tiers: PriceTier[];
let dayId: string;
const dayData = () => getDayData(dayId);
const salesOfDay = async () => (await dayData()).sales;

beforeEach(async () => {
  // The screen looks at the real clock, so the day is opened "today".
  dayId = (await resetSellingDb(nowIso())).id;
  await setTiers(SEVEN_TIERS);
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

describe('price buttons', () => {
  it('a tier with a name of its own still shows the price', async () => {
    tiers = tiers.map((tier) => (tier.code === 'BZ003' ? { ...tier, label: 'Calças' } : tier));
    await renderScreen();
    const button = screen.getByRole('button', { name: /Calças/ });
    expect(plain(button.textContent)).toBe('R$ 10Calças');
  });
});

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
    expect(await salesOfDay()).toHaveLength(0);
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
    expect(await salesOfDay()).toHaveLength(0);
  });

  it('a numeric barcode does not become the amount received', async () => {
    const { received } = await openPaymentInCash();
    await simulateScan('7891234567895');
    expect(received.value).toBe('');
    expect(await salesOfDay()).toHaveLength(0);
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
    expect(await salesOfDay()).toHaveLength(0);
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
    expect(await screen.findByText(/Venda A-1 registrada/)).toBeTruthy();
    const { sales, payments } = await dayData();
    expect(sales).toHaveLength(1);
    expect(payments.map((payment) => [payment.method, payment.amountCents])).toEqual([
      ['debit', 1000],
    ]);
    expect(totalText()).toBe('R$ 0,00');
  });

  // UX review blocker: a scanner with a 40-50 ms delay between keys is not a
  // "burst", and "BZ005" in the cash field used to become R$ 5,00 received.
  it('a slow reader does not turn a label into money received', async () => {
    const { received } = await openPaymentInCash();
    await simulateScan('BZ005', 45);
    await pause(60);

    expect(received.value).toBe('');
    expect(await screen.findByText('Feche esta janela antes de ler etiquetas.')).toBeTruthy();
    expect((await getDraft()).payments).toHaveLength(0);
    expect(await salesOfDay()).toHaveLength(0);
  });

  it('a slow reader keeps what was already typed in the field', async () => {
    const { user, received } = await openPaymentInCash();
    await user.type(received, '50');
    await pause(400);
    await simulateScan('BZ005', 45);
    await pause(60);

    expect(received.value).toBe('50');
    expect(await salesOfDay()).toHaveLength(0);
  });

  it('a slow reader cannot finalize a sale that is ready, nor pick a payment method', async () => {
    const user = userEvent.setup();
    await renderScreen();
    await simulateScan('BZ003');
    await waitFor(() => expect(totalText()).toBe('R$ 10,00'));
    await user.keyboard('{F4}');
    const dialog = await screen.findByRole('dialog', { name: 'Pagamento' });
    await pause(400);
    // No payment yet: the "2" inside the label must not choose Débito.
    await simulateScan('BZ002', 45);
    await pause(120);
    expect((await getDraft()).payments).toHaveLength(0);

    await pause(400);
    await user.keyboard('4'); // Pix: the sale is ready, FINALIZAR is enabled
    expect(await within(dialog).findByText('Confira o Pix de R$ 10,00 no celular.')).toBeTruthy();
    await pause(400);
    await simulateScan('BZ005', 50);
    await pause(120);

    expect(screen.getByRole('dialog', { name: 'Pagamento' })).toBeTruthy();
    expect(await salesOfDay()).toHaveLength(0);
    expect((await getDraft()).payments.map((payment) => payment.method)).toEqual(['pix']);
  });

  it('a slow reader still sells normally on the Caixa screen', async () => {
    await renderScreen();
    await simulateScan('BZ003', 45);
    await waitFor(() => expect(totalText()).toBe('R$ 10,00'));
    await simulateScan('BZ002', 50);
    await waitFor(() => expect(totalText()).toBe('R$ 15,00'));
  });

  // UX review finding: a key pressed by accident used to ruin the next scan.
  it('a stray key in the scan field does not ruin the next label', async () => {
    const user = userEvent.setup();
    await renderScreen();
    await user.keyboard('5');
    await pause(300);
    await simulateScan('BZ003');
    await waitFor(() => expect(totalText()).toBe('R$ 10,00'));
    expect(screen.queryByText(/Etiqueta não reconhecida/)).toBeNull();
  });

  // UX review finding: "10" typed for "100" silently became a part payment, and
  // the retry then showed (and recorded) change for R$ 110.
  it('cash below the total is refused in a simple payment', async () => {
    const { user, dialog, received } = await openPaymentInCash();
    await user.type(received, '5');
    await pause(80);
    await user.keyboard('{Enter}');

    expect(plain((await within(dialog).findByRole('alert')).textContent)).toContain(
      'Falta R$ 5,00.',
    );
    expect((await getDraft()).payments).toHaveLength(0);
    expect(await salesOfDay()).toHaveLength(0);

    await user.clear(received);
    await user.type(received, '50');
    await pause(80);
    await user.keyboard('{Enter}');
    await screen.findByText(/Venda A-1 registrada/);
    const { payments } = await dayData();
    expect(payments).toHaveLength(1);
    expect(payments[0]).toMatchObject({
      amountCents: 1000,
      receivedCents: 5000,
      changeCents: 4000,
    });
  });

  it('in a split payment a new cash amount replaces the previous one', async () => {
    const { user, dialog, received } = await openPaymentInCash();
    await user.click(within(dialog).getByRole('button', { name: 'Dividir pagamento' }));
    await user.type(received, '4');
    await user.click(within(dialog).getByRole('button', { name: 'Receber em dinheiro' }));
    await waitFor(async () => expect((await getDraft()).payments).toHaveLength(1));

    await user.click(within(dialog).getByRole('button', { name: /^Dinheiro/ }));
    const again = await within(dialog).findByLabelText<HTMLInputElement>(
      'Dinheiro — valor recebido',
    );
    await user.type(again, '20');
    expect(plain(within(dialog).getByText('TROCO').parentElement?.textContent)).toContain(
      'R$ 10,00',
    );
    await pause(80);
    await user.keyboard('{Enter}');
    await screen.findByText(/Venda A-1 registrada/);
    const { payments } = await dayData();
    expect(payments).toHaveLength(1);
    expect(payments[0]).toMatchObject({
      amountCents: 1000,
      receivedCents: 2000,
      changeCents: 1000,
    });
  });

  it('choosing another form in a split payment keeps the part already typed', async () => {
    const { user, dialog, received } = await openPaymentInCash();
    await user.click(within(dialog).getByRole('button', { name: 'Dividir pagamento' }));
    await user.type(received, '4');
    await user.click(within(dialog).getByRole('button', { name: /^Pix/ }));
    const pix = await within(dialog).findByLabelText<HTMLInputElement>('Pix — valor desta parte');
    expect(pix.value).toBe('6,00');
    expect((await getDraft()).payments).toMatchObject([{ method: 'cash', amountCents: 400 }]);

    // An amount that does not fit is not thrown away either: it says what is wrong.
    await user.clear(pix);
    await user.type(pix, '9');
    await user.click(within(dialog).getByRole('button', { name: /^Débito/ }));
    expect(plain(within(dialog).getByRole('alert').textContent)).toContain(
      'O valor não pode passar de R$ 6,00',
    );
    expect(pix.value).toBe('9');
  });

  // UX review finding: after a click on a quick value the amount field closes,
  // the focus fell to the page body and Enter/Esc did nothing.
  it('Enter finalizes after a quick value was clicked', async () => {
    const { user, dialog } = await openPaymentInCash();
    await user.click(within(dialog).getByRole('button', { name: /^R\$\s50$/ }));
    expect(await within(dialog).findByText('TROCO')).toBeTruthy();
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
    // An Enter right behind a scan (< 150 ms) is taken for the reader's second Enter.
    await pause(200);
    await user.keyboard('{Enter}');
    expect(await screen.findByText(/Venda A-1 registrada/)).toBeTruthy();
  });

  it('Enter and Esc work even when the focus is on the page body', async () => {
    const { dialog } = await openPaymentInCash();
    (document.activeElement as HTMLElement).blur();
    expect(document.activeElement).toBe(document.body);
    document.body.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(dialog.isConnected).toBe(false);
  });

  it('a sale reopened with part of it paid shows what was received and stays split', async () => {
    const { user, dialog, received } = await openPaymentInCash();
    await user.click(within(dialog).getByRole('button', { name: 'Dividir pagamento' }));
    await user.type(received, '4');
    await user.click(within(dialog).getByRole('button', { name: 'Receber em dinheiro' }));
    await waitFor(async () => expect((await getDraft()).payments).toHaveLength(1));
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    expect(plain(screen.getByTestId('already-paid').textContent)).toBe(
      'Pagamento lançado: Dinheiro R$ 4,00 · falta R$ 6,00',
    );
    await user.keyboard('{F4}');
    const reopened = await screen.findByRole('dialog', { name: 'Pagamento' });
    expect(
      within(reopened).getByRole('button', { name: 'Voltar ao pagamento simples' }),
    ).toBeTruthy();
  });

  it('cash with change: Enter finalizes and the change stays on screen', async () => {
    const { user, received } = await openPaymentInCash();
    await user.type(received, '50');
    expect(await screen.findByText('TROCO')).toBeTruthy();
    await pause(80);
    await user.keyboard('{Enter}');
    const banner = (await screen.findByText(/Venda A-1 registrada/)).closest('[role="status"]');
    expect(plain(banner?.textContent)).toContain('Troco');
    expect(plain(banner?.textContent)).toContain('R$ 40,00');
    const { payments } = await dayData();
    expect(payments[0]).toMatchObject({
      method: 'cash',
      amountCents: 1000,
      receivedCents: 5000,
      changeCents: 4000,
    });
  });
});

describe('drawer movements on the Caixa screen', () => {
  it('F9 writes down a withdrawal with its reason', async () => {
    const user = userEvent.setup();
    await renderScreen();
    await user.keyboard('{F9}');
    const dialog = await screen.findByRole('dialog', { name: 'Movimentar gaveta' });
    await user.click(within(dialog).getByRole('button', { name: /^Retirar dinheiro/ }));
    await user.type(within(dialog).getByLabelText('Valor'), '100');
    await user.click(within(dialog).getByRole('button', { name: 'Guardar no cofre' }));
    await user.click(within(dialog).getByRole('button', { name: /^Anotar/ }));
    // Nothing is written before the person reads it back and confirms.
    const confirm = await screen.findByRole('dialog', { name: 'Movimentar gaveta' });
    expect(within(confirm).getByTestId('movement-confirm').textContent).toMatch(
      /^Retirar R\$\s100,00 da gaveta\?$/,
    );
    expect(within(confirm).getByText('Guardar no cofre')).toBeTruthy();
    expect((await dayData()).movements).toHaveLength(0);
    await user.click(within(confirm).getByRole('button', { name: /^Confirmar/ }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const { movements } = await dayData();
    expect(movements).toHaveLength(1);
    expect(movements[0]).toMatchObject({
      type: 'withdrawal',
      amountCents: 10_000,
      reason: 'Guardar no cofre',
      operatorName: 'Maria',
      terminalCode: 'A',
    });
  });

  it('holding Enter, or Enter on "Corrigir", does not confirm the movement', async () => {
    await renderScreen();
    const user = userEvent.setup();
    await user.keyboard('{F9}');
    const dialog = await screen.findByRole('dialog', { name: 'Movimentar gaveta' });
    await user.click(within(dialog).getByRole('button', { name: /^Retirar dinheiro/ }));
    await user.type(within(dialog).getByLabelText('Valor'), '50');
    await user.click(within(dialog).getByRole('button', { name: 'Guardar no cofre' }));
    await user.click(within(dialog).getByRole('button', { name: /^Anotar/ }));
    await screen.findByTestId('movement-confirm');

    const held = new KeyboardEvent('keydown', {
      key: 'Enter',
      repeat: true,
      bubbles: true,
      cancelable: true,
    });
    screen.getByRole('button', { name: /^Confirmar/ }).dispatchEvent(held);
    expect(held.defaultPrevented).toBe(true);

    screen.getByRole('button', { name: /^Corrigir/ }).focus();
    await pause(80);
    await user.keyboard('{Enter}');
    expect(await screen.findByLabelText('Valor')).toBeTruthy();
    expect((await dayData()).movements).toHaveLength(0);
  });

  it('asks for the type, the amount and the reason before writing anything', async () => {
    const user = userEvent.setup();
    await renderScreen();
    await user.keyboard('{F9}');
    const dialog = await screen.findByRole('dialog', { name: 'Movimentar gaveta' });
    await user.click(within(dialog).getByRole('button', { name: /^Anotar/ }));
    expect(await within(dialog).findByText('Escolha: retirar ou colocar dinheiro.')).toBeTruthy();
    await user.click(within(dialog).getByRole('button', { name: /^Colocar dinheiro/ }));
    await user.click(within(dialog).getByRole('button', { name: /^Anotar/ }));
    expect(await within(dialog).findByText('Digite o valor, por exemplo 100,00.')).toBeTruthy();
    expect(within(dialog).getByText('Escreva o motivo (pelo menos 3 letras).')).toBeTruthy();
    expect((await dayData()).movements).toHaveLength(0);
  });
});
