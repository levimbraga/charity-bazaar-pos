// Performance budget of spec section 3, measured on the production build with a
// full bazaar day already recorded (300 sales): the 301st sale must be as fast
// as the first.
import { expect, test } from './fixtures';
import { brl, goToSale, openRegister, scan, total, waitForServiceWorker } from './helpers';

const DAY_SALES = 300;

test('stays within the time budget after a full day of sales', async ({ page }) => {
  test.setTimeout(240_000);
  await openRegister(page);
  await waitForServiceWorker(page);

  // A whole day through the real screen: scan two labels, pay, finalize.
  const methods = ['1', '2', '3', '4'];
  const banner = page.getByRole('status').filter({ hasText: /Venda A-\d+ registrada/ });
  for (let sale = 1; sale <= DAY_SALES; sale++) {
    await scan(page, 'BZ002');
    await scan(page, sale % 3 === 0 ? 'BZ004' : 'BZ001');
    await page.keyboard.press('F4');
    const payment = page.getByRole('dialog', { name: 'Pagamento' });
    await expect(payment).toBeVisible();
    const method = methods[sale % 4]!;
    await page.keyboard.press(method);
    if (method === '1') {
      await payment.getByLabel('Dinheiro — valor recebido').fill('50');
    } else {
      await expect(payment.getByText(/na maquininha|Pix/).first()).toBeVisible();
    }
    await payment.getByRole('button', { name: /FINALIZAR/ }).click();
    await expect(banner).toContainText(`Venda A-${sale} registrada`);
  }

  // Cached start: from navigation until the sale screen can read a label.
  const startedAt = Date.now();
  await page.reload();
  await expect(page.getByPlaceholder('Leia a etiqueta ou digite o código')).toBeFocused();
  const openMs = Date.now() - startedAt;

  // Scan -> piece on the screen, measured inside the page (no test-runner latency).
  const scanMs = await page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        const totalElement = document.querySelector('[data-testid="cart-total"]')!;
        const before = totalElement.textContent;
        const observer = new MutationObserver(() => {
          if (totalElement.textContent !== before) {
            observer.disconnect();
            resolve(performance.now() - start);
          }
        });
        observer.observe(totalElement, { childList: true, subtree: true, characterData: true });
        const field = document.activeElement as HTMLInputElement;
        const press = (key: string) =>
          field.dispatchEvent(
            new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
          );
        const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
        const start = performance.now();
        let typed = '';
        for (const char of 'BZ005') {
          press(char);
          typed += char;
          setValue.call(field, typed);
          field.dispatchEvent(new Event('input', { bubbles: true }));
        }
        press('Enter');
      }),
  );
  await expect(total(page)).toContainText(brl('R$ 30,00'));

  await page.keyboard.press('F4');
  await page.keyboard.press('4');
  await page
    .getByRole('dialog', { name: 'Pagamento' })
    .getByRole('button', { name: /FINALIZAR/ })
    .click();
  await expect(banner).toContainText(`Venda A-${DAY_SALES + 1} registrada`);
  const finalizeMs = await page.evaluate(
    () => (window as Window & { __lastFinalizeMs?: number }).__lastFinalizeMs,
  );

  // The sales list and the closing screen with the whole day.
  const listStartedAt = Date.now();
  await page.getByRole('link', { name: 'Vendas', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Ver venda A-1', exact: true })).toBeVisible();
  const listMs = Date.now() - listStartedAt;
  await page.goto('/sobre');
  await expect(page.getByTestId('integrity-ok')).toContainText(`${DAY_SALES + 1} vendas`);
  await page.goto('/');
  await goToSale(page);

  console.log(
    `[desempenho] ${DAY_SALES} vendas no dia | abrir (cache): ${openMs} ms | leitura -> item: ${scanMs.toFixed(1)} ms | finalizar: ${finalizeMs?.toFixed(1)} ms | lista de vendas: ${listMs} ms`,
  );
  expect(scanMs).toBeLessThan(100);
  expect(finalizeMs).toBeLessThan(200);
  expect(openMs).toBeLessThan(2000);
  expect(listMs).toBeLessThan(2000);
});
