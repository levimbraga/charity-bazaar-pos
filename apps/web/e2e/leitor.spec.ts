// Findings of the independent cashier-experience review, kept as regression
// tests on the real build: slow readers, lost focus, labels read on the wrong screen.
import { expect, test, type Page } from './fixtures';
import { brl, openRegister, scan, total, waitForDraftPayments } from './helpers';

/** A reader set to wait between characters (a common factory setting on cheap models). */
async function slowScan(page: Page, code: string, gapMs = 45): Promise<void> {
  await page.keyboard.type(code, { delay: gapMs }); // also waits after the last character
  await page.keyboard.press('Enter');
}

const savedSales = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        const open = indexedDB.open('caixa-bazar');
        open.onsuccess = () => {
          const request = open.result.transaction('sales').objectStore('sales').count();
          request.onsuccess = () => {
            open.result.close();
            resolve(request.result);
          };
        };
      }),
  );

test('a slow reader never becomes money received and never finalizes a sale', async ({ page }) => {
  await openRegister(page);
  await slowScan(page, 'BZ003'); // on the sale screen a slow reader simply works
  await expect(total(page)).toContainText(brl('R$ 15,00'));

  await page.keyboard.press('F4');
  const payment = page.getByRole('dialog', { name: 'Pagamento' });
  await payment.getByRole('button', { name: /^Dinheiro/ }).click();
  const received = payment.getByLabel('Dinheiro — valor recebido');
  await expect(received).toBeFocused();

  for (const gap of [37, 45, 53]) {
    await slowScan(page, 'BZ004', gap);
    await expect(received).toHaveValue('');
    await page.waitForTimeout(350);
  }
  // The barcode of some product, read by a reader that waits 55 ms between the digits.
  await slowScan(page, '7891234567895', 55);
  await expect(received).toHaveValue('');
  await expect(page.getByText('Feche esta janela antes de ler etiquetas.')).toBeVisible();
  await waitForDraftPayments(page, 0);

  // With the payment complete, the reader's Enter must not press FINALIZAR.
  await payment.getByRole('button', { name: /^Pix/ }).click();
  await expect(payment.getByText(brl('Confira o Pix de R$ 15,00 no celular.'))).toBeVisible();
  await page.waitForTimeout(350);
  await slowScan(page, 'BZ002', 50); // the "2" inside the label must not switch to Débito either
  await page.waitForTimeout(300);
  await expect(payment).toBeVisible();
  await expect(payment.getByText(brl('Confira o Pix de R$ 15,00 no celular.'))).toBeVisible();
  expect(await savedSales(page)).toBe(0);

  await page.keyboard.press('Enter'); // the person's own Enter still works
  await expect(page.getByText(/Venda A-1 registrada/)).toBeVisible();
});

test('mouse only: after a quick value, Enter and Esc still work', async ({ page }) => {
  await openRegister(page);
  await scan(page, 'BZ004');
  await page.getByRole('button', { name: 'PAGAR' }).click();
  const payment = page.getByRole('dialog', { name: 'Pagamento' });
  await payment.getByRole('button', { name: /^Dinheiro/ }).click();
  await payment.getByRole('button', { name: brl('R$ 50') }).click();
  await expect(payment.getByText('TROCO')).toBeVisible();
  await expect(payment.getByText(brl('R$ 30,00'))).toBeVisible();

  await page.keyboard.press('Escape');
  await expect(payment).toBeHidden();
  await expect(page.getByTestId('already-paid')).toHaveText(
    brl('Pagamento lançado: Dinheiro R$ 20,00'),
  );

  await page.getByRole('button', { name: 'PAGAR' }).click();
  await expect(payment.getByText('TROCO')).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.getByText(/Venda A-1 registrada/)).toBeVisible();
  await expect(page.getByText(brl('R$ 30,00'))).toBeVisible();
});

test('cash typed wrong is refused instead of becoming a part payment', async ({ page }) => {
  await openRegister(page);
  await scan(page, 'BZ004');
  await page.keyboard.press('F4');
  const payment = page.getByRole('dialog', { name: 'Pagamento' });
  await page.keyboard.press('1');
  const received = payment.getByLabel('Dinheiro — valor recebido');
  await expect(received).toBeFocused();
  await page.keyboard.type('10', { delay: 80 }); // meant 100
  await page.keyboard.press('Enter');
  await expect(payment.getByText(brl('Falta R$ 10,00.'), { exact: false })).toBeVisible();
  await waitForDraftPayments(page, 0);

  await page.keyboard.type('0', { delay: 80 });
  await expect(payment.getByText('TROCO')).toBeVisible();
  await expect(payment.getByText(brl('R$ 80,00'))).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.getByText(/Venda A-1 registrada/)).toBeVisible();
  await expect(page.getByText(brl('R$ 80,00'))).toBeVisible();
});

test('split with the mouse: the keypad replaces the suggested amount', async ({ page }) => {
  await openRegister(page);
  await scan(page, 'BZ005');
  await page.getByRole('button', { name: 'PAGAR' }).click();
  const payment = page.getByRole('dialog', { name: 'Pagamento' });
  await payment.getByRole('button', { name: 'Dividir pagamento' }).click();
  await payment.getByRole('button', { name: /^Pix/ }).click();
  const part = payment.getByLabel('Pix — valor desta parte');
  await expect(part).toHaveValue('30,00');
  const keypad = payment.getByRole('group', { name: 'Teclado numérico' });
  await keypad.getByRole('button', { name: '1', exact: true }).click();
  await keypad.getByRole('button', { name: '2', exact: true }).click();
  await expect(part).toHaveValue('12');
  await payment.getByRole('button', { name: 'Adicionar Pix' }).click();
  await expect(payment.getByText(brl('Falta pagar: R$ 18,00'))).toBeVisible();
  await expect(payment.getByText(brl('Confira o Pix de R$ 12,00 no celular.'))).toBeVisible();
});

test('a label read on another screen is explained; "?" opens the help', async ({ page }) => {
  await openRegister(page);
  await page.keyboard.press('?');
  const help = page.getByRole('dialog', { name: 'Ajuda e atalhos' });
  await expect(help).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(help).toBeHidden();
  await expect(page.getByPlaceholder('Leia a etiqueta ou digite o código')).toHaveValue('');

  // A key pressed by accident does not ruin the next label.
  await page.keyboard.press('5');
  await page.waitForTimeout(400);
  await scan(page, 'BZ002');
  await expect(total(page)).toContainText(brl('R$ 10,00'));
  await page.getByRole('button', { name: 'Remover R$ 10' }).click();

  await page.getByRole('link', { name: 'Vendas', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Vendas' })).toBeVisible();
  await scan(page, 'BZ002');
  await expect(page.getByText('Para ler etiquetas, volte para a tela Vender.')).toBeVisible();
});
