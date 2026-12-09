// "Fechar o dia" step by step, against the real server: blind count, card
// machines, Pix, recount, and a computer that is offline when the day is closed.
import { readFile } from 'node:fs/promises';
import { expect, server, test, type Page } from './fixtures';
import {
  brl,
  closingToReview,
  confirmClosing,
  joinRegister,
  openRegister,
  pair,
  quickSale,
  scan,
  waitForSync,
} from './helpers';

async function moveDrawer(
  page: Page,
  kind: 'Retirar dinheiro' | 'Colocar dinheiro',
  amount: string,
  reason: string,
): Promise<void> {
  await page.keyboard.press('F9');
  const dialog = page.getByRole('dialog', { name: 'Movimentar gaveta' });
  await dialog.getByRole('button', { name: kind }).click();
  await dialog.getByLabel('Valor').fill(amount);
  await dialog.getByRole('button', { name: reason, exact: true }).click();
  await dialog.getByRole('button', { name: 'Anotar' }).click();
  await dialog.getByRole('button', { name: 'Confirmar' }).click();
  await expect(dialog).toBeHidden();
}

test('closing in steps: blind count, two card machines, Pix, a recount and the printable summary', async ({
  page,
}) => {
  await openRegister(page, 'Maria', '100');
  await quickSale(page, ['BZ001', 'BZ002'], 'Dinheiro', '20'); // A-1: 15 in cash, 5 of change
  await quickSale(page, ['BZ004'], 'Débito'); // A-2: 20
  await quickSale(page, ['BZ005'], 'Crédito'); // A-3: 30
  await quickSale(page, ['BZ003'], 'Pix'); // A-4: 15
  await moveDrawer(page, 'Retirar dinheiro', '40', 'Guardar no cofre');
  await moveDrawer(page, 'Colocar dinheiro', '10', 'Troco');
  // Drawer: 100 + 15 - 40 + 10 = 85. Card: 50. Pix: 15.

  // Step 1: the computers. Opening this screen sends at once what was being held.
  await page.getByRole('link', { name: 'Fechar o dia' }).click();
  await expect(page.getByRole('list', { name: 'Passos do fechamento' })).toBeVisible();
  await expect(page.getByTestId('terminal-status')).toContainText('Caixa 1 (A): em dia', {
    timeout: 10_000,
  });
  await page.getByRole('button', { name: 'Continuar' }).click();

  // Step 2: the count is blind. Nothing says how much was sold or is expected.
  const main = page.getByRole('main');
  await expect(main).not.toContainText(/R\$\s\d/); // not a single amount on the screen
  await expect(page.getByLabel('Quem está fechando')).toHaveValue('Maria');
  await page.getByRole('button', { name: 'Continuar' }).click();
  await expect(page.getByText(/Conte o dinheiro da gaveta e digite o valor/)).toBeVisible();
  await page.getByLabel(/Quanto dinheiro tem na gaveta agora/).fill('80');
  await page.keyboard.press('Enter');

  // Step 3: still blind. Two card machines and the Pix checked on the phone.
  await expect(main).not.toContainText(/R\$\s\d/);
  await page.getByLabel('Total de cartão na maquininha', { exact: true }).fill('20');
  await page.getByRole('button', { name: '+ outra maquininha' }).click();
  // A slip of the finger (letters are not even accepted by the field).
  await page.getByLabel('Total de cartão na maquininha 2').fill('3000000');
  await page.getByRole('button', { name: 'Conferir' }).click();
  await expect(page.getByText('O valor máximo é R$ 99.999,99.')).toBeVisible();
  await page.getByLabel('Total de cartão na maquininha 2').fill('30');
  await page.getByLabel(/Total de Pix conferido/).fill('15');
  await page.getByRole('button', { name: 'Conferir' }).click();

  // Step 4: only now the expected amounts and the differences appear.
  await expect(page.getByTestId('cash-difference')).toContainText(brl('Dinheiro: faltou R$ 5,00'));
  await expect(page.getByTestId('card-difference')).toContainText('Cartão: confere!');
  await expect(page.getByTestId('pix-difference')).toContainText('Pix: confere!');
  await expect(main).toContainText(brl('Maquininha 1: R$ 20,00 · Maquininha 2: R$ 30,00'));
  const drawer = page.getByRole('region', { name: 'Dinheiro na gaveta' });
  await expect(drawer).toContainText(brl('Esperado: R$ 85,00'));
  await expect(drawer).toContainText(brl('Contado: R$ 80,00'));
  const all = page.getByTestId('by-terminal').getByRole('row').filter({ hasText: 'Todos' });
  await expect(all).toContainText(brl('R$ 80,00')); // total sold
  await expect(all).toContainText(brl('R$ 40,00')); // taken out
  await expect(all).toContainText(brl('R$ 10,00')); // put in

  // Count again: back to the count, which starts empty; the rest is kept.
  await page.getByRole('button', { name: 'Contar o dinheiro de novo' }).click();
  await expect(page.getByText(/Recontagem 1/)).toBeVisible();
  await expect(page.getByLabel(/Quanto dinheiro tem na gaveta agora/)).toHaveValue('');
  await page.getByLabel(/Quanto dinheiro tem na gaveta agora/).fill('85');
  await page.getByRole('button', { name: 'Continuar' }).click();
  await expect(page.getByLabel('Total de cartão na maquininha 2')).toHaveValue('30');
  await expect(page.getByLabel(/Total de Pix conferido/)).toHaveValue('15');
  await page.getByRole('button', { name: 'Conferir' }).click();
  await expect(page.getByTestId('cash-difference')).toContainText('Dinheiro: confere!');
  await page.getByLabel('Observações (opcional)').fill('Tudo conferido com a Ana.');
  await confirmClosing(page);

  // The summary of the day keeps everything that was informed.
  for (const check of ['cash-difference', 'card-difference', 'pix-difference'])
    await expect(page.getByTestId(check)).toContainText('confere!');
  const summary = page.getByRole('main');
  await expect(summary).toContainText('O dinheiro foi contado de novo 1 vez');
  await expect(summary).toContainText('Tudo conferido com a Ana.');
  await expect(summary).toContainText(/1 \(R\$\s40,00\)/); // sangria
  await expect(summary).toContainText(/1 \(R\$\s10,00\)/); // reforço
  await expect(page.getByTestId('late-records')).toHaveCount(0);

  // It prints on one A4 page.
  const pdf = await page.pdf({ preferCSSPageSize: true });
  expect((pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) ?? []).length).toBe(1);

  // The CSV now comes with the drawer movements too.
  const downloads: { name: string; path: Promise<string> }[] = [];
  page.on('download', (download) =>
    downloads.push({ name: download.suggestedFilename(), path: download.path() }),
  );
  await page.getByRole('button', { name: 'Baixar vendas (CSV)' }).click();
  await expect.poll(() => downloads.length).toBe(3);
  expect(downloads.map((download) => download.name.replace(/-\d{4}-\d{2}-\d{2}/, ''))).toEqual([
    'bazar-vendas.csv',
    'bazar-itens.csv',
    'bazar-movimentos.csv',
  ]);
  const movements = await readFile(await downloads[2]!.path, 'utf8');
  expect(movements).toContain('Guardar no cofre');
  expect(movements).toContain('40,00');

  // What the person in charge sees in the panel is the same closing.
  const dayId = new URL(page.url()).pathname.split('/').pop()!;
  const onServer = await server().admin<{
    day: { closedBy: string; recounts: number; cardMachineTotals: unknown[]; forcedClose: boolean };
    summary: { cash: { differenceCents: number }; card: { differenceCents: number } };
  }>('GET', `/days/${dayId}`);
  expect(onServer.day).toMatchObject({ closedBy: 'Maria', recounts: 1, forcedClose: false });
  expect(onServer.day.cardMachineTotals).toHaveLength(2);
  expect(onServer.summary.cash.differenceCents).toBe(0);
  expect(onServer.summary.card.differenceCents).toBe(0);
});

test('nothing checked on the card machine or Pix: the closing says so instead of inventing a zero', async ({
  page,
}) => {
  await openRegister(page, 'Maria', '50');
  await quickSale(page, ['BZ004'], 'Débito');
  await closingToReview(page, { cash: '60' });
  await expect(page.getByTestId('cash-difference')).toContainText(brl('Dinheiro: sobrou R$ 10,00'));
  await expect(page.getByTestId('card-difference')).toHaveText('Cartão: não foi conferido');
  await expect(page.getByTestId('pix-difference')).toHaveText('Pix: não foi conferido');
  await confirmClosing(page);
  await expect(page.getByTestId('card-difference')).toHaveText('Cartão: não foi conferido');
});

test('a computer is offline at closing: closed anyway on purpose, and its sale arrives marked', async ({
  browser,
}) => {
  test.setTimeout(180_000);
  const contextA = await browser.newContext();
  const a = await contextA.newPage();
  await pair(a, 'Caixa 1');
  await openRegister(a, 'Maria', '50');
  await waitForSync(a);
  const contextB = await browser.newContext();
  const b = await contextB.newPage();
  await pair(b, 'Caixa 2');
  await joinRegister(b, 'João');

  await quickSale(a, ['BZ001'], 'Pix'); // A-1: 5
  await quickSale(b, ['BZ002'], 'Dinheiro', '10'); // B-1: 10 in cash
  await Promise.all([waitForSync(a), waitForSync(b)]);

  // Computer 2 sells once more and loses the internet before the sale leaves.
  await quickSale(b, ['BZ003'], 'Dinheiro', '15'); // B-2: 15 in cash, still only on computer 2
  await expect(b.getByTestId('sync-indicator')).toContainText('1 a enviar');
  await b.waitForTimeout(1500); // it tells the server it still has one record to send
  await contextB.setOffline(true);
  await expect(b.getByTestId('sync-indicator')).toContainText('Funcionando sem internet');

  // Computer 1 closes. The list shows computer 2 is behind and does not let it pass unnoticed.
  await a.getByRole('link', { name: 'Fechar o dia' }).click();
  const status = a.getByTestId('terminal-status');
  await expect(status).toContainText('Caixa 1 (A): em dia', { timeout: 30_000 });
  await expect(status).toContainText('Caixa 2 (B): 1 venda ou anotação para enviar', {
    timeout: 30_000,
  });
  const go = a.getByRole('button', { name: 'Continuar' });
  await expect(go).toBeDisabled();
  await a.getByLabel(/Fechar mesmo assim/).check();
  await expect(
    a.getByText(/As vendas pendentes de Caixa 2 vão entrar como “após o fechamento”/),
  ).toBeVisible();
  await go.click();
  // The drawer already has the R$ 15 the server does not know about: 50 + 10 + 15.
  await a.getByLabel(/Quanto dinheiro tem na gaveta agora/).fill('75');
  await a.getByRole('button', { name: 'Continuar' }).click();
  await a.getByRole('button', { name: 'Conferir' }).click();
  await expect(a.getByTestId('cash-difference')).toContainText(brl('Dinheiro: sobrou R$ 15,00'));
  await expect(a.getByText(/Caixa 2 ainda não enviou tudo/)).toBeVisible();
  await a.getByRole('button', { name: 'Fechar o dia' }).click();
  const confirm = a.getByRole('dialog', { name: 'Fechar mesmo com computador pendente?' });
  await confirm.getByRole('button', { name: 'Fechar assim mesmo' }).click();
  await expect(a.getByRole('heading', { name: /^Resumo do dia/, level: 1 })).toBeVisible();
  await expect(a.getByText('Fechado com computador pendente.')).toBeVisible();
  await expect(a.getByTestId('late-records')).toHaveCount(0);

  // The internet of computer 2 comes back: its sale is accepted, never refused, and marked.
  await contextB.setOffline(false);
  await waitForSync(b);
  await b.getByRole('link', { name: 'Vendas', exact: true }).click();
  await expect(b.getByRole('row').filter({ hasText: 'B-2' })).toContainText('Após o fechamento', {
    timeout: 30_000,
  });
  await b.getByTestId('sync-indicator').click();
  await expect(b.getByTestId('sync-status')).not.toContainText('atenção');
  await b.getByRole('link', { name: 'Vender' }).click();
  await expect(b.getByRole('heading', { name: 'O caixa de hoje já foi fechado' })).toBeVisible();

  // The summary on computer 1 now shows it, highlighted, and the drawer adds up.
  const late = a.getByTestId('late-records');
  await expect(late).toBeVisible({ timeout: 30_000 });
  await expect(late.getByRole('row').filter({ hasText: 'Venda B-2' })).toContainText(
    brl('R$ 15,00'),
  );
  await expect(a.getByRole('main')).toContainText(
    /Chegaram depois do fechamento: 1 venda \(R\$\s15,00\)/,
  );
  await expect(a.getByTestId('cash-difference')).toContainText('Dinheiro: confere!');

  // And the panel of the person in charge tells the same story.
  const dayId = new URL(a.url()).pathname.split('/').pop()!;
  const onServer = await server().admin<{
    day: { forcedClose: boolean };
    summary: { late: { salesCount: number; grossCents: number }; salesCount: number };
  }>('GET', `/days/${dayId}`);
  expect(onServer.day.forcedClose).toBe(true);
  expect(onServer.summary.late).toMatchObject({ salesCount: 1, grossCents: 1500 });
  expect(onServer.summary.salesCount).toBe(3);

  await contextA.close();
  await contextB.close();
});

test('a sale that arrives during the check stops the closing; what was typed is not lost by accident', async ({
  browser,
}) => {
  test.setTimeout(180_000);
  const contextA = await browser.newContext();
  const a = await contextA.newPage();
  await pair(a, 'Caixa 1');
  await openRegister(a, 'Maria', '50');
  await waitForSync(a);
  const contextB = await browser.newContext();
  const b = await contextB.newPage();
  await pair(b, 'Caixa 2');
  await joinRegister(b, 'João');
  await waitForSync(b);

  await closingToReview(a, { cash: '50', terminals: ['Caixa 1 (A)', 'Caixa 2 (B)'] });
  await expect(a.getByTestId('cash-difference')).toContainText('confere!');
  await expect(a.getByRole('region', { name: 'Dinheiro na gaveta' })).toContainText(
    brl('Fundo de troco R$ 50,00 \\+ vendas em dinheiro R$ 0,00'),
  );

  // Computer 2 did not stop selling. The totals on computer 1's screen are now old.
  await quickSale(b, ['BZ002'], 'Dinheiro', '10');
  await waitForSync(b);
  await a.getByRole('button', { name: 'Fechar o dia' }).click();
  await a
    .getByRole('dialog', { name: 'Fechar o dia?' })
    .getByRole('button', { name: 'Fechar o dia' })
    .click();
  await expect(a.getByText(/Entrou uma venda ou anotação enquanto você conferia/)).toBeVisible();
  await expect(a.getByTestId('cash-difference')).toContainText(brl('Dinheiro: faltou R$ 10,00'));

  // A click on the menu asks before throwing away what was typed.
  await a.getByRole('link', { name: 'Vendas', exact: true }).click();
  const leave = a.getByRole('dialog', { name: 'Sair do fechamento?' });
  await leave.getByRole('button', { name: 'Continuar o fechamento' }).click();
  await expect(a.getByTestId('cash-difference')).toBeVisible();

  // Going back step by step and changing the count is a recount too.
  await a.getByRole('button', { name: 'Voltar' }).click();
  await a.getByRole('button', { name: 'Voltar' }).click();
  await a.getByLabel(/Quanto dinheiro tem na gaveta agora/).fill('60');
  await a.keyboard.press('Enter');
  await expect(a.getByLabel('Total de cartão na maquininha', { exact: true })).toBeFocused();
  await a.keyboard.press('Enter');
  await expect(a.getByTestId('cash-difference')).toContainText('confere!');

  // Computer 2 has a customer at the moment the day is closed.
  await scan(b, 'BZ004');
  await confirmClosing(a);
  await expect(a.getByRole('main')).toContainText('O dinheiro foi contado de novo 1 vez');
  await expect(b.getByTestId('sale-kept')).toContainText(brl('R$ 20,00'), { timeout: 30_000 });
  await b.getByRole('button', { name: 'Terminar esta venda' }).click();
  await expect(b.getByText('1 peça', { exact: true })).toBeVisible();
  await b.keyboard.press('F4');
  const payment = b.getByRole('dialog', { name: 'Pagamento' });
  await payment.getByRole('button', { name: /^Pix/ }).click();
  await payment.getByRole('button', { name: /FINALIZAR/ }).click();
  await expect(b.getByText('Venda B-2 registrada')).toBeVisible();

  // After the closing only the late sale can be cancelled, not the ones already counted.
  await b.getByRole('link', { name: 'Vendas', exact: true }).click();
  await b.getByRole('button', { name: 'Ver venda B-2' }).click();
  const late = b.getByRole('dialog', { name: /^Venda B-2/ });
  await expect(late.getByRole('button', { name: 'Cancelar venda' })).toBeVisible();
  await late.getByRole('button', { name: 'Fechar' }).click();
  await b.getByRole('button', { name: 'Ver venda B-1' }).click();
  const counted = b.getByRole('dialog', { name: /^Venda B-1/ });
  await expect(counted.getByText(/Este dia já foi fechado/)).toBeVisible();
  await expect(counted.getByRole('button', { name: 'Cancelar venda' })).toHaveCount(0);

  await contextA.close();
  await contextB.close();
});

test('a computer without contact since before the opening: the closing asks whether it was used', async ({
  browser,
  page,
}) => {
  // Computer 2 was linked, then switched off before the day started.
  await pair(page, 'Caixa 1');
  const contextB = await browser.newContext();
  const b = await contextB.newPage();
  await pair(b, 'Caixa 2');
  await contextB.close();
  await page.waitForTimeout(1500);

  await openRegister(page, 'Maria', '0');
  await waitForSync(page);
  await page.getByRole('link', { name: 'Fechar o dia' }).click();
  await expect(page.getByTestId('absent-terminals')).toContainText('Caixa 2 não fez contato', {
    timeout: 30_000,
  });
  const go = page.getByRole('button', { name: 'Continuar' });
  await expect(go).toBeDisabled();
  await page.getByLabel('Ninguém vendeu em Caixa 2 hoje.').check();
  await go.click();
  await page.getByLabel(/Quanto dinheiro tem na gaveta agora/).fill('0');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('cash-difference')).toContainText('confere!');
  await confirmClosing(page);
  await expect(page.getByText('Fechado com computador pendente.')).toHaveCount(0);
});

test('two computers without contact: one box for both, as the staging test answers it', async ({
  browser,
  page,
}) => {
  await pair(page, 'Caixa 1');
  for (const name of ['Caixa 2', 'Caixa 3']) {
    const context = await browser.newContext();
    await pair(await context.newPage(), name);
    await context.close();
  }
  await page.waitForTimeout(1500);

  await openRegister(page, 'Maria', '0');
  await waitForSync(page);
  await closingToReview(page, { cash: '0', notUsed: ['Caixa 2', 'Caixa 3'] });
  await expect(page.getByTestId('cash-difference')).toContainText('confere!');
});
