// The panel of the person in charge, used the way she will use it: on a phone,
// while a computer of the cash register sells.
import { readFile } from 'node:fs/promises';
import { strFromU8, unzipSync } from 'fflate';
import { expect, server, test, type Page } from './fixtures';
import { brl, openRegister, quickSale, scan, total, waitForSync } from './helpers';
import { seedBusyMonth } from './seed';
import { MIN_TOUCH_TARGET_PX, sweep, type Problem } from './sweep';

const PHONE = { width: 390, height: 844 };
test.use({ viewport: PHONE, hasTouch: true, isMobile: true });

const sections = (page: Page) => page.getByRole('navigation', { name: 'Seções do painel' });
const goTo = (page: Page, name: string) => sections(page).getByRole('link', { name }).click();

async function signIn(page: Page): Promise<void> {
  await page.goto('/admin');
  await page.getByLabel('Senha do painel').fill(server().adminPassword);
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByRole('heading', { name: 'Hoje', level: 1 })).toBeVisible();
}

/** Nothing may be wider than the phone: no sideways scrolling. */
async function expectFitsThePhone(page: Page, screen: string): Promise<void> {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, `${screen} scrolls sideways`).toBeLessThanOrEqual(0);
}

test('the person in charge follows the bazaar from her phone', async ({ page, browser }) => {
  const problems: Problem[] = [];
  const check = async (screen: string) => {
    problems.push(...(await sweep(page, screen, MIN_TOUCH_TARGET_PX)));
    await expectFitsThePhone(page, screen);
  };

  // ---- Entering ----
  await page.goto('/admin');
  await expect(page.getByLabel('Senha do painel')).toBeVisible();
  await check('entrar');
  await page.getByLabel('Senha do painel').fill('senha-errada-000');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByRole('main').getByRole('alert')).toHaveText(
    'Senha errada. Confira e tente de novo.',
  );
  await page.getByLabel('Senha do painel').fill(server().adminPassword);
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByTestId('today-state')).toHaveText('O caixa ainda não abriu hoje.');
  await check('hoje, sem caixa aberto');

  // ---- A computer of the cash register is linked with a code from the panel ----
  await goTo(page, 'Mais');
  await expect(page.getByRole('heading', { name: 'Mais', level: 1 })).toBeVisible();
  await check('mais');
  await page.getByRole('link', { name: /Computadores do caixa/ }).click();
  await expect(page.getByText('Nenhum computador ligado ao bazar ainda.')).toBeVisible();
  await page.getByRole('button', { name: 'Adicionar computador do caixa' }).click();
  const shown = await page.getByTestId('pairing-code').locator('p.money').innerText();
  const code = shown.replace(/\D/g, '');
  expect(code).toHaveLength(6);
  await check('computadores, com o código');

  const desk = await browser.newContext({
    viewport: { width: 1366, height: 768 },
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo',
  });
  const cashier = await desk.newPage();
  await cashier.goto('/');
  await cashier.getByLabel('Código de 6 números').fill(code);
  await cashier.getByLabel('Nome deste computador').fill('Caixa da entrada');
  await cashier.getByRole('button', { name: 'Ligar este computador' }).click();
  await expect(cashier.getByRole('link', { name: 'Vender' })).toBeVisible();
  await waitForSync(cashier);
  await openRegister(cashier, 'Maria', '50');
  await quickSale(cashier, ['BZ002', 'BZ001'], 'Pix');
  await quickSale(cashier, ['BZ005'], 'Dinheiro');
  await waitForSync(cashier);

  await page.reload();
  const list = page.getByTestId('terminals-list');
  await expect(list.getByRole('listitem')).toHaveCount(1);
  await expect(list).toContainText('Caixa da entrada');
  await check('computadores');

  // ---- Today ----
  await goTo(page, 'Hoje');
  await expect(page.getByTestId('today-state')).toContainText('Dia aberto por Maria');
  await expect(page.getByTestId('today-total')).toHaveText(brl('R$ 45,00'));
  await expect(page.getByRole('main')).toContainText('2 vendas · 3 peças');
  await expect(page.getByTestId('terminal-status')).toContainText('Caixa da entrada');
  await check('hoje');

  // ---- Month: figures, cards instead of a wide table, and the three exports ----
  await goTo(page, 'Mês');
  await expect(page.getByTestId('month-total')).toHaveText(brl('R$ 45,00'));
  // One card for the day and one for the total of the month.
  await expect(page.getByTestId('month-cards').getByRole('link')).toHaveCount(1);
  await expect(page.getByTestId('month-cards')).toContainText('Total do mês');
  await expect(page.getByTestId('month-table')).toBeHidden();
  await check('mês');

  const [xlsx] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Baixar Excel (.xlsx)' }).click(),
  ]);
  expect(xlsx.suggestedFilename()).toMatch(/^relatorio-bazar-\d{4}-\d{2}\.xlsx$/);
  const files = unzipSync(new Uint8Array(await readFile(await xlsx.path())));
  const part = (name: string) => {
    const bytes = files[name];
    expect(bytes, `the spreadsheet has ${name}`).toBeDefined();
    return strFromU8(bytes!);
  };
  const strings = part('xl/sharedStrings.xml');
  expect(strings).toContain('Bazar Casa Transitória — Relatório de ');
  const days = part('xl/worksheets/sheet1.xml');
  // One day in row 5, the total in row 6: formulas, with the value Excel shows before recalculating.
  const cell = (ref: string) =>
    new RegExp(`<c r="${ref}"[^>]*>(.*?)</c>`).exec(days)?.[1] ?? `no cell ${ref}`;
  expect(cell('I6')).toBe('<f>SUM(I5:I5)</f><v>45.00</v>');
  expect(cell('E6')).toBe('<f>SUM(E5:E5)</f><v>30.00</v>');
  expect(cell('C6')).toBe('<f>SUM(C5:C5)</f><v>2</v>');
  expect(cell('H5')).toBe('<v>15.00</v>');
  expect(days).toMatch(/<c r="H5" s="\d+">/); // a number: no t="s" (text)
  // Numbers, never text: no cell of the day row is an inline or shared string with "R$".
  expect(strings).not.toMatch(/R\$\s?\d/);
  // The second sheet reads the totals of the first one (the quote is escaped inside XML).
  expect(part('xl/worksheets/sheet2.xml')).toMatch(/<f>(&apos;|')Dia a dia(&apos;|')!E6<\/f>/);
  expect(part('xl/workbook.xml')).toContain('Formas de pagamento');

  const [csv] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Baixar CSV' }).click(),
  ]);
  expect(csv.suggestedFilename()).toMatch(/^relatorio-bazar-\d{4}-\d{2}\.csv$/);
  const lines = (await readFile(await csv.path(), 'utf8')).replace(/^\uFEFF/, '').split(/\r?\n/);
  expect(lines[0]).toContain('Data;Dia da semana;Vendas;Peças;Dinheiro;Débito;Crédito;Pix;Total');
  expect(lines[1]).toContain(';2;3;30,00;0,00;0,00;15,00;45,00;');

  await page.getByRole('button', { name: 'Mês anterior' }).click();
  await expect(page.getByText('Nenhum dia de caixa neste mês.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Próximo mês' })).toBeEnabled();

  // ---- Days ----
  await goTo(page, 'Dias');
  const dayList = page.getByTestId('days-list');
  await expect(dayList.getByRole('listitem')).toHaveCount(1);
  await expect(dayList).toContainText('Aberto');
  await check('dias');
  await dayList.getByRole('link').click();
  await expect(page.getByRole('heading', { name: /^Dia \d{2}\/\d{2}\/\d{4}$/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Vendas (2)' })).toBeVisible();
  await expect(page.getByText(/O dia de hoje ainda está aberto/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Fechar o dia' })).toHaveCount(0);
  await expect(page.getByTestId('by-terminal-cards')).toContainText('Caixa da entrada');
  await check('um dia');

  // ---- Price tiers: the warning, and the new tier reaches the cash register ----
  await goTo(page, 'Faixas');
  const tiers = page.getByTestId('tiers-list');
  await expect(tiers.getByRole('listitem')).toHaveCount(5);
  await check('faixas');
  await page.getByRole('button', { name: 'Editar faixa R$ 10 (BZ002)' }).click();
  await expect(page.getByLabel('Valor')).toBeVisible();
  await check('faixas, edição');
  await page.getByLabel('Valor').fill('12');
  await page.getByRole('button', { name: 'Salvar' }).click();
  const warning = page.getByRole('dialog', { name: 'Mudar o valor desta faixa?' });
  await expect(warning).toContainText(brl('As tags da gráfica desta faixa mostram R$ 10,00.'));
  await check('faixas, aviso de mudança de valor');
  await warning.getByRole('button', { name: 'Criar faixa nova' }).click();
  await expect(tiers.getByRole('listitem')).toHaveCount(6);
  await expect(tiers).toContainText('BZ006');
  await expect(tiers).toContainText('BZ002');

  // ---- Settings: the PIN of the computers ----
  await goTo(page, 'Mais');
  await page.getByRole('link', { name: /Configurações/ }).click();
  await expect(page.getByText(/ainda usam o PIN de fábrica/)).toBeVisible();
  await check('configurações');
  await page.getByLabel('Novo PIN', { exact: true }).fill('4321');
  await page.getByLabel('Repita o novo PIN').fill('4322');
  await page.getByRole('button', { name: 'Salvar o PIN' }).click();
  await expect(page.getByRole('main').getByRole('alert')).toHaveText(
    'Os dois PINs não são iguais. Digite de novo.',
  );
  await page.getByLabel('Repita o novo PIN').fill('4321');
  await page.getByRole('button', { name: 'Salvar o PIN' }).click();
  await expect(page.getByText(/PIN alterado/)).toBeVisible();
  await expect(page.getByText(/ainda usam o PIN de fábrica/)).toBeHidden();

  // The cash register gets both without anybody touching it.
  await expect(async () => {
    await scan(cashier, 'BZ006');
    await expect(total(cashier)).toContainText(brl('R$ 12,00'), { timeout: 1000 });
  }).toPass({ timeout: 30_000 });
  await cashier.getByRole('link', { name: 'Configurações' }).click();
  await expect(cashier.getByRole('group', { name: /Digite o PIN/ })).toBeFocused();
  await cashier.keyboard.type('4321');
  await expect(cashier.getByRole('heading', { name: 'Faixas de preço' })).toBeVisible();
  await desk.close();

  // ---- Backup ----
  // ---- Tags for the print shop: a contact changes, the preview follows ----
  await goTo(page, 'Mais');
  await page.getByRole('link', { name: /Tags da gráfica/ }).click();
  const tag = page.getByRole('img', { name: /^Verso da tag/ });
  await expect(tag).toContainText('(11) 90000-0000');
  await check('tags');
  await page.getByLabel('Largura (mm)').fill('35');
  await page.getByRole('button', { name: 'Salvar contatos e medida' }).click();
  await expect(page.getByRole('main').getByRole('alert')).toContainText('estreita demais');
  await page.getByLabel('Largura (mm)').fill('49,8');
  await page.getByLabel('WhatsApp').fill('(11) 91234-5678');
  await page.getByRole('button', { name: 'Salvar contatos e medida' }).click();
  await expect(tag).toContainText('(11) 91234-5678');

  await goTo(page, 'Mais');
  await page.getByRole('link', { name: /Cópia de segurança/ }).click();
  await expect(page.getByRole('button', { name: 'Baixar cópia completa' })).toBeVisible();
  await check('cópia de segurança');
  const [copy] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Baixar cópia completa' }).click(),
  ]);
  expect(copy.suggestedFilename()).toMatch(/^copia-completa-bazar-.*\.json$/);
  const saved = JSON.parse(await readFile(await copy.path(), 'utf8')) as {
    tiers: unknown[];
    terminals: unknown[];
    days: unknown[];
    records: { sales: unknown[] }[];
  };
  expect(saved.tiers).toHaveLength(6);
  expect(saved.terminals).toHaveLength(1);
  expect(saved.days).toHaveLength(1);
  expect(saved.records[0]?.sales).toHaveLength(2);
  expect(JSON.stringify(saved)).not.toMatch(/hash|token|password|senha/i);

  // ---- Leaving ----
  await goTo(page, 'Mais');
  await page.getByRole('button', { name: 'Sair do painel' }).click();
  await expect(page.getByLabel('Senha do painel')).toBeVisible();
  await page.goto('/admin/mes');
  await expect(page.getByLabel('Senha do painel')).toBeVisible();

  expect(problems).toEqual([]);
});

test('the panel is locked after five wrong passwords', async ({ page }) => {
  await page.goto('/admin');
  const alert = page.getByRole('main').getByRole('alert');
  for (let attempt = 1; attempt <= 5; attempt += 1) {
    await page.getByLabel('Senha do painel').fill(`errada-${attempt}-000`);
    await page.getByRole('button', { name: 'Entrar' }).click();
    await expect(alert).toContainText(attempt < 5 ? 'Senha errada.' : 'esperar 1 hora');
    await expect(page.getByRole('button', { name: 'Entrar' })).toBeEnabled();
  }
  await page.getByLabel('Senha do painel').fill(server().adminPassword);
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(alert).toContainText(/Espere (59|60) minutos/);
});

test('the month prints as one landscape A4 page', async ({ page }) => {
  await seedBusyMonth();
  await signIn(page);
  await goTo(page, 'Mês');
  await expect(page.getByTestId('month-total')).toBeVisible();
  const pdf = await page.pdf({ preferCSSPageSize: true });
  const text = pdf.toString('latin1');
  expect(text.match(/\/Type\s*\/Page\b/g)).toHaveLength(1);
  // A4 lying down: 842 x 595 points.
  expect(text).toMatch(/\/MediaBox\s*\[\s*0\s+0\s+84[12](\.\d+)?\s+59[45](\.\d+)?\s*\]/);
});
