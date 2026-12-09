// Labels: the preview, the physical size of the barcode and the A4 PDF (spec section 14).
import { writeFileSync } from 'node:fs';
import { expect, test, type Page } from './fixtures';
import { drawPage, readCode128 } from '../src/test/readBarcodes';
import { pair } from './helpers';

const PX_PER_MM = 96 / 25.4;
const mm = (px: number) => px / PX_PER_MM;

async function queueLabels(page: Page) {
  await pair(page); // the price tiers come from the bazaar's server
  await page.goto('/etiquetas');
  await expect(page.getByRole('heading', { name: 'Etiquetas', level: 1 })).toBeVisible();
  // 1 whole sheet of R$ 10, then 10 loose labels of R$ 5 and 3 of R$ 30 on the next sheet.
  await page
    .getByRole('group', { name: 'Valor da etiqueta' })
    .getByRole('button', { name: 'R$ 10' })
    .click();
  await page.getByRole('button', { name: 'Adicionar à fila' }).click();
  await page
    .getByRole('group', { name: 'Valor da etiqueta' })
    .getByRole('button', { name: 'R$ 5', exact: true })
    .click();
  await page.getByRole('button', { name: 'Etiquetas avulsas' }).click();
  await page.getByRole('button', { name: 'Adicionar à fila' }).click();
  await page
    .getByRole('group', { name: 'Valor da etiqueta' })
    .getByRole('button', { name: 'R$ 30' })
    .click();
  await page.getByRole('textbox', { name: /^Etiquetas \(1 a 500\)/ }).fill('3');
  await page.getByRole('button', { name: 'Adicionar à fila' }).click();
  await expect(page.getByText('34 etiquetas')).toBeVisible();
  await expect(page.getByText('Folha 2 de 2')).toBeVisible();
}

test('mixed queue is printed as A4 sheets with a barcode within spec', async ({ page }) => {
  await queueLabels(page);
  await page.getByRole('button', { name: /^Imprimir 2 folhas/ }).click();
  await expect(page).toHaveURL(/\/etiquetas\/imprimir$/);
  const sheetsOnPage = page.locator('svg.label-sheet');
  await expect(sheetsOnPage).toHaveCount(2);

  // --- Physical geometry of the first label, measured in the browser ---------
  const sheet = sheetsOnPage.first();
  const sheetBox = (await sheet.boundingBox())!;
  expect(mm(sheetBox.width)).toBeCloseTo(210, 1);
  expect(mm(sheetBox.height)).toBeCloseTo(297, 1);

  const firstLabel = sheet.locator('[data-label-code]').first();
  await expect(firstLabel).toHaveAttribute('data-label-code', 'BZ002');
  const bars = await firstLabel.locator('[data-barcode] rect').evaluateAll((rects) =>
    rects.map((rect) => {
      const box = rect.getBoundingClientRect();
      return { x: box.x, width: box.width, height: box.height };
    }),
  );
  expect(bars).toHaveLength(25); // Code 128, 5 characters: 7 symbols x 3 bars + 4 in the stop
  const narrowest = Math.min(...bars.map((bar) => mm(bar.width)));
  expect(narrowest).toBeGreaterThanOrEqual(0.33 - 0.005); // module >= 0.33 mm
  expect(narrowest).toBeLessThanOrEqual(0.4 + 0.005);
  for (const bar of bars) {
    expect(mm(bar.height)).toBeGreaterThanOrEqual(12); // bars >= 12 mm tall
    // Every bar is a whole number of modules.
    const modules = mm(bar.width) / narrowest;
    expect(Math.abs(modules - Math.round(modules))).toBeLessThan(0.02);
  }
  const symbolWidth = mm(bars.at(-1)!.x + bars.at(-1)!.width - bars[0]!.x);
  expect(symbolWidth / narrowest).toBeCloseTo(90, 0); // 90 modules

  // Quiet zone: >= 10 modules of white between the bars and the label edge / colour band.
  const labelBand = (await firstLabel.locator('rect').first().boundingBox())!;
  const leftQuiet = mm(bars[0]!.x - (labelBand.x + labelBand.width));
  expect(leftQuiet).toBeGreaterThanOrEqual(10 * narrowest);
  const labelRight = labelBand.x + 63.5 * PX_PER_MM;
  const rightQuiet = mm(labelRight - (bars.at(-1)!.x + bars.at(-1)!.width));
  expect(rightQuiet).toBeGreaterThanOrEqual(10 * narrowest);

  // The price takes roughly a third of the label height.
  const price = (await firstLabel.locator('[data-label-price]').boundingBox())!;
  expect(mm(price.height)).toBeGreaterThan(9);

  // 21 labels on the first sheet, 13 on the second; the sheets differ.
  await expect(sheet.locator('[data-label-code]')).toHaveCount(21);
  await expect(sheetsOnPage.nth(1).locator('[data-label-code="BZ001"]')).toHaveCount(10);
  await expect(sheetsOnPage.nth(1).locator('[data-label-code="BZ005"]')).toHaveCount(3);

  // --- The PDF: exactly one A4 page per sheet, nothing else -------------------
  const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
  writeFileSync('../../docs/pt-BR/exemplo-etiquetas.pdf', pdf);

  // Every barcode of both sheets is read from a picture of the paper, like a scanner would.
  for (const [index, count] of [21, 13].entries()) {
    const places = await sheetsOnPage.nth(index).evaluate((svg) => {
      const origin = svg.getBoundingClientRect();
      return [...svg.querySelectorAll('[data-label-code]')].map((label) => {
        const box = label.querySelector('[data-barcode]')!.getBoundingClientRect();
        return {
          code: label.getAttribute('data-label-code'),
          x: box.x - origin.x,
          y: box.y - origin.y,
          width: box.width,
          height: box.height,
        };
      });
    });
    expect(places).toHaveLength(count);
    const picture = drawPage(new Uint8Array(pdf), index, 300);
    const read = places.map((place) =>
      readCode128(picture, {
        x: mm(place.x) - 3.3, // with the white margin of each side
        y: mm(place.y),
        width: mm(place.width) + 6.6,
        height: mm(place.height),
      }),
    );
    expect(read).toEqual(places.map((place) => place.code));
  }

  const text = pdf.toString('latin1');
  const pageCount = (text.match(/\/Type\s*\/Page[^s]/g) ?? []).length;
  expect(pageCount).toBe(2);
  const boxes = [
    ...text.matchAll(/\/MediaBox\s*\[\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*\]/g),
  ];
  expect(boxes.length).toBeGreaterThan(0);
  for (const box of boxes) {
    // A4 in PostScript points: 595.28 x 841.89
    expect(Number(box[3]) - Number(box[1])).toBeCloseTo(595.3, 0);
    expect(Number(box[4]) - Number(box[2])).toBeCloseTo(841.9, 0);
  }
});

test('"começar na etiqueta" leaves the first positions blank', async ({ page }) => {
  await pair(page);
  await page.goto('/etiquetas');
  await page.getByRole('button', { name: 'Mudar opções' }).click();
  await page.getByRole('textbox', { name: 'Começar na etiqueta nº' }).fill('5');
  await page
    .getByRole('group', { name: 'Valor da etiqueta' })
    .getByRole('button', { name: 'R$ 20' })
    .click();
  await page.getByRole('button', { name: 'Adicionar à fila' }).click();
  // A "whole sheet" fills what is left of the sheet: 21 - 4.
  await expect(page.getByText('17 etiquetas')).toBeVisible();
  const preview = page.getByRole('img', { name: 'Folha de etiquetas' });
  await expect(preview.locator('[data-label-code]')).toHaveCount(17);
  const first = (await preview.locator('[data-label-code]').first().boundingBox())!;
  const sheetBox = (await preview.boundingBox())!;
  const scale = sheetBox.width / 210;
  // Position 5 is the 2nd column of the 2nd row: x = 7.25 + 66, y = 15.15 + 38.1.
  expect((first.x - sheetBox.x) / scale).toBeCloseTo(73.25, 0);
  expect((first.y - sheetBox.y) / scale).toBeCloseTo(53.25, 0);
});

test('alignment test sheet has label outlines and a 100 mm ruler', async ({ page }) => {
  await pair(page);
  await page.goto('/etiquetas');
  await page.getByRole('button', { name: 'Imprimir folha de teste de alinhamento' }).click();
  const sheet = page.getByRole('img', { name: 'Folha de teste de alinhamento' });
  await expect(sheet).toBeVisible();
  await expect(sheet.locator('[data-outline]')).toHaveCount(21);
  const ruler = (await sheet.locator('[data-ruler="horizontal"] line').first().boundingBox())!;
  // The bounding box includes the 0.2 mm stroke of the line.
  expect(mm(ruler.width) - 0.2).toBeCloseTo(100, 1);
  const vertical = (await sheet.locator('[data-ruler="vertical"] line').first().boundingBox())!;
  expect(mm(vertical.height) - 0.2).toBeCloseTo(100, 1);
  const outline = (await sheet.locator('[data-outline]').first().boundingBox())!;
  expect(mm(outline.width)).toBeCloseTo(63.5, 0);
  expect(mm(outline.height)).toBeCloseTo(38.1, 0);
  const pdf = await page.pdf({ preferCSSPageSize: true });
  expect((pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) ?? []).length).toBe(1);
});
