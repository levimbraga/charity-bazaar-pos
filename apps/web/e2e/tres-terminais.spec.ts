// Three computers selling at the same time on one shared cash day, against the
// real server: what one does reaches the others, and the day closes once for all.
import { expect, test, type BrowserContext, type Page } from './fixtures';
import {
  brl,
  closingToReview,
  confirmClosing,
  joinRegister,
  openRegister,
  pair,
  quickSale,
  waitForServiceWorker,
  waitForSync,
} from './helpers';

interface Terminal {
  context: BrowserContext;
  page: Page;
}

/** One more computer of the bazaar: its own browser, its own local database. */
async function newTerminal(
  browser: import('@playwright/test').Browser,
  name: string,
): Promise<Terminal> {
  const context = await browser.newContext();
  const page = await context.newPage();
  await pair(page, name);
  return { context, page };
}

const cards = (page: Page) => page.locator('dl');
const saleButton = (page: Page, label: string) =>
  page.getByRole('button', { name: `Ver venda ${label}`, exact: true });

test('three computers share one cash day: sales, cancel from another computer, drawer movement, one closing', async ({
  browser,
}) => {
  test.setTimeout(180_000);

  // Computer 1 is linked and opens the day; the others are linked after and only join it.
  const a = await newTerminal(browser, 'Caixa 1');
  await openRegister(a.page, 'Maria', '100');
  await waitForSync(a.page);

  const b = await newTerminal(browser, 'Caixa 2');
  await expect(
    b.page.getByRole('heading', { name: 'O caixa de hoje já está aberto' }),
  ).toBeVisible();
  // Nobody is asked for the float again: there is one drawer and it was counted once.
  await b.page.getByRole('link', { name: 'Entrar no caixa' }).click();
  await expect(b.page.getByLabel('Seu nome')).toBeVisible();
  await expect(b.page.getByLabel(/fundo de troco/)).toHaveCount(0);
  await joinRegister(b.page, 'João');

  const c = await newTerminal(browser, 'Caixa 3');
  await joinRegister(c.page, 'Ana');
  await expect(c.page.getByText('Caixa 3 · Operador: Ana')).toBeVisible();

  // Everybody sells at the same time; each computer numbers its own sales.
  await Promise.all([
    quickSale(a.page, ['BZ001', 'BZ002'], 'Dinheiro', '20'), // A-1: R$ 15 in cash
    quickSale(b.page, ['BZ003'], 'Pix'), // B-1: R$ 15
    quickSale(c.page, ['BZ005'], 'Débito'), // C-1: R$ 30
  ]);
  await expect(a.page.getByText('Venda A-1 registrada')).toBeVisible();
  await expect(b.page.getByText('Venda B-1 registrada')).toBeVisible();
  await expect(c.page.getByText('Venda C-1 registrada')).toBeVisible();
  await quickSale(b.page, ['BZ004'], 'Dinheiro', '20'); // B-2: R$ 20 in cash
  await expect(b.page.getByText('Venda B-2 registrada')).toBeVisible();

  // Computer 3 takes money out of the drawer (F9).
  await c.page.keyboard.press('F9');
  const movement = c.page.getByRole('dialog', { name: 'Movimentar gaveta' });
  await movement.getByRole('button', { name: 'Retirar dinheiro' }).click();
  await movement.getByLabel('Valor').fill('50');
  await movement.getByRole('button', { name: 'Guardar no cofre' }).click();
  await movement.getByRole('button', { name: 'Anotar' }).click();
  await movement.getByRole('button', { name: 'Confirmar' }).click();
  await expect(movement).toBeHidden();

  // Everything reaches the server (a sale waits 15 s first, so "Desfazer" can erase it).
  await Promise.all([waitForSync(a.page), waitForSync(b.page), waitForSync(c.page)]);

  // Computer 1 sees the whole day, and can look at one computer at a time.
  await a.page.getByRole('link', { name: 'Vendas', exact: true }).click();
  // (each computer asks the server for news every 10 s)
  await expect(saleButton(a.page, 'C-1')).toBeVisible({ timeout: 30_000 });
  await expect(saleButton(a.page, 'B-2')).toBeVisible({ timeout: 30_000 });
  await expect(cards(a.page)).toContainText(brl('R$ 80,00')); // 15 + 15 + 30 + 20
  await a.page.getByLabel('Computador:').selectOption({ label: 'Caixa 2 (B)' });
  await expect(saleButton(a.page, 'B-1')).toBeVisible();
  await expect(saleButton(a.page, 'A-1')).toHaveCount(0);
  await expect(cards(a.page)).toContainText(brl('R$ 35,00'));
  await a.page.getByLabel('Computador:').selectOption({ label: 'Todos' });
  await expect(a.page.getByRole('tab', { name: 'Movimentos da gaveta (1)' })).toBeVisible({
    timeout: 30_000,
  });
  await a.page.getByRole('tab', { name: 'Movimentos da gaveta (1)' }).click();
  await expect(a.page.getByRole('row').filter({ hasText: 'Guardar no cofre' })).toContainText(
    brl('R$ 50,00'),
  );
  await a.page.getByRole('tab', { name: /^Vendas/ }).click();

  // Computer 1 cancels a sale made on computer 2; the screen says whose sale it is.
  await saleButton(a.page, 'B-2').click();
  await a.page
    .getByRole('dialog', { name: /^Venda B-2/ })
    .getByRole('button', { name: 'Cancelar venda' })
    .click();
  const cancel = a.page.getByRole('dialog', { name: /Cancelar a venda B-2 de R\$\s20,00\?/ });
  await expect(cancel.getByText(/Esta venda foi feita em Caixa 2 \(B\) por João/)).toBeVisible();
  await cancel.getByRole('button', { name: 'Cliente desistiu' }).click();
  await cancel.getByRole('button', { name: 'Cancelar venda' }).click();
  await expect(
    a.page.getByText(/Venda B-2 cancelada\. .*devolva R\$\s20,00 em dinheiro/),
  ).toBeVisible();

  // ...and computer 2 learns about it by itself.
  await b.page.getByRole('link', { name: 'Vendas', exact: true }).click();
  await expect(b.page.getByRole('row').filter({ hasText: 'B-2' })).toContainText('Cancelada', {
    timeout: 30_000,
  });
  await expect(cards(b.page)).toContainText(brl('R$ 60,00'));

  // Closing, on any computer: it shows whether every computer has sent everything.
  // One drawer: float 100 + 15 in cash (A-1; B-2 was cancelled) - 50 taken out.
  // Card: 30 on debit (C-1). Pix: 15 (B-1).
  await closingToReview(a.page, {
    cash: '65',
    machines: ['30'],
    pix: '15',
    terminals: ['Caixa 1 (A)', 'Caixa 2 (B)', 'Caixa 3 (C)'],
  });
  for (const check of ['cash-difference', 'card-difference', 'pix-difference'])
    await expect(a.page.getByTestId(check)).toContainText('confere!');
  await confirmClosing(a.page);
  await expect(a.page.getByTestId('cash-difference')).toContainText('confere!');
  const perComputer = a.page.getByTestId('by-terminal');
  await expect(perComputer.getByRole('row').filter({ hasText: 'Caixa 1' })).toContainText(
    brl('R$ 15,00'),
  );
  await expect(perComputer.getByRole('row').filter({ hasText: 'Caixa 2' })).toContainText(
    brl('R$ 15,00'),
  );
  await expect(perComputer.getByRole('row').filter({ hasText: 'Caixa 3' })).toContainText(
    brl('R$ 30,00'),
  );

  // The other computers stop selling by themselves and can see the same summary.
  await b.page.getByRole('link', { name: 'Vender' }).click();
  await expect(b.page.getByRole('heading', { name: 'O caixa de hoje já foi fechado' })).toBeVisible(
    { timeout: 30_000 },
  );
  await c.page.goto('/');
  await expect(c.page.getByRole('heading', { name: 'O caixa de hoje já foi fechado' })).toBeVisible(
    { timeout: 30_000 },
  );
  await c.page.getByRole('link', { name: 'Ver o resumo do dia' }).click();
  await expect(c.page.getByRole('heading', { name: /^Resumo do dia/, level: 1 })).toBeVisible();
  await expect(c.page.getByTestId('cash-difference')).toContainText('confere!');

  // A customer shows up after the closing: the sale is kept, marked, never lost.
  await c.page.goto('/');
  await c.page.getByRole('link', { name: 'Continuar vendendo hoje' }).click();
  await c.page.getByLabel('Seu nome').fill('Ana');
  await c.page.getByRole('button', { name: 'Continuar vendendo' }).click();
  await expect(c.page.getByPlaceholder('Leia a etiqueta ou digite o código')).toBeFocused();
  await expect(c.page.getByText(/entram marcadas como “após o fechamento”/)).toBeVisible();
  await quickSale(c.page, ['BZ001'], 'Pix');
  // Marked on the computer that sold it straight away, before it reaches the server.
  await c.page.getByRole('link', { name: 'Vendas', exact: true }).click();
  await expect(c.page.getByRole('row').filter({ hasText: 'C-2' })).toContainText(
    'Após o fechamento',
  );
  await waitForSync(c.page);
  await a.page.getByRole('link', { name: 'Vendas', exact: true }).click();
  await expect(a.page.getByRole('row').filter({ hasText: 'C-2' })).toContainText(
    'Após o fechamento',
    { timeout: 30_000 },
  );

  for (const terminal of [a, b, c]) await terminal.context.close();
});

const openDay = async (page: Page, operator: string, float: string, offline = false) => {
  await page.getByRole('link', { name: 'Abrir caixa' }).click();
  await page.getByLabel('Seu nome').fill(operator);
  await page.getByLabel(/fundo de troco/).fill(float);
  if (offline) await page.getByLabel(/^Hoje é mesmo/).check();
  await page.getByRole('button', { name: 'Abrir caixa' }).click();
  await expect(page.getByPlaceholder('Leia a etiqueta ou digite o código')).toBeFocused({
    timeout: 15_000,
  });
};

/** One day only on this computer, with the sales of both, and nothing refused. */
async function expectOneSharedDay(page: Page): Promise<void> {
  await page.getByRole('link', { name: 'Vendas', exact: true }).click();
  await expect(saleButton(page, 'A-1')).toBeVisible({ timeout: 30_000 });
  await expect(saleButton(page, 'B-1')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByLabel('Dia:').getByRole('option')).toHaveCount(1);
  await page.getByTestId('sync-indicator').click();
  await expect(page.getByTestId('sync-status')).not.toContainText('atenção');
}

test('two computers clicking "Abrir caixa" at the same moment end up in the same day', async ({
  browser,
}) => {
  const a = await newTerminal(browser, 'Caixa 1');
  const b = await newTerminal(browser, 'Caixa 2');

  // Both see "closed" and both open, with different floats. Each one asks the server
  // first, so a few milliseconds decide whether the second one opens too or just joins
  // the day of the first. Either way: one day, every sale in it.
  await Promise.all([openDay(a.page, 'Maria', '50'), openDay(b.page, 'João', '80')]);
  await Promise.all([quickSale(a.page, ['BZ001'], 'Pix'), quickSale(b.page, ['BZ002'], 'Pix')]);
  await Promise.all([waitForSync(a.page), waitForSync(b.page)]);
  for (const { page } of [a, b]) await expectOneSharedDay(page);

  for (const terminal of [a, b]) await terminal.context.close();
});

test('a computer that opened the day without internet joins the day of the first, and the closing shows both floats', async ({
  browser,
}) => {
  const a = await newTerminal(browser, 'Caixa 1');
  const b = await newTerminal(browser, 'Caixa 2');

  // Computer 2 loses the internet, so it cannot know that computer 1 opens the day.
  // (It was installed before: the app itself is already saved on it.)
  await waitForServiceWorker(b.page);
  await expect
    .poll(() => b.page.evaluate(async () => (await caches.keys()).length))
    .toBeGreaterThan(0);
  await b.context.setOffline(true);
  await b.page.reload();
  await expect(b.page.getByRole('heading', { name: 'O caixa está fechado' })).toBeVisible();
  await openDay(a.page, 'Maria', '50');
  await waitForSync(a.page);
  await openDay(b.page, 'João', '80', true);
  await quickSale(a.page, ['BZ001'], 'Pix');
  await quickSale(b.page, ['BZ002'], 'Pix');

  // The internet comes back: its opening and its sale go to the same day.
  await b.context.setOffline(false);
  await Promise.all([waitForSync(a.page), waitForSync(b.page)]);
  for (const { page } of [a, b]) await expectOneSharedDay(page);

  // The two floats did not match: the closing shows it, so a person can check.
  await a.page.getByRole('link', { name: 'Fechar o dia' }).click();
  const conflict = a.page.getByTestId('opening-conflict');
  await expect(conflict).toBeVisible({ timeout: 30_000 });
  await expect(conflict).toContainText(/Vale o primeiro que chegou: R\$\s50,00, por Maria/);
  await expect(conflict).toContainText(/Caixa 2.*informou R\$\s80,00 \(João\)/);

  for (const terminal of [a, b]) await terminal.context.close();
});
