// The whole day of one computer through the real UI, against the real server.
import { expect, test } from './fixtures';
import { brl, openRegister, scan, total, waitForDraftPayments } from './helpers';

test('complete sale flow: open, sell, split payment, cancel, close', async ({ page }) => {
  // 1. Open the register with a R$ 50 float.
  await openRegister(page, 'Maria', '50');

  // 2. Read 3 labels with a simulated keyboard burst.
  await scan(page, 'BZ001'); // R$ 5
  await scan(page, 'BZ002'); // R$ 10
  await scan(page, 'BZ003'); // R$ 15
  await expect(total(page)).toContainText(brl('R$ 30,00'));
  await expect(page.getByText('3 peças')).toBeVisible();

  // 3. The same label twice becomes quantity 2 on one line.
  await scan(page, 'BZ003');
  await expect(total(page)).toContainText(brl('R$ 45,00'));
  await expect(page.getByRole('button', { name: /^Remover/ })).toHaveCount(3);
  await expect(page.getByText(/2 × R\$\s15,00/)).toBeVisible();

  // 4. Custom amount of R$ 12.
  await page.keyboard.press('F2');
  await page.getByLabel('Valor da peça').fill('12');
  await page.keyboard.press('Enter');
  await expect(total(page)).toContainText(brl('R$ 57,00'));
  await expect(page.getByText('5 peças')).toBeVisible();

  // 5. Partial Pix + cash with change.
  await page.keyboard.press('F4');
  const payment = page.getByRole('dialog', { name: 'Pagamento' });
  await expect(payment).toBeVisible();
  await payment.getByRole('button', { name: 'Dividir pagamento' }).click();
  await payment.getByRole('button', { name: /^Pix/ }).click();
  await payment.getByLabel('Pix — valor desta parte').fill('27');
  await page.keyboard.press('Enter');
  await expect(payment.getByText(brl('Falta pagar: R$ 30,00'))).toBeVisible();
  await payment.getByRole('button', { name: /^Dinheiro/ }).click();
  await payment.getByLabel('Dinheiro — valor recebido').fill('50');
  await expect(payment.getByText('TROCO')).toBeVisible();
  await expect(payment.getByText(brl('R$ 20,00'))).toBeVisible();

  // 6. Finalize.
  await page.keyboard.press('Enter');
  const banner = page.getByRole('status').filter({ hasText: 'Venda A-1 registrada' });
  await expect(banner).toBeVisible();
  await expect(banner).toContainText(brl('R$ 20,00'));
  await expect(total(page)).toContainText(brl('R$ 0,00'));
  const finalizeMs = await page.evaluate(
    () => (window as Window & { __lastFinalizeMs?: number }).__lastFinalizeMs,
  );
  expect(finalizeMs).toBeLessThan(200); // selling never waits for the server
  test.info().annotations.push({ type: 'finalize-ms', description: String(finalizeMs) });

  // 7. Another sale, in debit.
  await scan(page, 'BZ004'); // R$ 20
  await expect(total(page)).toContainText(brl('R$ 20,00'));
  await page.keyboard.press('F4');
  await expect(payment).toBeVisible();
  await payment.getByRole('button', { name: /^Débito/ }).click();
  await expect(payment.getByText(/na maquininha/)).toBeVisible();
  await payment.getByRole('button', { name: /FINALIZAR/ }).click();
  await expect(page.getByText('Venda A-2 registrada')).toBeVisible();

  // 8. Cancel the first sale in Vendas.
  await page.getByRole('link', { name: 'Vendas', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Vendas' })).toBeVisible();
  const cards = page.locator('dl');
  await expect(cards).toContainText(brl('R$ 77,00'));
  await page.getByRole('button', { name: 'Ver venda A-1' }).click();
  const detail = page.getByRole('dialog', { name: /^Venda A-1/ });
  await expect(detail.getByText('Troco entregue')).toBeVisible();
  await detail.getByRole('button', { name: 'Cancelar venda' }).click();
  const cancel = page.getByRole('dialog', { name: /Cancelar a venda A-1 de R\$\s57,00\?/ });
  await expect(cancel).toBeVisible();
  await cancel.getByRole('button', { name: 'Cliente desistiu' }).click();
  await cancel.getByRole('button', { name: 'Cancelar venda' }).click();
  await expect(page.getByText('Venda A-1 cancelada.')).toBeVisible();
  const firstSaleRow = page.getByRole('row').filter({ hasText: 'Cancelada' });
  await expect(firstSaleRow).toHaveCount(1);
  // Totals now only count the debit sale.
  await expect(cards).toContainText(brl('R$ 20,00'));
  await expect(cards).not.toContainText(brl('R$ 77,00'));

  // 9. Close the day with the right amount: only the float is in the drawer.
  await page.getByRole('link', { name: 'Fechar o dia' }).click();
  await expect(page.getByRole('heading', { name: 'Fechar o dia', level: 1 })).toBeVisible();
  // The second sale is held for 15 s (so "Desfazer" can erase it); closing waits for it.
  await expect(page.getByTestId('terminal-status')).toContainText('Caixa 1 (A): em dia', {
    timeout: 30_000,
  });
  await expect(page.getByLabel('Quem está fechando')).toHaveValue('Maria');
  // Blind count: nothing on this screen says how much cash is expected.
  await expect(page.getByText(/esperado/i)).toHaveCount(0);
  await page.getByLabel(/Quanto dinheiro tem na gaveta agora/).fill('50');
  await page.getByRole('button', { name: 'Fechar o dia' }).click();
  const confirm = page.getByRole('dialog', { name: 'Fechar o dia?' });
  await confirm.getByRole('button', { name: 'Fechar o dia' }).click();

  await expect(page.getByRole('heading', { name: /^Resumo do dia/, level: 1 })).toBeVisible();
  await expect(page.getByTestId('cash-difference')).toContainText('confere!');
  await expect(page.getByText('Dia fechado', { exact: true })).toBeVisible();

  // The CSV button downloads both files.
  const downloads: string[] = [];
  page.on('download', (download) => downloads.push(download.suggestedFilename()));
  await page.getByRole('button', { name: 'Baixar vendas (CSV)' }).click();
  await expect.poll(() => downloads.length).toBe(2);
  expect(downloads[0]).toMatch(/^bazar-vendas-\d{4}-\d{2}-\d{2}\.csv$/);
  expect(downloads[1]).toMatch(/^bazar-itens-\d{4}-\d{2}-\d{2}\.csv$/);

  // Selling stops: the day does not reopen (it can only go on as "after closing").
  await page.getByRole('link', { name: 'Vender' }).click();
  await expect(page.getByRole('heading', { name: 'O caixa de hoje já foi fechado' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Continuar vendendo hoje' })).toBeVisible();
});

test('a sale in progress survives a reload, even in the middle of the payment', async ({
  page,
}) => {
  await openRegister(page);
  await scan(page, 'BZ003');
  await scan(page, 'BZ002');
  await page.keyboard.press('F4');
  const payment = page.getByRole('dialog', { name: 'Pagamento' });
  await payment.getByRole('button', { name: 'Dividir pagamento' }).click();
  await payment.getByRole('button', { name: /^Pix/ }).click();
  await payment.getByLabel('Pix — valor desta parte').fill('5');
  await page.keyboard.press('Enter');
  await expect(payment.getByText(brl('Falta pagar: R$ 20,00'))).toBeVisible();

  await waitForDraftPayments(page, 1);
  await page.reload();

  await expect(page.getByText('Recuperamos uma venda que estava em andamento.')).toBeVisible();
  await expect(total(page)).toContainText(brl('R$ 25,00'));
  // What was already received is visible without opening the payment window.
  await expect(page.getByTestId('already-paid')).toHaveText(
    brl('Pagamento lançado: Pix R$ 5,00 · falta R$ 20,00'),
  );
  await page.keyboard.press('F4');
  await expect(payment.getByText(brl('Falta pagar: R$ 20,00'))).toBeVisible();
  await expect(payment.getByText(brl('Pix R$ 5,00'))).toBeVisible();
  // ... and the window comes back as a split payment.
  await expect(payment.getByRole('button', { name: 'Voltar ao pagamento simples' })).toBeVisible();
});

test('closing is blocked while a sale is in progress', async ({ page }) => {
  await openRegister(page);
  await scan(page, 'BZ001');
  await expect(page.getByText('1 peça')).toBeVisible();
  await page.getByRole('link', { name: 'Fechar o dia' }).click();
  await expect(
    page.getByText('Termine ou limpe a venda em andamento antes de fechar o dia.'),
  ).toBeVisible();
  await page.getByRole('link', { name: 'Voltar para a venda' }).click();
  await expect(total(page)).toContainText(brl('R$ 5,00'));
});
