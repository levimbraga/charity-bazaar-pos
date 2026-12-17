// Generates the screenshots of every main screen and modal (pnpm screenshots).
// Written to docs/screenshots/todas/ (ignored by git); scripts/readme-screenshots.mjs copies
// the ones the README shows to docs/screenshots/. Every one uses fictitious data.
import { expect, server, test, type Page } from './fixtures';
import {
  ageOutbox,
  goToSale,
  joinRegister,
  openRegister,
  pair,
  quickSale,
  scan,
  waitForSync,
} from './helpers';
import { dayIdOf, dayKey, seedBusyMonth } from './seed';

/** The support contact of every screenshot: fictitious, never a real number. */
const SUPPORT = {
  name: 'Suporte',
  whatsapp: '(11) 90000-0000',
  hours: 'sábados, das 9h às 17h',
  showCall: false,
};
const setSupport = () => server().admin('PUT', '/settings', { support: SUPPORT });

const SIZES = [
  { name: '1366x768', width: 1366, height: 768 },
  { name: '1024x768', width: 1024, height: 768 },
];

for (const size of SIZES) {
  test.describe(`screenshots ${size.name}`, () => {
    const viewport = { width: size.width, height: size.height };
    test.use({ viewport });

    const shot = (page: Page, name: string) =>
      page.screenshot({ path: `../../docs/screenshots/todas/${size.name}/${name}.png` });

    test('ligar o computador e vender', async ({ page }) => {
      await setSupport();
      await page.goto('/');
      await page.getByLabel('Código de 6 números').fill('482913');
      await page.getByLabel('Nome deste computador').fill('Caixa 1');
      await shot(page, '01-ligar-o-computador');
      await page.getByRole('button', { name: 'Ligar este computador' }).click();
      await expect(page.getByText(/Código errado ou vencido/)).toBeVisible();
      await shot(page, '02-ligar-codigo-errado');

      await pair(page);
      await expect(page.getByRole('heading', { name: 'O caixa está fechado' })).toBeVisible();
      await shot(page, '03-caixa-fechado');
      // The "Pronto: este computador é o Caixa 1" message stays for a while; let it go.
      await expect(page.getByText(/Pronto: este computador/)).toBeHidden({ timeout: 12_000 });

      await page.getByRole('link', { name: 'Abrir caixa' }).click();
      await page.getByLabel('Seu nome').fill('Maria');
      await page.getByLabel(/fundo de troco/).fill('100');
      await shot(page, '04-abrir-caixa');
      await page.getByRole('button', { name: 'Abrir caixa' }).click();
      await expect(page.getByText('Leia a primeira etiqueta para começar')).toBeVisible();
      await waitForSync(page);
      await shot(page, '05-venda-vazia');

      await scan(page, 'BZ002');
      await scan(page, 'BZ002');
      await scan(page, 'BZ001');
      await page.keyboard.press('F2');
      await page.getByLabel('Valor da peça').fill('12');
      await page.getByLabel('Descrição (opcional)').fill('Casaco');
      await shot(page, '07-valor-avulso');
      await page.keyboard.press('Enter');
      await expect(page.getByText('4 peças')).toBeVisible();
      await shot(page, '06-venda-em-andamento');

      await scan(page, 'XYZ999');
      await expect(page.getByText('Etiqueta não reconhecida: XYZ999')).toBeVisible();
      await shot(page, '08-etiqueta-nao-reconhecida');

      await page.keyboard.press('F4');
      await expect(page.getByRole('dialog', { name: 'Pagamento' })).toBeVisible();
      await shot(page, '09-pagamento');
      await page.getByRole('button', { name: 'Dividir pagamento' }).click();
      await page.getByRole('button', { name: /^Pix/ }).click();
      await page.getByLabel('Pix — valor desta parte').fill('10');
      await page.keyboard.press('Enter');
      await page.getByRole('button', { name: /^Dinheiro/ }).click();
      await page.getByLabel('Dinheiro — valor recebido').fill('50');
      await expect(page.getByText('TROCO')).toBeVisible();
      await shot(page, '10-pagamento-dividido-troco');
      await page.keyboard.press('Enter');
      await expect(page.getByText('Venda A-1 registrada')).toBeVisible();
      await shot(page, '11-venda-registrada');

      await scan(page, 'BZ004');
      await expect(page.getByText('1 peça')).toBeVisible();
      await page.keyboard.press('F4');
      await expect(page.getByRole('dialog', { name: 'Pagamento' })).toBeVisible();
      await page.keyboard.press('2');
      await expect(page.getByText(/na maquininha/)).toBeVisible();
      await shot(page, '12-pagamento-debito');
      // A label read while the window is open: nothing changes, a message explains.
      await page.waitForTimeout(300);
      await scan(page, 'BZ002');
      await expect(page.getByText('Feche esta janela antes de ler etiquetas.')).toBeVisible();
      await shot(page, '13-leitura-com-janela-aberta');
      await page.keyboard.press('Escape');
      await page.keyboard.press('F8');
      await shot(page, '14-limpar-venda');
      await page.keyboard.press('Escape');

      await expect(page.getByText('Feche esta janela antes de ler etiquetas.')).toBeHidden({
        timeout: 12_000,
      });
      await page.keyboard.press('F9');
      const movement = page.getByRole('dialog', { name: 'Movimentar gaveta' });
      await movement.getByRole('button', { name: 'Retirar dinheiro' }).click();
      await movement.getByLabel('Valor').fill('100');
      await movement.getByRole('button', { name: 'Guardar no cofre' }).click();
      await shot(page, '15-movimentar-gaveta');
      await movement.getByRole('button', { name: 'Anotar' }).click();
      await expect(page.getByTestId('movement-confirm')).toBeVisible();
      await shot(page, '15b-movimentar-gaveta-confirmacao');
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
      await expect(movement).toBeHidden();

      await page.getByRole('button', { name: 'Trocar', exact: true }).click();
      await page.getByRole('dialog', { name: 'Trocar operador' }).getByRole('textbox').fill('Ana');
      await shot(page, '16-trocar-operador');
      await page.keyboard.press('Escape');
      await page.getByRole('button', { name: 'Ajuda e atalhos' }).click();
      await expect(page.getByRole('link', { name: 'Chamar no WhatsApp' })).toBeVisible();
      await shot(page, '17-ajuda');
      await page.getByTestId('trouble-block').scrollIntoViewIfNeeded();
      await shot(page, '17b-ajuda-algo-deu-errado');
      await page.keyboard.press('Escape');

      // The database of the bazaar resting until tomorrow (daily limit of the free plan).
      await page.route('**/api/sync/**', (route) =>
        route.fulfill({
          status: 503,
          contentType: 'application/json',
          body: JSON.stringify({ error: 'daily_limit' }),
        }),
      );
      await page.getByRole('link', { name: 'Vender' }).click();
      await expect(page.getByTestId('sync-indicator')).toContainText('mais tarde', {
        timeout: 40_000,
      });
      await shot(page, '17c-envio-mais-tarde');
      await page.unroute('**/api/sync/**');
    });

    test('vários computadores, vendas e fechar o dia', async ({ page, browser }) => {
      test.setTimeout(180_000);
      await openRegister(page, 'Maria', '100');
      await waitForSync(page);

      // A second computer of the bazaar, linked after the day was opened.
      const otherContext = await browser.newContext({ viewport });
      const other = await otherContext.newPage();
      await pair(other, 'Caixa 2');
      await expect(
        other.getByRole('heading', { name: 'O caixa de hoje já está aberto' }),
      ).toBeVisible();
      await expect(other.getByText(/Pronto: este computador/)).toBeHidden({ timeout: 12_000 });
      await shot(other, '18-caixa-ja-aberto-em-outro-computador');
      await other.getByRole('link', { name: 'Entrar no caixa' }).click();
      await other.getByLabel('Seu nome').fill('João');
      await shot(other, '19-entrar-no-caixa');
      await joinRegister(other, 'João');

      await quickSale(page, ['BZ002', 'BZ001', 'BZ001'], 'Dinheiro', '50');
      await quickSale(page, ['BZ004'], 'Débito');
      await quickSale(other, ['BZ005', 'BZ001'], 'Pix');
      await quickSale(other, ['BZ003'], 'Crédito');
      await quickSale(other, ['BZ005', 'BZ002'], 'Dinheiro');
      await other.keyboard.press('F9');
      const movement = other.getByRole('dialog', { name: 'Movimentar gaveta' });
      await movement.getByRole('button', { name: 'Retirar dinheiro' }).click();
      await movement.getByLabel('Valor').fill('60');
      await movement.getByRole('button', { name: 'Guardar no cofre' }).click();
      await movement.getByRole('button', { name: 'Anotar' }).click();
      await movement.getByRole('button', { name: 'Confirmar' }).click();
      await expect(movement).toBeHidden();
      await expect(page.getByTestId('sync-indicator')).toContainText('a enviar');
      await shot(page, '20-vendas-a-enviar');
      await Promise.all([waitForSync(page), waitForSync(other)]);

      await page.getByRole('link', { name: 'Vendas', exact: true }).click();
      await expect(page.getByRole('button', { name: 'Ver venda B-3' })).toBeVisible({
        timeout: 30_000,
      });
      await expect(page.getByRole('tab', { name: 'Movimentos da gaveta (1)' })).toBeVisible({
        timeout: 30_000,
      });
      await shot(page, '21-vendas-de-todos-os-computadores');
      await page.getByLabel('Computador:').selectOption({ label: 'Caixa 2 (B)' });
      await shot(page, '22-vendas-de-um-computador');
      await page.getByLabel('Computador:').selectOption({ label: 'Todos' });
      await page.getByRole('tab', { name: /^Movimentos da gaveta/ }).click();
      await shot(page, '23-movimentos-da-gaveta');
      await page.getByRole('tab', { name: /^Vendas/ }).click();

      await page.getByRole('button', { name: 'Ver venda B-2' }).click();
      await shot(page, '24-venda-detalhe');
      await page.getByRole('button', { name: 'Cancelar venda' }).click();
      await page.getByRole('button', { name: 'Forma de pagamento errada' }).click();
      await shot(page, '25-cancelar-venda-de-outro-computador');
      await page.getByRole('button', { name: 'Cancelar venda' }).click();
      await expect(page.getByText('Venda B-2 cancelada.')).toBeVisible();
      await expect(page.getByText('Venda B-2 cancelada.')).toBeHidden({ timeout: 15_000 });

      await page.getByTestId('sync-indicator').click();
      await expect(page.getByRole('heading', { name: 'Sincronização', level: 1 })).toBeVisible();
      await waitForSync(page);
      await shot(page, '26-sincronizacao');

      // Closing: cash = float 100 + 20 (A-1) + 40 (B-3) - 60 taken out.
      await page.getByRole('link', { name: 'Fechar o dia' }).click();
      const status = page.getByTestId('terminal-status');
      await expect(status).toContainText('Caixa 1 (A): em dia', { timeout: 30_000 });
      await expect(status).toContainText('Caixa 2 (B): em dia', { timeout: 30_000 });
      await shot(page, '27-fechar-1-computadores');
      await page.getByRole('button', { name: 'Continuar' }).click();
      await page.getByLabel(/Quanto dinheiro tem na gaveta agora/).fill('95');
      await shot(page, '28-fechar-2-dinheiro');
      await page.getByRole('button', { name: 'Continuar' }).click();
      await page.getByLabel('Total de cartão na maquininha', { exact: true }).fill('20');
      await page.getByLabel(/Total de Pix conferido/).fill('35');
      await shot(page, '29-fechar-3-maquininha-e-pix');
      await page.getByRole('button', { name: 'Conferir' }).click();
      await expect(page.getByTestId('cash-difference')).toContainText('faltou');
      await shot(page, '30-fechar-4-conferencia-diferenca');
      await page.getByRole('button', { name: 'Contar o dinheiro de novo' }).click();
      await page.getByLabel(/Quanto dinheiro tem na gaveta agora/).fill('100');
      await shot(page, '31-fechar-recontagem');
      await page.getByRole('button', { name: 'Continuar' }).click();
      await page.getByRole('button', { name: 'Conferir' }).click();
      await expect(page.getByTestId('cash-difference')).toContainText('confere!');
      await page.getByLabel('Observações (opcional)').fill('Contagem conferida por duas pessoas.');
      await shot(page, '32-fechar-4-conferencia');
      await page.screenshot({
        path: `../../docs/screenshots/todas/${size.name}/33-fechar-4-conferencia-inteira.png`,
        fullPage: true,
      });
      await page.getByRole('button', { name: 'Fechar o dia' }).click();
      await expect(page.getByRole('dialog', { name: 'Fechar o dia?' })).toBeVisible();
      await shot(page, '34-fechar-confirmacao');
      await page
        .getByRole('dialog', { name: 'Fechar o dia?' })
        .getByRole('button', { name: 'Fechar o dia' })
        .click();
      await expect(page.getByRole('heading', { name: /^Resumo do dia/, level: 1 })).toBeVisible();
      await shot(page, '35-resumo-do-dia');
      await page.emulateMedia({ media: 'print' });
      await page.screenshot({
        path: `../../docs/screenshots/todas/${size.name}/36-resumo-do-dia-impressao.png`,
        fullPage: true,
      });
      await page.emulateMedia({ media: 'screen' });

      // The other computer finds out by itself and may go on selling, marked as late.
      await other.getByRole('link', { name: 'Vender' }).click();
      await expect(
        other.getByRole('heading', { name: 'O caixa de hoje já foi fechado' }),
      ).toBeVisible({ timeout: 30_000 });
      await shot(other, '37-dia-ja-fechado');
      await other.getByRole('link', { name: 'Continuar vendendo hoje' }).click();
      await other.getByLabel('Seu nome').fill('João');
      await shot(other, '38-continuar-vendendo');
      await other.getByRole('button', { name: 'Continuar vendendo' }).click();
      await expect(other.getByPlaceholder('Leia a etiqueta ou digite o código')).toBeFocused();
      await quickSale(other, ['BZ001'], 'Pix');
      await shot(other, '39-venda-apos-o-fechamento');
      await other.getByRole('link', { name: 'Vendas', exact: true }).click();
      await expect(other.getByRole('row').filter({ hasText: 'B-4' })).toContainText(
        'Após o fechamento',
      );
      await shot(other, '40-vendas-apos-o-fechamento');

      // No internet: the header says so and the computer keeps working.
      await otherContext.setOffline(true);
      await expect(other.getByTestId('sync-indicator')).toContainText('Funcionando sem internet');
      await shot(other, '41-sem-internet');

      // Five minutes later the counter stands out.
      await goToSale(other);
      await quickSale(other, ['BZ002', 'BZ003'], 'Pix');
      await quickSale(other, ['BZ001'], 'Débito');
      await ageOutbox(other, 12);
      await other.reload();
      await expect(other.getByTestId('late-notice')).toBeVisible();
      await scan(other, 'BZ004');
      await shot(other, '41b-vendas-sem-enviar');
      await other.getByTestId('sync-indicator').click();
      await expect(other.getByTestId('storage-protection')).toBeVisible();
      await shot(other, '41c-sincronizacao-atrasada');
      await otherContext.setOffline(false);
      await otherContext.close();
    });

    test('computador sem contato, abertura sem internet e venda na tela', async ({
      page,
      browser,
      context,
    }) => {
      await pair(page);
      const unused = await browser.newContext({ viewport });
      await pair(await unused.newPage(), 'Caixa 2');
      await unused.close();
      await expect(page.getByText(/Pronto: este computador/)).toBeHidden({ timeout: 12_000 });

      await page.getByRole('link', { name: 'Abrir caixa' }).click();
      await context.setOffline(true);
      await page.getByRole('button', { name: 'Abrir caixa' }).click();
      await expect(page.getByText(/Confira a data e marque a caixinha/)).toBeVisible();
      await shot(page, '04b-abrir-caixa-sem-internet');
      await context.setOffline(false);
      await openRegister(page, 'Maria', '100');
      await waitForSync(page);

      await page.getByRole('link', { name: 'Fechar o dia' }).click();
      await expect(page.getByTestId('absent-terminals')).toBeVisible({ timeout: 30_000 });
      await shot(page, '27b-fechar-1-computador-sem-contato');
      await page.getByLabel(/^Ninguém vendeu em/).check();
      await page.getByRole('button', { name: 'Continuar' }).click();
      await page.getByLabel(/Quanto dinheiro tem na gaveta agora/).fill('100');
      await page.getByRole('link', { name: 'Vender' }).click();
      await expect(page.getByRole('dialog', { name: 'Sair do fechamento?' })).toBeVisible();
      await shot(page, '28b-fechar-sair');
      await page.getByRole('button', { name: 'Sair', exact: true }).click();

      // Somebody else closes the day while this sale is on the screen.
      await expect(page.getByPlaceholder('Leia a etiqueta ou digite o código')).toBeFocused();
      await scan(page, 'BZ005');
      await expect(page.getByText('1 peça', { exact: true })).toBeVisible();
      const { today } = await server().admin<{ today: { day: { id: string } } }>('GET', '/today');
      await server().call('POST', `/api/days/${today.day.id}/close`, {
        data: {
          countedCashCents: 10_000,
          cardMachineTotals: [],
          pixCheckedCents: null,
          closingNotes: '',
          closedBy: 'João',
          recounts: 0,
          force: true,
        },
      });
      await expect(page.getByTestId('sale-kept')).toBeVisible({ timeout: 30_000 });
      await shot(page, '37b-dia-fechado-com-venda-na-tela');
    });

    test('etiquetas', async ({ page }) => {
      await pair(page);
      await page.goto('/etiquetas');
      await expect(page.getByRole('heading', { name: 'Etiquetas', level: 1 })).toBeVisible();
      await shot(page, '42-etiquetas-vazio');
      const values = page.getByRole('group', { name: 'Valor da etiqueta' });
      await values.getByRole('button', { name: 'R$ 10' }).click();
      await page.getByRole('button', { name: 'Etiquetas avulsas' }).click();
      await page.getByRole('button', { name: 'Adicionar à fila' }).click();
      await values.getByRole('button', { name: 'R$ 5', exact: true }).click();
      await page.getByRole('textbox', { name: /^Etiquetas \(1 a 500\)/ }).fill('6');
      await page.getByRole('button', { name: 'Adicionar à fila' }).click();
      await values.getByRole('button', { name: 'R$ 30' }).click();
      await page.getByRole('button', { name: 'Folhas inteiras' }).click();
      await page.getByRole('button', { name: 'Adicionar à fila' }).click();
      await expect(page.getByText('21 etiquetas', { exact: true })).toBeVisible();
      await shot(page, '43-etiquetas-fila-mista');
      await page.getByRole('button', { name: /^Imprimir 1 folha/ }).click();
      await expect(page).toHaveURL(/\/etiquetas\/imprimir$/);
      await expect(page.getByRole('link', { name: 'Voltar para Etiquetas' })).toBeVisible();
      await shot(page, '44-etiquetas-impressao');
      await page.getByRole('link', { name: 'Voltar para Etiquetas' }).click();
      await page.getByRole('button', { name: 'Imprimir folha de teste de alinhamento' }).click();
      await expect(page.getByRole('img', { name: 'Folha de teste de alinhamento' })).toBeVisible();
      await page.screenshot({
        path: `../../docs/screenshots/todas/${size.name}/45-etiquetas-teste-de-alinhamento.png`,
        fullPage: true,
      });

      await page.goto('/etiquetas/arte');
      await page.getByRole('button', { name: 'Próximo valor' }).click();
      await expect(page.getByRole('img', { name: 'Verso da tag de R$ 10' })).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      await shot(page, '45b-arte-para-a-grafica');
      // The examples for the print shop, made by the app itself.
      for (const [button, file] of [
        [/^Baixar a arte/, 'exemplo-arte-grafica.pdf'],
        ['Baixar prova e instruções', 'exemplo-prova-e-instrucoes.pdf'],
      ] as const) {
        const [download] = await Promise.all([
          page.waitForEvent('download'),
          page.getByRole('button', { name: button }).click(),
        ]);
        if (size.width === 1366) await download.saveAs(`../../docs/pt-BR/${file}`);
      }
    });

    test('configurações e sobre', async ({ page }) => {
      await setSupport();
      await openRegister(page);
      await quickSale(page, ['BZ002', 'BZ001'], 'Pix');
      await page.getByRole('link', { name: 'Configurações' }).click();
      await expect(page.getByRole('group', { name: /Digite o PIN/ })).toBeFocused();
      await page.keyboard.type('12');
      await shot(page, '46-config-pin');
      await page.keyboard.type('34');
      await expect(page.getByRole('heading', { name: 'Faixas de preço' })).toBeVisible();
      await shot(page, '47-config-faixas');

      const sections = page.getByRole('navigation', { name: 'Seções das configurações' });
      await sections.getByRole('button', { name: 'Este computador' }).click();
      await expect(page.getByTestId('storage-protection')).toBeVisible();
      await shot(page, '48-config-este-computador');
      await sections.getByRole('button', { name: 'Modelos de etiqueta' }).click();
      await shot(page, '49-config-modelos');
      await page
        .getByRole('button', { name: /^Editar modelo/ })
        .first()
        .click();
      await shot(page, '50-config-modelo-edicao');
      await sections.getByRole('button', { name: 'Cópia e planilhas' }).click();
      await expect(page.getByTestId('last-backup')).toHaveText('Nunca');
      await expect(page.getByTestId('cloud-state')).toContainText('guardados na nuvem', {
        timeout: 30_000,
      });
      await shot(page, '51-config-copia-e-planilhas');

      await page.goto('/sobre');
      await expect(page.getByTestId('integrity-ok')).toBeVisible();
      await shot(page, '52-sobre');

      await page.goto('/guia');
      await expect(page.getByRole('heading', { name: 'Guia do operador', level: 1 })).toBeVisible();
      await expect(page.getByTestId('support-contact')).toContainText('(11) 90000-0000');
      await shot(page, '53-guia');
      await page.emulateMedia({ media: 'print' });
      await page.screenshot({
        path: `../../docs/screenshots/todas/${size.name}/54-guia-impressao.png`,
        fullPage: true,
      });
      await page.emulateMedia({ media: 'screen' });
      await page.goto('/pagina-que-nao-existe');
      await expect(page.getByRole('heading', { name: 'Esta página não existe' })).toBeVisible();
      await shot(page, '55-pagina-nao-encontrada');
    });
  });
}

// The panel of the person in charge: on her phone first, and on a computer.
const PANEL_SIZES = [
  { name: 'painel-390x844', width: 390, height: 844, phone: true },
  { name: 'painel-1366x768', width: 1366, height: 768, phone: false },
];

for (const size of PANEL_SIZES) {
  test.describe(`screenshots ${size.name}`, () => {
    test.use({ viewport: { width: size.width, height: size.height } });

    test('painel', async ({ page }) => {
      const shot = (name: string, fullPage = false) =>
        page.screenshot({
          path: `../../docs/screenshots/todas/${size.name}/${name}.png`,
          fullPage,
        });
      const sections = page.getByRole('navigation', { name: 'Seções do painel' });
      const goTo = (name: string) => sections.getByRole('link', { name }).click();
      /** On a phone these are behind "Mais". */
      const goToMore = async (name: string, link: RegExp) => {
        if (size.phone) {
          await goTo('Mais');
          await page.getByRole('link', { name: link }).click();
        } else {
          await goTo(name);
        }
      };

      await seedBusyMonth();
      await setSupport();
      await page.goto('/admin');
      await expect(page.getByLabel('Senha do painel')).toBeVisible();
      await shot('01-entrar');
      await page.getByLabel('Senha do painel').fill('senha-errada-000');
      await page.getByRole('button', { name: 'Entrar' }).click();
      await expect(page.getByRole('main').getByRole('alert')).toBeVisible();
      await shot('02-entrar-senha-errada');
      await page.getByLabel('Senha do painel').fill(server().adminPassword);
      await page.getByRole('button', { name: 'Entrar' }).click();

      await expect(page.getByTestId('today-total')).toBeVisible();
      await shot('03-hoje');
      await shot('04-hoje-inteira', true);

      await goTo('Mês');
      await expect(page.getByTestId('month-total')).toBeVisible();
      await shot('05-mes');
      await shot('06-mes-inteira', true);
      await page.emulateMedia({ media: 'print' });
      await shot('07-mes-impressao', true);
      // Back to what the browser decides by itself: paper styles when making the PDF.
      await page.emulateMedia({ media: null });
      await page.pdf({
        path: `../../docs/screenshots/todas/${size.name}/07-mes-impressao.pdf`,
        preferCSSPageSize: true,
      });

      await goTo('Dias');
      await expect(page.getByTestId('days-list')).toBeVisible();
      await shot('08-dias');

      // A closed day, with the check of the closing.
      await page.goto(`/admin/dias/${dayIdOf(dayKey(4))}`);
      await expect(page.getByRole('heading', { name: 'Conferência do fechamento' })).toBeVisible();
      await shot('09-dia-fechado', true);

      // Yesterday was forgotten open: it can be closed from here.
      await page.goto(`/admin/dias/${dayIdOf(dayKey(1))}`);
      await expect(page.getByLabel('Quem está fechando')).toBeVisible();
      await page.getByLabel('Quem está fechando').fill('Coordenação');
      await page.getByLabel(/Dinheiro contado na gaveta/).fill('70');
      await page.getByRole('button', { name: 'Conferir' }).click();
      await expect(page.getByTestId('close-preview')).toBeVisible();
      await shot('10-dia-esquecido-fechar', true);
      await page.getByRole('button', { name: 'Fechar o dia' }).click();
      await expect(page.getByRole('dialog', { name: 'Fechar este dia?' })).toBeVisible();
      await shot('11-dia-esquecido-confirmar');
      await page.keyboard.press('Escape');

      await goTo('Faixas');
      await expect(page.getByTestId('tiers-list')).toBeVisible();
      await shot('12-faixas');
      await page.getByRole('button', { name: 'Editar faixa R$ 10 (BZ002)' }).click();
      await page.getByLabel('Valor').fill('12');
      await shot('13-faixa-edicao');
      await page.getByRole('button', { name: 'Salvar' }).click();
      await expect(page.getByRole('dialog', { name: 'Mudar o valor desta faixa?' })).toBeVisible();
      await shot('14-faixa-aviso-mudar-valor');
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');

      if (size.phone) {
        await goTo('Mais');
        await expect(page.getByRole('heading', { name: 'Mais', level: 1 })).toBeVisible();
        await shot('15-mais');
      }
      await goToMore('Tags', /Tags da gráfica/);
      await expect(page.getByRole('img', { name: /^Verso da tag/ })).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      await shot('15b-tags');
      await shot('15c-tags-inteira', true);
      await goToMore('Computadores', /Computadores do caixa/);
      await expect(page.getByTestId('terminals-list')).toBeVisible();
      await page.getByRole('button', { name: 'Adicionar computador do caixa' }).click();
      await expect(page.getByTestId('pairing-code')).toBeVisible();
      await shot('16-computadores-codigo');
      await page.getByRole('button', { name: 'Mudar o nome do Caixa 1' }).click();
      await shot('17-computador-mudar-nome');
      await page.keyboard.press('Escape');

      await goToMore('Configurações', /Configurações/);
      await expect(page.getByRole('button', { name: 'Salvar o PIN' })).toBeVisible();
      await shot('18-configuracoes', true);

      await goToMore('Cópia', /Cópia de segurança/);
      await expect(page.getByRole('button', { name: 'Baixar cópia completa' })).toBeVisible();
      await shot('19-copia-de-seguranca', true);
    });
  });
}
