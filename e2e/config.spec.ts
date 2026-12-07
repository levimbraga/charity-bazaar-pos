// Configurações: PIN, price tiers, backup/restore round trip and CSV by period.
import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { brl, goToSale, openRegister, quickSale, scan, total } from './helpers';

async function openConfig(page: Page, pin = '1234', link = 'Configurações'): Promise<void> {
  await page.getByRole('link', { name: link, exact: true }).click();
  await expect(page.getByRole('group', { name: /Digite o PIN/ })).toBeFocused();
  await page.keyboard.type(pin);
}

const section = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Seções das configurações' }).getByRole('button', { name });

/** Clicks the backup button and returns the downloaded file's parsed content. */
async function downloadBackup(page: Page): Promise<{ path: string; json: BackupJson }> {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Fazer backup (arquivo .json)' }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^bazar-backup-\d{4}-\d{2}-\d{2}-\d{4}\.json$/);
  const path = await download.path();
  return { path, json: JSON.parse(await readFile(path, 'utf8')) as BackupJson };
}

interface BackupJson {
  app: string;
  exportedAt: string;
  data: Record<string, { id?: string; key?: string; value?: unknown }[]>;
}

/** Everything in the file except its own date (each backup records when it was made). */
const sortedData = (backup: BackupJson) =>
  Object.fromEntries(
    Object.entries(backup.data).map(([table, rows]) => [
      table,
      rows
        .filter((row) => row.key !== 'lastBackupAt')
        .sort((a, b) => (a.id ?? a.key ?? '').localeCompare(b.id ?? b.key ?? '')),
    ]),
  );

test('PIN: wrong one is refused, default asks to be changed, new one is required after', async ({
  page,
}) => {
  await page.goto('/');
  await openConfig(page, '9999');
  await expect(page.getByText('PIN incorreto. Tente de novo.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Faixas de preço' })).toBeHidden();

  await page.keyboard.type('1234');
  await expect(page.getByRole('heading', { name: 'Faixas de preço' })).toBeVisible();
  await expect(page.getByText('Troque o PIN padrão (1234).')).toBeVisible();

  await page.getByRole('button', { name: 'Trocar agora' }).click();
  await expect(page.getByText(/Não é uma senha de segurança/)).toBeVisible();
  await expect(page.getByRole('group', { name: /Novo PIN/ })).toBeFocused();
  await page.keyboard.type('4826');
  await expect(page.getByRole('group', { name: /Repita o novo PIN/ })).toBeFocused();
  await page.keyboard.type('4826');
  await expect(page.getByText('PIN alterado. Anote num lugar seguro.')).toBeVisible();
  await section(page, 'Faixas de preço').click();
  await expect(page.getByText('Troque o PIN padrão (1234).')).toBeHidden();

  // Leaving the page locks it again; the old PIN no longer works.
  await page.getByRole('link', { name: 'Vender' }).click();
  await openConfig(page, '1234');
  await expect(page.getByText('PIN incorreto. Tente de novo.')).toBeVisible();
  await page.keyboard.type('4826');
  await expect(page.getByRole('heading', { name: 'Faixas de preço' })).toBeVisible();
});

test('a new price tier sells right away; inactive leaves the buttons but old labels still read', async ({
  page,
}) => {
  await openRegister(page);
  await openConfig(page);
  await page.getByRole('button', { name: 'Nova faixa' }).click();
  const form = page.getByRole('dialog', { name: 'Nova faixa de preço' });
  await form.getByLabel('Valor').fill('35');
  await form.getByRole('button', { name: 'Criar faixa' }).click();
  const row = page.getByRole('row').filter({ hasText: 'BZ008' });
  await expect(row).toContainText(brl('R$ 35,00'));

  await goToSale(page);
  await scan(page, 'BZ008');
  await expect(total(page)).toContainText(brl('R$ 35,00'));
  await page.getByRole('button', { name: /Limpar/ }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /Limpar/ })
    .click();
  await expect(page.getByText('Leia a primeira etiqueta para começar')).toBeVisible();

  await openConfig(page);
  await page
    .getByRole('row')
    .filter({ hasText: 'BZ008' })
    .getByRole('button', { name: /^Desativar/ })
    .click();
  await expect(page.getByRole('row').filter({ hasText: 'BZ008' })).toContainText('Inativa');
  await goToSale(page);
  await expect(page.getByRole('button', { name: /^R\$\s10$/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /^R\$\s35$/ })).toHaveCount(0);
  await scan(page, 'BZ008');
  await expect(page.getByText(/Esta etiqueta é de uma faixa desativada/)).toBeVisible();
  await expect(total(page)).toContainText(brl('R$ 35,00'));
});

test('backup and restore give back exactly the same data', async ({ page }) => {
  await openRegister(page);
  await quickSale(page, ['BZ003', 'BZ002'], 'Pix');
  await quickSale(page, ['BZ005'], 'Dinheiro', '50');
  await openConfig(page);
  await section(page, 'Backup').click();
  await expect(page.getByTestId('last-backup')).toHaveText('Nunca');

  const first = await downloadBackup(page);
  await expect(page.getByText(/Backup salvo na pasta Downloads/)).toBeVisible();
  await expect(page.getByTestId('last-backup')).not.toHaveText('Nunca');
  expect(first.json.app).toBe('caixa-bazar');
  expect(first.json.data.sales).toHaveLength(2);
  expect(first.json.data.settings).toContainEqual({
    key: 'lastBackupAt',
    value: first.json.exportedAt,
  });

  // Change things after the backup: one more sale and another register name.
  await goToSale(page);
  await quickSale(page, ['BZ001'], 'Débito');
  await openConfig(page);
  await section(page, 'Caixa').click();
  await page.getByLabel('Nome deste caixa').fill('Caixa dos fundos');
  await page.getByRole('button', { name: 'Salvar nome' }).click();
  await expect(page.getByText(/Nome salvo: Caixa dos fundos/)).toBeVisible();

  // A file that is not a backup is refused without touching anything.
  await section(page, 'Backup').click();
  await page.getByRole('button', { name: 'Restaurar backup' }).click();
  let [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByRole('dialog').getByRole('button', { name: 'Escolher o arquivo' }).click(),
  ]);
  await chooser.setFiles({
    name: 'lista.json',
    mimeType: 'application/json',
    buffer: Buffer.from('{"compras":["pão"]}'),
  });
  await expect(page.getByText(/não é um backup válido/)).toBeVisible();

  // Restore the real one: summary, then type RESTAURAR.
  await page.getByRole('button', { name: 'Restaurar backup' }).click();
  [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByRole('dialog').getByRole('button', { name: 'Escolher o arquivo' }).click(),
  ]);
  await chooser.setFiles(first.path);
  const restore = page.getByRole('dialog', { name: 'Restaurar este backup?' });
  await expect(restore.getByTestId('backup-summary')).toContainText(
    '1 sessão de caixa, 2 vendas, 7 faixas de preço e 2 modelos de etiqueta',
  );
  const confirm = restore.getByRole('button', { name: 'Restaurar backup' });
  await expect(confirm).toBeDisabled();
  await restore.getByLabel(/Para confirmar, digite RESTAURAR/).fill('RESTAURAR');
  await confirm.click();

  await expect(page.getByText('Backup restaurado.')).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
  await page.getByRole('link', { name: 'Vendas', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Ver venda 2' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Ver venda 3' })).toHaveCount(0);

  // A second backup of the restored data is identical to the first.
  await openConfig(page);
  await section(page, 'Caixa').click();
  await expect(page.getByLabel('Nome deste caixa')).toHaveValue('Caixa 1');
  await section(page, 'Backup').click();
  await expect(page.getByTestId('last-backup')).not.toHaveText('Nunca');
  const second = await downloadBackup(page);
  expect(sortedData(second.json)).toEqual(sortedData(first.json));
});

test('restore is blocked while a sale is in progress', async ({ page }) => {
  await openRegister(page);
  await scan(page, 'BZ001');
  await expect(page.getByText('1 peça')).toBeVisible();
  await openConfig(page);
  await section(page, 'Backup').click();
  await page.getByRole('button', { name: 'Restaurar backup' }).click();
  await expect(page.getByRole('dialog', { name: 'Há uma venda em andamento' })).toBeVisible();
});

test('CSV by period opens right in Excel pt-BR: BOM, semicolons, decimal comma', async ({
  page,
}) => {
  await openRegister(page);
  await quickSale(page, ['BZ003', 'BZ002'], 'Pix');
  await openConfig(page);
  await section(page, 'Backup').click();

  const downloads: { name: string; path: Promise<string> }[] = [];
  page.on('download', (download) =>
    downloads.push({ name: download.suggestedFilename(), path: download.path() }),
  );
  await page.getByRole('button', { name: 'Exportar vendas (CSV)' }).click();
  await expect.poll(() => downloads.length).toBe(2);
  await expect(page.getByText(/Dois arquivos baixados .* com 1 venda\./)).toBeVisible();

  const sales = await readFile(await downloads[0]!.path, 'utf8');
  expect(downloads[0]!.name).toMatch(/^bazar-vendas-\d{4}-\d{2}-\d{2}\.csv$/);
  expect(sales.charCodeAt(0)).toBe(0xfeff);
  const [header, firstRow] = sales.slice(1).split('\r\n');
  expect(header).toContain(';');
  expect(header).not.toContain(',');
  expect(firstRow).toContain('15,00');
  const items = await readFile(await downloads[1]!.path, 'utf8');
  expect(items.charCodeAt(0)).toBe(0xfeff);
  expect(items).toContain('BZ003');

  // A period without sales downloads nothing and says so.
  await page.getByLabel('De', { exact: true }).fill('2020-01-01');
  await page.getByLabel('Até', { exact: true }).fill('2020-01-31');
  await page.getByRole('button', { name: 'Exportar vendas (CSV)' }).click();
  await expect(page.getByText('Nenhuma venda nesse período. Nada foi baixado.')).toBeVisible();
  expect(downloads).toHaveLength(2);
});

test('top bar reminds about the backup after more than a week; Sobre shows the health', async ({
  page,
}) => {
  await openRegister(page);
  await quickSale(page, ['BZ003'], 'Pix');
  await expect(page.getByText(/não é feito um backup/)).toBeHidden();

  // Pretend the last backup was 9 days ago.
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('caixa-bazar');
        open.onsuccess = () => {
          const tx = open.result.transaction('settings', 'readwrite');
          const old = new Date(Date.now() - 9 * 86_400_000).toISOString();
          tx.objectStore('settings').put({ key: 'lastBackupAt', value: old });
          tx.oncomplete = () => {
            open.result.close();
            resolve();
          };
          tx.onerror = () => reject(new Error('could not write the setting'));
        };
      }),
  );
  await page.reload();
  await expect(page.getByText('Faz mais de 7 dias que não é feito um backup.')).toBeVisible();
  await openConfig(page, '1234', 'Fazer backup nas Configurações');
  await section(page, 'Backup').click();
  await expect(page.getByText('Faz mais de 7 dias sem backup. Faça um agora.')).toBeVisible();
  await downloadBackup(page);
  await expect(page.getByText('Faz mais de 7 dias sem backup. Faça um agora.')).toBeHidden();
  await page.getByRole('link', { name: 'Vender' }).click();
  await expect(page.getByText(/não é feito um backup/)).toBeHidden();

  await page.goto('/sobre');
  await expect(page.getByRole('heading', { name: 'Sobre o Caixa do Bazar' })).toBeVisible();
  await expect(page.getByTestId('integrity-ok')).toContainText('1 venda');
  await expect(page.getByRole('row', { name: /Versão/ })).toContainText(/\d+\.\d+\.\d+/);
});
