// Cheap accessibility sweep over every screen: each control has a name a
// screen reader can say, and is big enough for a finger or a hurried mouse.
import { expect, test, type Page } from './fixtures';
import { openRegister, pair, scan } from './helpers';

const MIN_TARGET_PX = 40;

interface Problem {
  screen: string;
  what: string;
}

/** Controls with no accessible name, and click targets smaller than 40 px. */
async function sweep(page: Page, screen: string): Promise<Problem[]> {
  const snapshot = await page.locator('body').ariaSnapshot();
  const unnamed = snapshot
    .split('\n')
    .map((line) => line.trim())
    .filter((line) =>
      /^- (button|link|textbox|checkbox|radio|combobox|spinbutton|dialog|img)\b(?! ")/.test(line),
    )
    .map((line) => ({ screen, what: `no accessible name: ${line}` }));

  const small = await page.evaluate((min) => {
    const found: string[] = [];
    const controls = document.querySelectorAll<HTMLElement>(
      'button, a[href], input:not([type=hidden]), select, textarea, [role=button]',
    );
    for (const element of controls) {
      if (element.closest('[inert]')) continue;
      // Checkboxes, radios and visually hidden inputs are clicked through their label.
      const target =
        element instanceof HTMLInputElement &&
        (element.type === 'checkbox' || element.type === 'radio' || element.type === 'file')
          ? (element.closest('label') ?? element)
          : element;
      const box = target.getBoundingClientRect();
      if (box.width === 0 || box.height === 0) continue;
      if (box.height < min || box.width < min) {
        found.push(
          `${Math.round(box.width)}x${Math.round(box.height)} ${element.tagName.toLowerCase()} "${(
            element.getAttribute('aria-label') ??
            element.textContent ??
            ''
          )
            .trim()
            .slice(0, 40)}"`,
        );
      }
    }
    return found;
  }, MIN_TARGET_PX);

  return [...unnamed, ...small.map((what) => ({ screen, what: `small target: ${what}` }))];
}

test('every control has a name and a comfortable size', async ({ page }) => {
  const problems: Problem[] = [];
  const check = async (screen: string) => problems.push(...(await sweep(page, screen)));

  await page.goto('/');
  await expect(page.getByLabel('Código de 6 números')).toBeVisible();
  await check('ligar o computador');
  await pair(page);
  await expect(page.getByRole('heading', { name: 'O caixa está fechado' })).toBeVisible();
  await check('caixa fechado');
  await page.getByRole('link', { name: 'Abrir caixa' }).click();
  await expect(page.getByLabel('Seu nome')).toBeVisible();
  await check('abrir caixa');

  await openRegister(page);
  await check('venda vazia');
  await scan(page, 'BZ002');
  await scan(page, 'BZ001');
  await expect(page.getByText('2 peças')).toBeVisible();
  await check('venda em andamento');
  await page.keyboard.press('F2');
  await expect(page.getByLabel('Valor da peça')).toBeVisible();
  await check('valor avulso');
  await page.keyboard.press('Escape');
  await page.keyboard.press('F4');
  const payment = page.getByRole('dialog', { name: 'Pagamento' });
  await payment.getByRole('button', { name: 'Dividir pagamento' }).click();
  await payment.getByRole('button', { name: /^Dinheiro/ }).click();
  await check('pagamento');
  await page.keyboard.press('Escape');
  await page.keyboard.press('F1');
  await expect(page.getByRole('dialog', { name: 'Ajuda e atalhos' })).toBeVisible();
  await check('ajuda');
  await page.keyboard.press('Escape');
  await page.keyboard.press('F9');
  const movement = page.getByRole('dialog', { name: 'Movimentar gaveta' });
  await movement.getByRole('button', { name: 'Retirar dinheiro' }).click();
  await expect(movement.getByLabel('Motivo')).toBeVisible();
  await check('movimentar gaveta');
  await movement.getByLabel('Valor').fill('20');
  await movement.getByRole('button', { name: 'Guardar no cofre' }).click();
  await movement.getByRole('button', { name: 'Anotar' }).click();
  await expect(page.getByTestId('movement-confirm')).toBeVisible();
  await check('movimentar gaveta confirmação');
  await page.keyboard.press('Escape');
  await expect(movement.getByLabel('Valor')).toHaveValue('20');
  await page.keyboard.press('Escape');
  await expect(movement).toBeHidden();
  await page.getByRole('button', { name: 'Trocar', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Trocar operador' })).toBeVisible();
  await check('trocar operador');
  await page.keyboard.press('Escape');
  await page.keyboard.press('F4');
  await payment.getByRole('button', { name: /^Pix/ }).click();
  await payment.getByRole('button', { name: /FINALIZAR/ }).click();
  await expect(page.getByText('Venda A-1 registrada')).toBeVisible();
  await check('venda registrada');

  await page.getByRole('link', { name: 'Vendas', exact: true }).click();
  await page.getByRole('button', { name: 'Ver venda A-1' }).click();
  await expect(page.getByRole('dialog', { name: /^Venda A-1/ })).toBeVisible();
  await check('venda detalhe');
  await page.getByRole('dialog').getByRole('button', { name: 'Cancelar venda' }).click();
  await expect(page.getByRole('dialog', { name: /Cancelar a venda A-1/ })).toBeVisible();
  await check('cancelar venda');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: /Cancelar a venda A-1/ })).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await check('vendas');
  await page.getByRole('tab', { name: /^Movimentos da gaveta/ }).click();
  await check('vendas movimentos');
  await page.getByTestId('sync-indicator').click();
  await expect(page.getByRole('heading', { name: 'Sincronização', level: 1 })).toBeVisible();
  await check('sincronização');

  await page.getByRole('link', { name: 'Etiquetas' }).click();
  await expect(page.getByRole('heading', { name: 'Etiquetas', level: 1 })).toBeVisible();
  await check('etiquetas');
  await page.getByRole('button', { name: 'Mudar opções' }).click();
  await expect(page.getByLabel('Modelo da folha')).toBeVisible();
  await check('etiquetas opções da folha');

  await page.getByRole('link', { name: 'Configurações', exact: true }).click();
  await expect(page.getByRole('group', { name: /Digite o PIN/ })).toBeFocused();
  await check('config pin');
  await page.keyboard.type('1234');
  const sections = page.getByRole('navigation', { name: 'Seções das configurações' });
  for (const name of [
    'Faixas de preço',
    'Este computador',
    'Modelos de etiqueta',
    'Cópia e planilhas',
  ]) {
    await sections.getByRole('button', { name }).click();
    await expect(page.locator('main h2').first()).toBeVisible();
    await check(`config ${name}`);
  }
  await sections.getByRole('button', { name: 'Modelos de etiqueta' }).click();
  await page
    .getByRole('button', { name: /^Editar modelo/ })
    .first()
    .click();
  await expect(page.getByLabel('Nome do modelo')).toBeVisible();
  await check('config modelo edição');

  await page.goto('/sobre');
  await expect(page.getByTestId('integrity-ok')).toBeVisible();
  await check('sobre');
  await page.goto('/guia');
  await expect(page.getByRole('heading', { name: 'Guia do operador', level: 1 })).toBeVisible();
  await check('guia');
  await page.goto('/nao-existe');
  await expect(page.getByRole('heading', { name: 'Esta página não existe' })).toBeVisible();
  await check('página não encontrada');

  await page.goto('/fechar');
  await expect(page.getByTestId('terminal-status')).toContainText('em dia', { timeout: 30_000 });
  await check('fechar: computadores');
  await page.getByRole('button', { name: 'Continuar' }).click();
  await page.getByLabel(/Quanto dinheiro tem na gaveta agora/).fill('50');
  await check('fechar: dinheiro');
  await page.getByRole('button', { name: 'Continuar' }).click();
  await page.getByRole('button', { name: '+ outra maquininha' }).click();
  await expect(page.getByLabel('Total de cartão na maquininha 2')).toBeVisible();
  await check('fechar: maquininha e Pix');
  await page.getByRole('button', { name: 'Conferir' }).click();
  await expect(page.getByTestId('cash-difference')).toBeVisible();
  await check('fechar: conferência');
  await page.getByRole('button', { name: 'Fechar o dia' }).click();
  const confirm = page.getByRole('dialog', { name: 'Fechar o dia?' });
  await expect(confirm).toBeVisible();
  await check('fechar: confirmação');
  await confirm.getByRole('button', { name: 'Fechar o dia' }).click();
  await expect(page.getByRole('heading', { name: /^Resumo do dia/, level: 1 })).toBeVisible();
  await check('resumo');
  await page.getByRole('link', { name: 'Vender' }).click();
  await expect(page.getByRole('heading', { name: 'O caixa de hoje já foi fechado' })).toBeVisible();
  await check('dia já fechado');

  expect(problems).toEqual([]);
});

test('modals trap the focus, close with Esc and give the focus back', async ({ page }) => {
  await openRegister(page);
  await scan(page, 'BZ002');
  await page.keyboard.press('F4');
  const payment = page.getByRole('dialog', { name: 'Pagamento' });
  await expect(payment).toBeVisible();
  for (let i = 0; i < 25; i++) {
    await page.keyboard.press('Tab');
    expect(
      await page.evaluate(() => document.activeElement?.closest('[role="dialog"]') !== null),
    ).toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(payment).toBeHidden();
  await expect(page.getByPlaceholder('Leia a etiqueta ou digite o código')).toBeFocused();
});
