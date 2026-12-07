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

export const total = (page: Page) => page.locator('footer').filter({ hasText: 'TOTAL' });

/** "R$ 37,00" with the non-breaking space Intl puts after the symbol. */
export const brl = (text: string) => new RegExp(text.replace('R$ ', 'R\\$\\s').replace(',', ','));
