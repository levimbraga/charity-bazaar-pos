// Configurações on a terminal: the PIN gate, the official price tiers (read-only
// here, managed in the panel), the extra copy of this computer and the CSV by period.
import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from './fixtures';
import { server } from './fixtures';
import {
  brl,
  goToSale,
  openRegister,
  pair,
  quickSale,
  scan,
  total,
  waitForServiceWorker,
  waitForSync,
} from './helpers';

async function openConfig(page: Page, pin = '1234'): Promise<void> {
  await page.getByRole('link', { name: 'Configurações', exact: true }).click();
  await expect(page.getByRole('group', { name: /Digite o PIN/ })).toBeFocused();
  await page.keyboard.type(pin);
}

const section = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Seções das configurações' }).getByRole('button', { name });

interface BackupJson {
  app: string;
  exportedAt: string;
  data: {
    terminal: { name: string } | null;
    sales: unknown[];
    priceTiers: unknown[];
    settings: { key: string }[];
  };
}

/** The secret that identifies this computer to the server, straight from its database. */
const terminalToken = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<string>((resolve) => {
        const open = indexedDB.open('caixa-bazar');
        open.onsuccess = () => {
          const request = open.result
            .transaction('settings')
            .objectStore('settings')
            .get('identity');
          request.onsuccess = () => {
            open.result.close();
            resolve((request.result as { value: { token: string } }).value.token);
          };
        };
      }),
  );

test('PIN: a wrong one is refused; the one set in the panel replaces the default', async ({
  page,
}) => {
  await pair(page);
  await openConfig(page, '9999');
  await expect(page.getByText('PIN incorreto. Tente de novo.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Faixas de preço' })).toBeHidden();

  await page.keyboard.type('1234');
  await expect(page.getByRole('heading', { name: 'Faixas de preço' })).toBeVisible();
  await expect(page.getByText(/O PIN ainda é o padrão \(1234\)/)).toBeVisible();

  // The person in charge changes the PIN in the panel: it reaches this computer by itself.
  await server().admin('PUT', '/settings', { pin: '4826' });
  await expect(page.getByText(/O PIN ainda é o padrão \(1234\)/)).toBeHidden({ timeout: 30_000 });

  // Leaving the page locks it again; the old PIN no longer works.
  await page.getByRole('link', { name: 'Vender' }).click();
  await openConfig(page, '1234');
  await expect(page.getByText('PIN incorreto. Tente de novo.')).toBeVisible();
  await page.keyboard.type('4826');
  await expect(page.getByRole('heading', { name: 'Faixas de preço' })).toBeVisible();
});

test('price tiers come from the panel: read-only here, a new one sells, an inactive one still reads', async ({
  page,
}) => {
  await openRegister(page);
  await openConfig(page);
  const tiers = page.getByRole('table');
  await expect(tiers.getByRole('row')).toHaveCount(6); // header + the five official tiers
  await expect(tiers.getByRole('row').filter({ hasText: 'BZ003' })).toContainText(brl('R$ 15,00'));
  // Nothing here creates, edits or deactivates a tier.
  await expect(
    page.getByRole('button', { name: /Nova faixa|Editar|Desativar|Ativar|Salvar/ }),
  ).toHaveCount(0);

  // The person in charge creates a tier in the panel; it gets the next code, never a reused one.
  const created = await server().admin<{ tier: { id: string; code: string } }>('POST', '/tiers', {
    priceCents: 3500,
    colorKey: 'teal',
  });
  expect(created.tier.code).toBe('BZ006');
  await expect(tiers.getByRole('row').filter({ hasText: 'BZ006' })).toContainText(brl('R$ 35,00'), {
    timeout: 30_000,
  });

  await goToSale(page);
  await expect(page.getByRole('button', { name: /^R\$\s35$/ })).toBeVisible();
  await scan(page, 'BZ006');
  await expect(total(page)).toContainText(brl('R$ 35,00'));
  await page.getByRole('button', { name: /Limpar/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Limpar venda' }).click();
  await expect(page.getByText('Leia a primeira etiqueta para começar')).toBeVisible();

  // Deactivated in the panel: it leaves the buttons, but clothes with the old label still sell.
  await server().admin('PATCH', `/tiers/${created.tier.id}`, { active: false });
  await expect(page.getByRole('button', { name: /^R\$\s35$/ })).toHaveCount(0, { timeout: 30_000 });
  await expect(page.getByRole('button', { name: /^R\$\s10$/ })).toBeVisible();
  await scan(page, 'BZ006');
  await expect(page.getByText(/Esta etiqueta é de uma faixa desativada/)).toBeVisible();
  await expect(total(page)).toContainText(brl('R$ 35,00'));

  await openConfig(page);
  await expect(page.getByRole('row').filter({ hasText: 'BZ006' })).toContainText('Inativa');
});

test('the extra copy of this computer has the sales and never the secret of the terminal', async ({
  page,
}) => {
  await openRegister(page);
  await quickSale(page, ['BZ002', 'BZ001'], 'Pix');
  await quickSale(page, ['BZ004'], 'Dinheiro', '50');
  await openConfig(page);
  await section(page, 'Cópia e planilhas').click();
  await expect(page.getByTestId('last-backup')).toHaveText('Nunca');
  await expect(page.getByTestId('cloud-state')).toContainText(
    /Os dados estão guardados na nuvem \(última sincronização: .+\)\./,
    { timeout: 30_000 },
  );

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Fazer cópia deste computador' }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^bazar-backup-\d{4}-\d{2}-\d{2}-\d{4}\.json$/);
  await expect(page.getByText(/Cópia salva na pasta Downloads/)).toBeVisible();
  await expect(page.getByTestId('last-backup')).not.toHaveText('Nunca');

  const text = await readFile(await download.path(), 'utf8');
  const backup = JSON.parse(text) as BackupJson;
  expect(backup.app).toBe('caixa-bazar');
  expect(backup.data.terminal?.name).toBe('Caixa 1');
  expect(backup.data.sales).toHaveLength(2);
  expect(backup.data.priceTiers).toHaveLength(5);
  // The file can be e-mailed: it does not carry what would let someone pose as this computer.
  expect(backup.data.settings.map((setting) => setting.key)).not.toContain('identity');
  expect(text).not.toContain(await terminalToken(page));

  // There is no "restore" on a terminal any more: the official data is on the server.
  await expect(page.getByRole('button', { name: /Restaurar/ })).toHaveCount(0);
});

test('CSV by period opens right in Excel pt-BR: BOM, semicolons, decimal comma', async ({
  page,
}) => {
  await openRegister(page);
  await quickSale(page, ['BZ002', 'BZ001'], 'Pix');
  await openConfig(page);
  await section(page, 'Cópia e planilhas').click();

  const downloads: { name: string; path: Promise<string> }[] = [];
  page.on('download', (download) =>
    downloads.push({ name: download.suggestedFilename(), path: download.path() }),
  );
  await page.getByRole('button', { name: 'Baixar vendas (CSV)' }).click();
  await expect.poll(() => downloads.length).toBe(2);
  await expect(page.getByText(/Dois arquivos baixados .* com 1 venda\./)).toBeVisible();

  const sales = await readFile(await downloads[0]!.path, 'utf8');
  expect(downloads[0]!.name).toMatch(/^bazar-vendas-\d{4}-\d{2}-\d{2}\.csv$/);
  expect(sales.charCodeAt(0)).toBe(0xfeff);
  const [header, firstRow] = sales.slice(1).split('\r\n');
  expect(header).toContain(';');
  expect(header).not.toContain(',');
  expect(firstRow).toContain('15,00');
  expect(firstRow).toContain('A-1'); // the sale number carries the computer's letter
  const items = await readFile(await downloads[1]!.path, 'utf8');
  expect(items.charCodeAt(0)).toBe(0xfeff);
  expect(items).toContain('BZ002');

  // A period without sales downloads nothing and says so.
  await page.getByLabel('De', { exact: true }).fill('2020-01-01');
  await page.getByLabel('Até', { exact: true }).fill('2020-01-31');
  await page.getByRole('button', { name: 'Baixar vendas (CSV)' }).click();
  await expect(page.getByText('Nenhuma venda nesse período. Nada foi baixado.')).toBeVisible();
  expect(downloads).toHaveLength(2);
});

test('no reminder while the cloud works; "Este computador" and Sobre show the health', async ({
  page,
}) => {
  await openRegister(page);
  await quickSale(page, ['BZ002'], 'Pix');
  await expect(page.getByText(/backup|Fazer uma cópia/i)).toHaveCount(0);

  await openConfig(page);
  await section(page, 'Este computador').click();
  await expect(page.getByText(/Nome: Caixa 1 · Letra das vendas: A/)).toBeVisible();
  await page.getByRole('link', { name: 'Ver a sincronização' }).click();
  await expect(page.getByRole('heading', { name: 'Sincronização', level: 1 })).toBeVisible();

  await page.goto('/sobre');
  await expect(page.getByRole('heading', { name: 'Sobre o Caixa do Bazar' })).toBeVisible();
  await expect(page.getByTestId('integrity-ok')).toContainText('1 venda');
  await expect(page.getByRole('row', { name: /Versão/ })).toContainText(/\d+\.\d+\.\d+/);
});

test('a computer that has been a long time without the cloud is asked for a copy', async ({
  page,
  context,
}) => {
  await openRegister(page);
  await waitForSync(page);
  await waitForServiceWorker(page);
  await expect
    .poll(() => page.evaluate(async () => (await caches.keys()).length))
    .toBeGreaterThan(0);
  await context.setOffline(true);
  // A round that was already on its way could still write the real time over ours: end it first.
  await page.reload();
  await expect(page.getByTestId('sync-indicator')).toBeVisible();
  // As if the last synchronisation and the last copy had been ten days ago.
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const old = new Date(Date.now() - 10 * 86_400_000).toISOString();
        const open = indexedDB.open('caixa-bazar');
        open.onerror = () => reject(new Error('could not open the database'));
        open.onsuccess = () => {
          const change = open.result.transaction('settings', 'readwrite');
          change.objectStore('settings').put({ key: 'lastSyncAt', value: old });
          change.objectStore('settings').put({ key: 'lastBackupAt', value: old });
          change.oncomplete = () => {
            open.result.close();
            resolve();
          };
        };
      }),
  );
  await page.reload();
  const notice = page.getByText(/Faz mais de uma semana que os dados deste computador/);
  await expect(notice).toBeVisible();
  await page.getByRole('link', { name: 'Fazer uma cópia' }).click();
  await expect(page.getByRole('group', { name: /Digite o PIN/ })).toBeFocused();
  await page.keyboard.type('1234'); // and the right section is already open
  await expect(page.getByTestId('cloud-state')).toContainText('não estão indo para a nuvem');
  await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Fazer cópia deste computador' }).click(),
  ]);
  await expect(notice).toBeHidden();
});
