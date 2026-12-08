import { expect, test } from './fixtures';
import { pair, waitForServiceWorker } from './helpers';

test('a new computer asks to be linked, and the app registers the service worker', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Ligar este computador ao bazar' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Vender' })).toHaveCount(0);
  await waitForServiceWorker(page);
});

test('a wrong pairing code is refused in plain words', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Código de 6 números').fill('000000');
  await page.getByLabel('Nome deste computador').fill('Caixa 1');
  await page.getByRole('button', { name: 'Ligar este computador' }).click();
  await expect(page.getByText(/Código errado ou vencido/)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Vender' })).toHaveCount(0);
});

test('a linked computer opens offline after the first visit', async ({ page, context }) => {
  await pair(page);
  await waitForServiceWorker(page);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('navigation', { name: 'Principal' })).toBeVisible();
  await expect(page.getByText('Funcionando sem internet')).toBeVisible();
  await page.goto('/vendas');
  await expect(page.getByRole('heading', { name: 'Vendas' })).toBeVisible();
});
