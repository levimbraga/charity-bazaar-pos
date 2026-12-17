// "Algo deu errado?": the plan B and the support contact, chosen in the panel and
// shown on the "?" screen of every register and on the printed guide. The contact
// here is fictitious; the real one is only ever typed in the panel.
import { expect, server, test, type Page } from './fixtures';
import { pair, waitForSync } from './helpers';

const MESSAGE = 'Bazar – problema no Caixa 2: ';

async function signIn(page: Page): Promise<void> {
  await page.goto('/admin');
  await page.getByLabel('Senha do painel').fill(server().adminPassword);
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByRole('heading', { name: 'Hoje', level: 1 })).toBeVisible();
}

const help = async (page: Page) => {
  await page.getByRole('button', { name: 'Ajuda e atalhos' }).click();
  const dialog = page.getByRole('dialog', { name: 'Ajuda e atalhos' });
  await expect(dialog.getByRole('heading', { name: 'Algo deu errado?' })).toBeVisible();
  return dialog;
};

test('without a contact the "?" screen sends to the coordination', async ({ page }) => {
  await pair(page, 'Caixa 2');
  const dialog = await help(page);
  const steps = dialog.getByTestId('trouble-block').getByRole('listitem');
  await expect(steps).toHaveText([
    /^O leitor não lê\? Use os botões de valor/,
    /^Sem internet\? Continue vendendo/,
    /^Um computador travou\? Use os outros caixas/,
    /^Nada funciona\? Volte ao caderno/,
    'Não resolveu? Fale com a coordenação do bazar.',
  ]);
  await expect(dialog.getByRole('link', { name: 'Chamar no WhatsApp' })).toHaveCount(0);
  await expect(dialog.getByRole('link', { name: 'Ligar' })).toHaveCount(0);
});

test('the panel saves the contact, the register and the printed guide show it', async ({
  page,
  browser,
}) => {
  const cashier = await (await browser.newContext()).newPage();
  await pair(cashier, 'Caixa 2');
  await waitForSync(cashier);

  await signIn(page);
  await page.goto('/admin/computadores');
  await expect(page.getByTestId('support-hint')).toContainText('Configurações → Suporte técnico');
  await page.getByRole('link', { name: 'Configurações → Suporte técnico' }).click();
  const card = page
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: 'Suporte técnico' }) });
  await card.getByLabel('Nome de quem atende').fill('Suporte');
  await card.getByLabel('WhatsApp (com DDD)').fill('11 9000');
  await card.getByRole('button', { name: 'Salvar contato' }).click();
  await expect(card.getByRole('alert')).toContainText('com DDD');
  await card.getByLabel('WhatsApp (com DDD)').fill('(11) 90000-0000');
  await card.getByLabel('Horário (opcional)').fill('sábados, das 9h às 17h');
  await card.getByRole('button', { name: 'Salvar contato' }).click();
  await expect(page.getByText(/Contato salvo/)).toBeVisible();

  // It reaches the register by itself, on the next sync.
  const dialog = await help(cashier);
  await expect(dialog.getByTestId('support-contact')).toHaveText(
    'Não resolveu? Chame Suporte no WhatsApp (11) 90000-0000. Horário: sábados, das 9h às 17h.',
    { timeout: 30_000 },
  );
  const whatsapp = dialog.getByRole('link', { name: 'Chamar no WhatsApp' });
  const href = await whatsapp.getAttribute('href');
  expect(href).toBe(`https://wa.me/5511900000000?text=${encodeURIComponent(MESSAGE)}`);
  expect(decodeURIComponent(href!.split('?text=')[1]!)).toBe(MESSAGE);
  await expect(whatsapp).toHaveAttribute('target', '_blank');
  // A call only when the panel asks for it.
  await expect(dialog.getByRole('link', { name: 'Ligar' })).toHaveCount(0);

  await card.getByLabel('Mostrar também o botão “Ligar”').check();
  await card.getByRole('button', { name: 'Salvar contato' }).click();
  await expect(page.getByText(/Contato salvo/).last()).toBeVisible();
  await expect(dialog.getByRole('link', { name: 'Ligar' })).toHaveAttribute(
    'href',
    'tel:+5511900000000',
    { timeout: 30_000 },
  );
  await cashier.keyboard.press('Escape');

  // The printed guide reads the same contact.
  await cashier.goto('/guia');
  await expect(cashier.getByTestId('support-contact')).toContainText(
    'Chame Suporte no WhatsApp (11) 90000-0000. Horário: sábados, das 9h às 17h.',
  );
  const pdf = (await cashier.pdf({ preferCSSPageSize: true })).toString('latin1');
  // Still one A4 page with the contact in it.
  expect((pdf.match(/\/Type\s*\/Page[^s]/g) ?? []).length).toBe(1);
});
