// Generates the screenshots of every main screen and modal (pnpm screenshots).
// They are versioned in docs/screenshots/ to be shown to the bazaar's coordinator.
import { expect, test, type Page } from '@playwright/test';
import { openRegister, quickSale, scan } from './helpers';

const SIZES = [
  { name: '1366x768', width: 1366, height: 768 },
  { name: '1024x768', width: 1024, height: 768 },
];

for (const size of SIZES) {
  test.describe(`screenshots ${size.name}`, () => {
    test.use({ viewport: { width: size.width, height: size.height } });

    const shot = (page: Page, name: string) =>
      page.screenshot({ path: `../../docs/screenshots/${size.name}/${name}.png` });

    test('caixa', async ({ page }) => {
      await page.goto('/');
      await expect(page.getByRole('heading', { name: 'O caixa está fechado' })).toBeVisible();
      await shot(page, '01-caixa-fechado');

      await page.getByRole('link', { name: 'Abrir caixa' }).click();
      await page.getByLabel('Seu nome').fill('Maria');
      await page.getByLabel(/fundo de troco/).fill('50');
      await shot(page, '02-abrir-caixa');
      await page.getByRole('button', { name: 'Abrir caixa' }).click();
      await expect(page.getByText('Leia a primeira etiqueta para começar')).toBeVisible();
      await shot(page, '03-venda-vazia');

      await scan(page, 'BZ003');
      await scan(page, 'BZ003');
      await scan(page, 'BZ002');
      await page.keyboard.press('F2');
      await page.getByLabel('Valor da peça').fill('12');
      await page.getByLabel('Descrição (opcional)').fill('Casaco');
      await shot(page, '05-valor-avulso');
      await page.keyboard.press('Enter');
      await expect(page.getByText('4 peças')).toBeVisible();
      await shot(page, '04-venda-em-andamento');

      await scan(page, 'XYZ999');
      await expect(page.getByText('Etiqueta não reconhecida: XYZ999')).toBeVisible();
      await shot(page, '06-etiqueta-nao-reconhecida');

      await page.keyboard.press('F4');
      await expect(page.getByRole('dialog', { name: 'Pagamento' })).toBeVisible();
      await shot(page, '07-pagamento');
      await page.getByRole('button', { name: 'Dividir pagamento' }).click();
      await page.getByRole('button', { name: /^Pix/ }).click();
      await page.getByLabel('Pix — valor desta parte').fill('10');
      await page.keyboard.press('Enter');
      await page.getByRole('button', { name: /^Dinheiro/ }).click();
      await page.getByLabel('Dinheiro — valor recebido').fill('50');
      await expect(page.getByText('TROCO')).toBeVisible();
      await shot(page, '08-pagamento-dividido-troco');
      await page.keyboard.press('Enter');
      await expect(page.getByText('Venda 1 registrada')).toBeVisible();
      await shot(page, '09-venda-registrada');

      await scan(page, 'BZ005');
      await expect(page.getByText('1 peça')).toBeVisible();
      await page.keyboard.press('F4');
      await expect(page.getByRole('dialog', { name: 'Pagamento' })).toBeVisible();
      await page.keyboard.press('2');
      await expect(page.getByText(/na maquininha/)).toBeVisible();
      await shot(page, '10-pagamento-debito');
      // A label read while the window is open: nothing changes, a message explains.
      await page.waitForTimeout(300);
      await scan(page, 'BZ003');
      await expect(page.getByText('Feche esta janela antes de ler etiquetas.')).toBeVisible();
      await shot(page, '40-leitura-com-janela-aberta');
      await page.keyboard.press('Escape');
      await page.keyboard.press('F8');
      await shot(page, '11-limpar-venda');
      await page.keyboard.press('Escape');
      await page.getByRole('button', { name: 'Ajuda e atalhos' }).click();
      await shot(page, '12-ajuda');
    });

    test('vendas e fechamento', async ({ page }) => {
      await openRegister(page, 'Maria', '50');
      await quickSale(page, ['BZ003', 'BZ002', 'BZ002'], 'Dinheiro', '50');
      await quickSale(page, ['BZ005'], 'Débito');
      await quickSale(page, ['BZ006', 'BZ001'], 'Pix');
      await quickSale(page, ['BZ004'], 'Crédito');
      await quickSale(page, ['BZ007', 'BZ003'], 'Dinheiro');

      await page.getByRole('link', { name: 'Vendas', exact: true }).click();
      await page.getByRole('button', { name: 'Ver venda 2' }).click();
      await page.getByRole('button', { name: 'Cancelar venda' }).click();
      await page.getByRole('button', { name: 'Forma de pagamento errada' }).click();
      await shot(page, '15-cancelar-venda');
      await page.getByRole('button', { name: 'Cancelar venda' }).click();
      await expect(page.getByText('Venda 2 cancelada.')).toBeVisible();
      await expect(page.getByText('Venda 2 cancelada.')).toBeHidden({ timeout: 10_000 });
      await shot(page, '13-vendas');
      await page.getByRole('button', { name: 'Ver venda 1' }).click();
      await shot(page, '14-venda-detalhe');
      await page.keyboard.press('Escape');

      await page.getByRole('link', { name: 'Fechar caixa' }).click();
      await page.getByLabel(/Quanto dinheiro tem na gaveta agora/).fill('133');
      await page.getByLabel('Observações (opcional)').fill('Contagem conferida por duas pessoas.');
      await shot(page, '16-fechar-caixa');
      await page.getByLabel(/Quanto dinheiro tem na gaveta agora/).fill('100');
      await shot(page, '17-fechar-caixa-diferenca-grande');
      await page.getByLabel(/Quanto dinheiro tem na gaveta agora/).fill('135');
      await page.getByRole('button', { name: 'Fechar caixa' }).click();
      await shot(page, '18-fechar-caixa-confirmacao');
      await page
        .getByRole('dialog', { name: 'Fechar o caixa?' })
        .getByRole('button', { name: 'Fechar caixa' })
        .click();
      await expect(page.getByRole('heading', { name: 'Resumo do caixa', level: 1 })).toBeVisible();
      await shot(page, '19-resumo-do-caixa');
      await page.emulateMedia({ media: 'print' });
      await page.screenshot({
        path: `../../docs/screenshots/${size.name}/20-resumo-do-caixa-impressao.png`,
        fullPage: true,
      });
      await page.emulateMedia({ media: 'screen' });
    });

    test('etiquetas', async ({ page }) => {
      await page.goto('/etiquetas');
      await expect(page.getByRole('heading', { name: 'Etiquetas', level: 1 })).toBeVisible();
      await shot(page, '21-etiquetas-vazio');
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
      await shot(page, '22-etiquetas-fila-mista');
      await page.getByRole('button', { name: /^Imprimir 1 folha/ }).click();
      await expect(page).toHaveURL(/\/etiquetas\/imprimir$/);
      await expect(page.getByRole('link', { name: 'Voltar para Etiquetas' })).toBeVisible();
      await shot(page, '23-etiquetas-impressao');
      await page.getByRole('link', { name: 'Voltar para Etiquetas' }).click();
      await page.getByRole('button', { name: 'Imprimir folha de teste de alinhamento' }).click();
      await expect(page.getByRole('img', { name: 'Folha de teste de alinhamento' })).toBeVisible();
      await page.screenshot({
        path: `../../docs/screenshots/${size.name}/24-etiquetas-teste-de-alinhamento.png`,
        fullPage: true,
      });
    });

    test('configurações e sobre', async ({ page }, testInfo) => {
      await openRegister(page);
      await quickSale(page, ['BZ003', 'BZ002'], 'Pix');
      await page.getByRole('link', { name: 'Configurações' }).click();
      await expect(page.getByRole('group', { name: /Digite o PIN/ })).toBeFocused();
      await page.keyboard.type('12');
      await shot(page, '25-config-pin');
      await page.keyboard.type('34');
      await expect(page.getByRole('heading', { name: 'Faixas de preço' })).toBeVisible();
      await shot(page, '26-config-faixas');

      await page.getByRole('button', { name: 'Nova faixa' }).click();
      await page.getByRole('dialog').getByLabel('Valor').fill('35');
      await shot(page, '27-config-nova-faixa');
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await page.getByRole('button', { name: /^Editar faixa R\$\s10 / }).click();
      const form = page.getByRole('dialog', { name: 'Editar faixa BZ003' });
      await form.getByLabel('Valor').fill('12');
      await form.getByRole('button', { name: 'Salvar' }).click();
      await expect(page.getByRole('dialog', { name: 'Mudar o valor desta faixa?' })).toBeVisible();
      await shot(page, '28-config-mudar-valor-aviso');
      await page.getByRole('dialog').getByRole('button', { name: 'Voltar' }).click();
      await expect(form).toBeVisible();
      await form.getByRole('button', { name: 'Voltar' }).click();
      await expect(page.getByRole('dialog')).toHaveCount(0);

      const sections = page.getByRole('navigation', { name: 'Seções das configurações' });
      await sections.getByRole('button', { name: 'Caixa' }).click();
      await shot(page, '29-config-caixa');
      await sections.getByRole('button', { name: 'Modelos de etiqueta' }).click();
      await shot(page, '30-config-modelos');
      await page
        .getByRole('button', { name: /^Editar modelo/ })
        .first()
        .click();
      await shot(page, '31-config-modelo-edicao');
      await sections.getByRole('button', { name: 'Backup' }).click();
      await expect(page.getByTestId('last-backup')).toHaveText('Nunca');
      await shot(page, '32-config-backup');

      const [download] = await Promise.all([
        page.waitForEvent('download'),
        page.getByRole('button', { name: 'Fazer backup agora' }).click(),
      ]);
      const backupPath = testInfo.outputPath(download.suggestedFilename());
      await download.saveAs(backupPath);
      await expect(page.getByText(/Backup salvo na pasta Downloads/)).toBeVisible();
      await expect(page.getByText(/Backup salvo na pasta Downloads/)).toBeHidden({
        timeout: 12_000,
      });
      await page.getByRole('button', { name: 'Restaurar backup' }).click();
      await shot(page, '33-config-restaurar-aviso');
      const [chooser] = await Promise.all([
        page.waitForEvent('filechooser'),
        page.getByRole('dialog').getByRole('button', { name: 'Escolher o arquivo' }).click(),
      ]);
      await chooser.setFiles(backupPath);
      await page.getByLabel(/Para confirmar, digite RESTAURAR/).fill('RESTAURAR');
      await shot(page, '34-config-restaurar-confirmacao');
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toHaveCount(0);

      await sections.getByRole('button', { name: 'PIN' }).click();
      await shot(page, '35-config-pin-trocar');

      await page.goto('/sobre');
      await expect(page.getByTestId('integrity-ok')).toBeVisible();
      await shot(page, '36-sobre');

      await page.goto('/guia');
      await expect(page.getByRole('heading', { name: 'Guia do operador', level: 1 })).toBeVisible();
      await shot(page, '37-guia');
      await page.emulateMedia({ media: 'print' });
      await page.screenshot({
        path: `../../docs/screenshots/${size.name}/38-guia-impressao.png`,
        fullPage: true,
      });
      await page.emulateMedia({ media: 'screen' });
      await page.goto('/pagina-que-nao-existe');
      await expect(page.getByRole('heading', { name: 'Esta página não existe' })).toBeVisible();
      await shot(page, '39-pagina-nao-encontrada');
    });
  });
}
