// A bazaar day whose internet goes away: after the computer was linked once,
// it opens the day, sells and shows every screen offline. Only closing the day
// waits for the internet, because it has to add up every computer.
import { expect, test } from './fixtures';
import { brl, pair, quickSale, scan, total, waitForServiceWorker, waitForSync } from './helpers';

test('opens and sells with no internet; closing waits for the internet to come back', async ({
  page,
  context,
}) => {
  const outside: string[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.protocol.startsWith('http') && url.hostname !== 'localhost')
      outside.push(request.url());
  });

  // First visit, online: the computer is linked and the service worker caches the whole app.
  await pair(page);
  await waitForServiceWorker(page);
  await expect
    .poll(() => page.evaluate(async () => (await caches.keys()).length))
    .toBeGreaterThan(0);

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'O caixa está fechado' })).toBeVisible();
  await expect(page.getByTestId('sync-indicator')).toContainText('Funcionando sem internet');

  // Open the day with no internet (it is sent later).
  await page.getByRole('link', { name: 'Abrir caixa' }).click();
  await page.getByLabel('Seu nome').fill('Maria');
  await page.getByLabel(/fundo de troco/).fill('50');
  await page.getByRole('button', { name: 'Abrir caixa' }).click();
  await expect(page.getByPlaceholder('Leia a etiqueta ou digite o código')).toBeFocused({
    timeout: 15_000,
  });

  // Sell: scanner, cash with change; then a second sale on the card machine.
  await scan(page, 'BZ003');
  await scan(page, 'BZ002');
  await expect(total(page)).toContainText(brl('R$ 25,00'));
  await page.keyboard.press('F4');
  const payment = page.getByRole('dialog', { name: 'Pagamento' });
  await payment.getByRole('button', { name: /^Dinheiro/ }).click();
  await payment.getByLabel('Dinheiro — valor recebido').fill('30');
  await expect(payment.getByText('TROCO')).toBeVisible();
  await payment.getByRole('button', { name: /FINALIZAR/ }).click();
  await expect(page.getByText('Venda A-1 registrada')).toBeVisible();
  await quickSale(page, ['BZ004'], 'Crédito');
  await expect(page.getByTestId('sync-indicator')).toContainText('a enviar');

  // A reload in the middle of the day keeps everything.
  await page.reload();
  await expect(page.getByPlaceholder('Leia a etiqueta ou digite o código')).toBeFocused();

  // Every other screen loads from the cache too (they are separate lazy files).
  await page.getByRole('link', { name: 'Vendas', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Ver venda A-2' })).toBeVisible();
  await page.getByRole('link', { name: 'Etiquetas' }).click();
  await expect(page.getByRole('heading', { name: 'Etiquetas', level: 1 })).toBeVisible();
  await page.getByTestId('sync-indicator').click();
  await expect(page.getByRole('heading', { name: 'Sincronização', level: 1 })).toBeVisible();
  await expect(page.getByTestId('sync-pending')).not.toHaveText('0');
  await page.goto('/sobre');
  await expect(page.getByTestId('integrity-ok')).toContainText('2 vendas');
  await page.goto('/guia');
  await expect(page.getByRole('heading', { name: 'Guia do operador', level: 1 })).toBeVisible();

  // The extra copy of this computer also works offline: it is just a file.
  await page.goto('/');
  await page.getByRole('link', { name: 'Configurações', exact: true }).click();
  await expect(page.getByRole('group', { name: /Digite o PIN/ })).toBeFocused();
  await page.keyboard.type('1234');
  await page
    .getByRole('navigation', { name: 'Seções das configurações' })
    .getByRole('button', { name: 'Cópia e planilhas' })
    .click();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Fazer cópia deste computador' }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^bazar-backup-.*\.json$/);

  // Closing the day needs the internet, and says so instead of failing.
  await page.getByRole('link', { name: 'Fechar o dia' }).click();
  await expect(page.getByText(/Sem internet\. Fechar o dia precisa de internet/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Fechar o dia' })).toBeDisabled();

  // Nothing ever tried to reach another server (no CDN, fonts, analytics).
  expect(outside).toEqual([]);

  // The internet comes back: everything is sent by itself and the day can be closed.
  await context.setOffline(false);
  await waitForSync(page);
  await expect(page.getByTestId('terminal-status')).toContainText('Caixa 1 (A): em dia', {
    timeout: 30_000,
  });
  await page.getByLabel(/Quanto dinheiro tem na gaveta agora/).fill('75'); // float 50 + 25 in cash
  await page.getByRole('button', { name: 'Fechar o dia' }).click();
  await page
    .getByRole('dialog', { name: 'Fechar o dia?' })
    .getByRole('button', { name: 'Fechar o dia' })
    .click();
  await expect(page.getByRole('heading', { name: /^Resumo do dia/, level: 1 })).toBeVisible();
  await expect(page.getByTestId('cash-difference')).toContainText('confere!');

  // Nobody can go on selling as if the day were still open.
  await page.getByRole('link', { name: 'Vender' }).click();
  await expect(page.getByRole('heading', { name: 'O caixa de hoje já foi fechado' })).toBeVisible();
});
