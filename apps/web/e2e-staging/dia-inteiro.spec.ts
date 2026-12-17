// One whole day of the bazaar on the published staging: three computers, one of them
// without internet for a while. setup.ts checks that nobody is using staging, and
// teardown.ts erases everything that is made here.
//
// Light on purpose: 5 sales, a few hundred rows written to D1. The daily limit of
// D1 is per account and shared with production: do not add volume here, and do not
// run heavy tests on staging on a day the bazaar is open.
import { expect, test, type Page } from '@playwright/test';
import { TEST_NAME } from '../../api/scripts/clean-staging.mjs';
import {
  closingToReview,
  confirmClosing,
  pair,
  quickSale,
  waitForServiceWorker,
  waitForSync,
} from '../e2e/helpers';
import { Admin } from './admin';

const PEOPLE = ['Teste Um', 'Teste Dois', 'Teste Três'];
const scanField = (page: Page) => page.getByPlaceholder('Leia a etiqueta ou digite o código');

test('three computers open, sell, lose the internet, cancel and close a day on staging', async ({
  browser,
}) => {
  const admin = await Admin.login();
  const pages: Page[] = [];
  for (const index of PEOPLE.keys()) {
    const page = await (await browser.newContext()).newPage();
    await pair(page, `${TEST_NAME} ${index + 1}`, await admin.pairingCode());
    pages.push(page);
  }
  const [one, two, three] = pages as [Page, Page, Page];
  const { terminals } = await admin.today();
  const mine = terminals.filter((terminal) => terminal.name.startsWith(TEST_NAME));
  expect(mine).toHaveLength(3);
  // Computers of rehearsals: setup.ts checked that none was used in the last hour, and the day is
  // opened here, so none can have sold in it. The closing asks a person to say so.
  const others = terminals
    .filter((terminal) => terminal.active && !terminal.name.startsWith(TEST_NAME))
    .map((terminal) => terminal.name);
  const letter = (index: number) =>
    mine.find((terminal) => terminal.name === `${TEST_NAME} ${index + 1}`)!.shortCode;

  await test.step('the three open the day at the same moment', async () => {
    await Promise.all(
      pages.map(async (page, index) => {
        await page.getByRole('link', { name: 'Abrir caixa' }).click();
        await page.getByLabel('Seu nome').fill(PEOPLE[index]!);
        await page.getByLabel(/fundo de troco/).fill('100');
      }),
    );
    await Promise.all(
      pages.map(async (page) => {
        await page.getByRole('button', { name: /^(Abrir|Entrar no) caixa$/ }).click();
        // There is internet: nobody may be asked to confirm the date.
        const stopped = page.getByLabel(/^Hoje é mesmo/);
        await expect(scanField(page).or(stopped)).toBeVisible();
        await expect(stopped).toBeHidden();
        await expect(scanField(page)).toBeFocused();
      }),
    );
    for (const page of pages) await waitForSync(page);
  });

  await test.step('the three sell at the same time', async () => {
    await Promise.all([
      quickSale(one, ['BZ001', 'BZ002'], 'Dinheiro', '20'), // R$ 15
      quickSale(two, ['BZ003'], 'Pix'), // R$ 15
      quickSale(three, ['BZ005'], 'Débito'), // R$ 30
    ]);
    await quickSale(two, ['BZ004'], 'Dinheiro', '20'); // R$ 20, cancelled later
  });

  const dayId = (await admin.today()).todayId;
  const numbersOnServer = async () =>
    (await admin.salesOf(dayId)).map(({ sale }) => `${sale.terminalCode}-${sale.number}`).sort();
  const label = (index: number, number: number) => `${letter(index)}-${number}`;
  const firstSales = [label(0, 1), label(1, 1), label(1, 2), label(2, 1)].sort();

  await test.step('the third computer loses the internet, keeps selling and comes back', async () => {
    await expect.poll(numbersOnServer, { timeout: 60_000 }).toEqual(firstSales);
    await waitForServiceWorker(three);
    await three.context().setOffline(true);
    await quickSale(three, ['BZ002'], 'Dinheiro', '10'); // R$ 10
    await quickSale(three, ['BZ001'], 'Pix'); // R$ 5
    await expect(three.getByTestId('sync-indicator')).toContainText('sem internet', {
      timeout: 30_000,
    });
    expect(await numbersOnServer()).toEqual(firstSales);
    await three.context().setOffline(false);
    // Both arrive, once each.
    await expect
      .poll(numbersOnServer, { timeout: 90_000 })
      .toEqual([...firstSales, label(2, 2), label(2, 3)].sort());
    await waitForSync(three);
  });

  await test.step('the first computer cancels a sale of the second', async () => {
    await one.getByRole('link', { name: 'Vendas', exact: true }).click();
    await one
      .getByRole('button', { name: `Ver venda ${label(1, 2)}`, exact: true })
      .click({ timeout: 40_000 });
    await one
      .getByRole('dialog', { name: new RegExp(`^Venda ${label(1, 2)}`) })
      .getByRole('button', { name: 'Cancelar venda' })
      .click();
    const cancel = one.getByRole('dialog', { name: /^Cancelar a venda/ });
    await expect(cancel.getByText(/Esta venda foi feita em/)).toBeVisible();
    await cancel.getByRole('button', { name: 'Cliente desistiu' }).click();
    await cancel.getByRole('button', { name: 'Cancelar venda' }).click();
    await expect(one.getByText(new RegExp(`Venda ${label(1, 2)} cancelada`))).toBeVisible();
    await two.getByRole('link', { name: 'Vendas', exact: true }).click();
    await expect(two.getByRole('row').filter({ hasText: label(1, 2) })).toContainText('Cancelada', {
      timeout: 40_000,
    });
  });

  await test.step('the day is closed once, for everybody, and the panel has the same numbers', async () => {
    // Drawer: 100 + 15 + 10. Card: 30. Pix: 15 + 5.
    await closingToReview(one, {
      cash: '125',
      machines: ['30'],
      pix: '20',
      terminals: mine.map((terminal) => `${terminal.name} (${terminal.shortCode})`),
      notUsed: others,
    });
    for (const check of ['cash-difference', 'card-difference', 'pix-difference'])
      await expect(one.getByTestId(check)).toContainText('confere!');
    await confirmClosing(one);

    const { today } = await admin.today();
    expect(today?.day.closedAt).not.toBeNull();
    expect(today?.summary).toMatchObject({ grossCents: 7500, salesCount: 5 });
    expect(today?.summary.cash).toMatchObject({ expectedCents: 12_500, differenceCents: 0 });
    for (const page of [two, three]) {
      await page.goto('/');
      await expect(
        page.getByRole('heading', { name: 'O caixa de hoje já foi fechado' }),
      ).toBeVisible({ timeout: 40_000 });
    }
  });

  for (const page of pages) await page.context().close();
  await admin.logout();
});
