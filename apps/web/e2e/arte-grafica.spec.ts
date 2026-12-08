// The tag for the print shop, made by the real app (production build, with its
// strict content security policy): download, size of the page, reading the codes.
import { readFile } from 'node:fs/promises';
import { drawPage, pageSizesMm, readCode128 } from '../src/test/readBarcodes';
import { expect, server, test, type Page } from './fixtures';
import { pair, waitForServiceWorker } from './helpers';

async function download(page: Page, button: string | RegExp) {
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: button }).click(),
  ]);
  return { name: file.suggestedFilename(), pdf: new Uint8Array(await readFile(await file.path())) };
}

/** Where the barcode is on the current tag: inside the frame, between the price and the code. */
const BARCODE = { x: 6.75, y: 43, width: 36.3, height: 10 };

test('downloads the art of the chosen prices, in real size and readable', async ({ page }) => {
  await pair(page);
  await page.getByRole('link', { name: 'Etiquetas' }).click();
  await page.getByRole('link', { name: /Arte para a gráfica/ }).click();
  await expect(page.getByRole('heading', { name: 'Arte para a gráfica', level: 1 })).toBeVisible();

  // Every price starts chosen; R$ 15 is left out.
  const values = page.getByRole('group', { name: 'Valores das tags' });
  await expect(values.getByRole('button', { pressed: true })).toHaveCount(5);
  await values.getByRole('button', { name: 'R$ 15' }).click();

  // The preview uses the letters of the tag, not a substitute.
  await expect(page.getByRole('img', { name: 'Verso da tag de R$ 5' })).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => [...document.fonts].map((font) => font.status)))
    .toEqual(['loaded']);

  const art = await download(page, 'Baixar a arte (4 valores)');
  expect(art.name).toMatch(/^tag-arte-grafica-\d{4}-\d{2}-\d{2}.*\.pdf$/);
  const sizes = pageSizesMm(art.pdf);
  expect(sizes).toHaveLength(4);
  for (const size of sizes) {
    expect(size.width).toBeCloseTo(49.8, 2);
    expect(size.height).toBeCloseTo(84.9, 2);
  }
  expect(sizes.map((_, index) => readCode128(drawPage(art.pdf, index, 600), BARCODE))).toEqual([
    'BZ001',
    'BZ002',
    'BZ004',
    'BZ005',
  ]);

  const proof = await download(page, 'Baixar prova e instruções');
  expect(proof.name).toMatch(/^tag-prova-e-instrucoes-.*\.pdf$/);
  expect(pageSizesMm(proof.pdf)).toHaveLength(2);

  await page.getByRole('button', { name: 'Marcar todos' }).click();
  await page.getByRole('button', { name: 'Desmarcar todos' }).click();
  await expect(page.getByText('Marque pelo menos um valor.')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Baixar a arte/ })).toBeDisabled();
});

test('works without internet, with the contacts chosen in the panel', async ({ page, context }) => {
  await server().admin('PUT', '/settings', {
    contacts: { whatsapp: '(11) 90000-0000', facebook: '', instagram: 'outro.perfil' },
  });
  await pair(page);
  await waitForServiceWorker(page);
  await expect
    .poll(() => page.evaluate(async () => (await caches.keys()).length))
    .toBeGreaterThan(0);
  await context.setOffline(true);
  await page.goto('/etiquetas/arte');
  const preview = page.getByRole('img', { name: 'Verso da tag de R$ 5' });
  await expect(preview).toContainText('(11) 90000-0000');
  await expect(preview).toContainText('OUTRO.PERFIL');
  await expect(preview).not.toContainText('BAZAR DA CASA');
  const art = await download(page, 'Baixar a arte (5 valores)');
  expect(readCode128(drawPage(art.pdf, 0, 300), BARCODE)).toBe('BZ001');
});
