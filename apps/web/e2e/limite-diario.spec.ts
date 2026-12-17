// The free plan of D1 refuses everything for the rest of the day once the account
// writes 100,000 rows (staging and production share it). The register must keep
// selling, keep the sales and say so calmly; tomorrow everything goes.
import { expect, test } from './fixtures';
import { goToSale, openRegister, quickSale, waitForSync } from './helpers';

test('when the database refuses for the day, the register keeps selling and says it calmly', async ({
  page,
}) => {
  await openRegister(page);
  await waitForSync(page);

  // From now on the server answers as it does over the daily limit.
  let refused = 0;
  await page.route('**/api/sync/**', async (route) => {
    refused += 1;
    await route.fulfill({
      status: 503,
      contentType: 'application/json',
      body: JSON.stringify({ error: 'daily_limit' }),
    });
  });

  await quickSale(page, ['BZ001', 'BZ002'], 'Dinheiro');
  await goToSale(page);
  await quickSale(page, ['BZ003'], 'Pix');

  const indicator = page.getByTestId('sync-indicator');
  await expect(indicator).toContainText('Os dados vão ser enviados mais tarde', {
    timeout: 40_000,
  });
  await expect(indicator).toContainText('2 a enviar');
  // Calm: the same look as "sem internet", never the red/black warning.
  await expect(indicator).toHaveAttribute('data-sync', 'offline');
  await expect(page.getByText(/Sem sincronizar|deu errado|Erro/)).toHaveCount(0);
  expect(refused).toBeGreaterThan(0);

  // Still selling.
  await goToSale(page);
  await quickSale(page, ['BZ004'], 'Débito');

  await indicator.click();
  await expect(page.getByTestId('sync-status')).toContainText(
    'Os dados vão ser enviados mais tarde',
  );
  await page.getByRole('button', { name: 'Sincronizar agora' }).click();
  await expect(page.getByText(/Pode continuar vendendo normalmente/)).toBeVisible();

  // The next day the database answers again: everything goes, nothing was lost.
  await page.unroute('**/api/sync/**');
  await page.getByRole('button', { name: 'Sincronizar agora' }).click();
  await waitForSync(page);
  await expect(page.getByTestId('sync-pending')).toHaveText('Nada: está tudo enviado');
});
