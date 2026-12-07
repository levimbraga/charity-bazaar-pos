import { expect, type Page } from '@playwright/test';

/** What a USB scanner does: types the code very fast and presses Enter. */
export async function scan(page: Page, code: string): Promise<void> {
  await page.keyboard.type(code);
  await page.keyboard.press('Enter');
}

export async function waitForServiceWorker(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
}

export async function openRegister(page: Page, operator = 'Maria', float = '50'): Promise<void> {
  await page.goto('/');
  await page.getByRole('link', { name: 'Abrir caixa' }).click();
  await page.getByLabel('Seu nome').fill(operator);
  await page.getByLabel(/fundo de troco/).fill(float);
  await page.getByRole('button', { name: 'Abrir caixa' }).click();
  await expect(page.getByPlaceholder('Leia a etiqueta ou digite o código')).toBeFocused();
}

/** Goes back to the sale screen and waits until it is ready to read labels. */
export async function goToSale(page: Page): Promise<void> {
  await page.getByRole('link', { name: 'Vender' }).click();
  await expect(page.getByPlaceholder('Leia a etiqueta ou digite o código')).toBeFocused();
}

export const total = (page: Page) => page.locator('footer').filter({ hasText: 'TOTAL' });

/** "R$ 37,00" with the non-breaking space Intl puts after the symbol. */
export const brl = (text: string) => new RegExp(text.replace('R$ ', 'R\\$\\s').replace(',', ','));

/**
 * Waits until the draft cart on disk has this many payments. The screen updates
 * a few milliseconds before IndexedDB commits; a person can never reload that
 * fast, but Playwright can.
 */
export async function waitForDraftPayments(page: Page, count: number): Promise<void> {
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          new Promise<number>((resolve) => {
            const open = indexedDB.open('caixa-bazar');
            open.onsuccess = () => {
              const request = open.result
                .transaction('draftCart')
                .objectStore('draftCart')
                .get('current');
              request.onsuccess = () => {
                const draft = request.result as { cart: { payments: unknown[] } } | undefined;
                open.result.close();
                resolve(draft ? draft.cart.payments.length : -1);
              };
            };
          }),
      ),
    )
    .toBe(count);
}

/** Sells the given labels and pays everything with one method (cash: exact amount). */
export async function quickSale(
  page: Page,
  codes: string[],
  method: 'Dinheiro' | 'Débito' | 'Crédito' | 'Pix',
  cashReceived?: string,
): Promise<void> {
  for (const code of codes) await scan(page, code);
  await expect(page.getByText(new RegExp(`^${codes.length} peças?$`))).toBeVisible();
  await page.keyboard.press('F4');
  const payment = page.getByRole('dialog', { name: 'Pagamento' });
  await payment.getByRole('button', { name: new RegExp(`^${method}`) }).click();
  if (method === 'Dinheiro') {
    await payment.getByLabel('Dinheiro — valor recebido').fill(cashReceived ?? '0');
    if (cashReceived === undefined) {
      await payment
        .getByRole('group', { name: 'Valores rápidos' })
        .getByRole('button')
        .first()
        .click();
    }
  }
  await payment.getByRole('button', { name: /FINALIZAR/ }).click();
  await expect(page.getByText(/Venda \d+ registrada/)).toBeVisible();
  await expect(payment).toBeHidden();
}
