// The whole working day without internet (spec section 19): after one visit,
// the register opens, sells and closes offline, and every screen still loads.
import { expect, test } from '@playwright/test';
import { brl, goToSale, quickSale, scan, total, waitForServiceWorker } from './helpers';

test('opens, sells and closes the register with no internet', async ({ page, context }) => {
  const outside: string[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.protocol.startsWith('http') && url.hostname !== 'localhost')
      outside.push(request.url());
  });

  // First visit, online: the service worker caches the whole app.
  await page.goto('/');
  await waitForServiceWorker(page);
  await expect
    .poll(() => page.evaluate(async () => (await caches.keys()).length))
    .toBeGreaterThan(0);

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'O caixa está fechado' })).toBeVisible();
  await expect(page.getByText('Funcionando sem internet')).toBeVisible();

  // Open the register.
  await page.getByRole('link', { name: 'Abrir caixa' }).click();
  await page.getByLabel('Seu nome').fill('Maria');
  await page.getByLabel(/fundo de troco/).fill('50');
  await page.getByRole('button', { name: 'Abrir caixa' }).click();
  await expect(page.getByPlaceholder('Leia a etiqueta ou digite o código')).toBeFocused();

  // Sell: scanner, cash with change; then a second sale on the card machine.
  await scan(page, 'BZ003');
  await scan(page, 'BZ002');
  await expect(total(page)).toContainText(brl('R$ 15,00'));
  await page.keyboard.press('F4');
  const payment = page.getByRole('dialog', { name: 'Pagamento' });
  await payment.getByRole('button', { name: /^Dinheiro/ }).click();
  await payment.getByLabel('Dinheiro — valor recebido').fill('20');
  await expect(payment.getByText('TROCO')).toBeVisible();
  await payment.getByRole('button', { name: /FINALIZAR/ }).click();
  await expect(page.getByText('Venda 1 registrada')).toBeVisible();
  await quickSale(page, ['BZ005'], 'Crédito');

  // A reload in the middle of the day keeps everything.
  await page.reload();
  await expect(page.getByPlaceholder('Leia a etiqueta ou digite o código')).toBeFocused();

  // Every other screen loads from the cache too (they are separate lazy files).
  await page.getByRole('link', { name: 'Vendas', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Ver venda 2' })).toBeVisible();
  await page.getByRole('link', { name: 'Etiquetas' }).click();
  await expect(page.getByRole('heading', { name: 'Etiquetas', level: 1 })).toBeVisible();
  await page.getByRole('link', { name: 'Configurações', exact: true }).click();
  await expect(page.getByRole('group', { name: /Digite o PIN/ })).toBeFocused();
  await page.goto('/sobre');
  await expect(page.getByTestId('integrity-ok')).toContainText('2 vendas');
  await page.goto('/guia');
  await expect(page.getByRole('heading', { name: 'Guia do operador', level: 1 })).toBeVisible();
  await page.goto('/');
  await goToSale(page);

  // Close the register: float 50 + 15 in cash sales.
  await page.getByRole('link', { name: 'Fechar caixa' }).click();
  await page.getByLabel(/Quanto dinheiro tem na gaveta agora/).fill('65');
  await expect(page.getByTestId('cash-difference')).toContainText('Confere!');
  await page.getByRole('button', { name: 'Fechar caixa' }).click();
  await page
    .getByRole('dialog', { name: 'Fechar o caixa?' })
    .getByRole('button', { name: 'Fechar caixa' })
    .click();
  await expect(page.getByRole('heading', { name: 'Resumo do caixa', level: 1 })).toBeVisible();
  await expect(page.getByTestId('cash-difference')).toContainText('Confere!');

  // The backup also works offline: it is just a file.
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Fazer backup agora' }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^bazar-backup-.*\.json$/);

  // Nothing ever tried to reach another server (no CDN, fonts, analytics).
  expect(outside).toEqual([]);
});
