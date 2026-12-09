// Makes the PDFs taken to the rehearsal (docs/kit-ensaio), and checks what can be checked
// without paper: number of pages, real size, and every barcode and QR code read back.
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { DEFAULT_CONTACTS, DEFAULT_TAG_SIZE } from '@charity-bazaar-pos/domain/sync';
import { expect, test, type Page } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';
import { STAGING } from '../e2e-staging/admin';
import { buildTag } from '../src/tagArt/buildTag';
import {
  buildCutSheetPdf,
  buildProofPdf,
  cutSpot,
  proofSpot,
  type TierArt,
} from '../src/tagArt/tagPdf';
import { drawPage, pageSizesMm, readCode128 } from '../src/test/readBarcodes';

const zxing = createRequire(import.meta.url)('@zxing/library') as typeof import('@zxing/library');
const here = import.meta.dirname;
const docs = path.join(here, '../../../docs');
const out = path.join(docs, 'kit-ensaio');
const read = (file: string) => readFileSync(path.join(here, file), 'utf8');
const image = (file: string) =>
  `data:image/png;base64,${readFileSync(path.join(docs, 'screenshots', 'todas', file)).toString('base64')}`;

const options = {
  font: new Uint8Array(readFileSync(path.join(here, '../src/assets/fonts/BebasNeue-Regular.ttf'))),
  generatedAt: new Date().toISOString(),
};
/** The official tiers (apps/api/migrations/0002), with the contacts the tag has from the start. */
const ARTS: TierArt[] = [500, 1000, 1500, 2000, 3000].map((priceCents, index) => {
  const tier = { code: `BZ00${index + 1}`, priceCents };
  const { widthMm, heightMm } = DEFAULT_TAG_SIZE;
  return {
    tier,
    art: buildTag(tier, {
      contacts: DEFAULT_CONTACTS,
      tagWidthMm: widthMm,
      tagHeightMm: heightMm,
    }),
  };
});
const CODES = ARTS.map(({ tier }) => tier.code);
const BARCODE = { x: 6.75, y: 43, width: 36.3, height: 10 };

function qrSvg(text: string): string {
  const matrix = new zxing.QRCodeWriter().encode(
    text,
    zxing.BarcodeFormat.QR_CODE,
    0,
    0,
    new Map(),
  );
  const size = matrix.getWidth();
  let squares = '';
  for (let y = 0; y < size; y += 1)
    for (let x = 0; x < size; x += 1) if (matrix.get(x, y)) squares += `M${x} ${y}h1v1h-1z`;
  return `<svg viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges"><path d="${squares}"/></svg>`;
}

async function printHtml(
  page: Page,
  file: string,
  values: Record<string, string>,
): Promise<Buffer> {
  let html = read(file).replace('/*KIT_CSS*/', read('kit.css'));
  for (const [key, value] of Object.entries(values)) html = html.replaceAll(`{{${key}}}`, value);
  expect(html, 'every blank of the sheet was filled in').not.toContain('{{');
  await page.setContent(html, { waitUntil: 'load' });
  return page.pdf({ preferCSSPageSize: true, printBackground: true });
}

function expectA4(pdf: Uint8Array, pages: number): void {
  const sizes = pageSizesMm(pdf);
  expect(sizes).toHaveLength(pages);
  for (const size of sizes) {
    expect(size.width).toBeCloseTo(210, 0);
    expect(size.height).toBeCloseTo(297, 0);
  }
}

test.beforeAll(() => {
  mkdirSync(out, { recursive: true });
});

test('checklist of the rehearsal: one sheet, front and back', async ({ page }) => {
  const mark = '<td class="mark"><span class="box"></span></td>';
  const pdf = await printHtml(page, 'checklist.html', {
    STAGING,
    COMPUTER_ROWS: [1, 2, 3].map((n) => `<tr><td>Caixa ${n}</td>${mark.repeat(8)}</tr>`).join(''),
    PROBLEM_ROWS: '<tr><td></td><td></td><td></td><td></td></tr>'.repeat(5),
  });
  expectA4(pdf, 2);
  writeFileSync(path.join(out, '1-checklist-do-ensaio.pdf'), pdf);
});

test('how to link a computer: one page, and the QR code opens the panel', async ({ page }) => {
  const pdf = await printHtml(page, 'ligar.html', {
    STAGING,
    QR: qrSvg(`${STAGING}/admin`),
    IMG_PAIR: image('1366x768/01-ligar-o-computador.png'),
  });
  expectA4(pdf, 1);
  const { width, height, pixels } = drawPage(pdf, 0, 200);
  const bitmap = new zxing.BinaryBitmap(
    new zxing.HybridBinarizer(new zxing.RGBLuminanceSource(pixels, width, height)),
  );
  expect(new zxing.QRCodeReader().decode(bitmap).getText()).toBe(`${STAGING}/admin`);
  writeFileSync(path.join(out, '2-como-ligar-o-computador.pdf'), pdf);
});

test('operator guide: the same file the e2e tests check', () => {
  const guide = path.join(docs, 'pt-BR', 'guia-do-operador.pdf');
  expectA4(readFileSync(guide), 1);
  copyFileSync(guide, path.join(out, '3-guia-do-operador.pdf'));
});

test('proof of the tags: the five prices on one sheet, in real size', async () => {
  const both = await PDFDocument.load(await buildProofPdf(ARTS, options));
  // The second page is for the print shop.
  both.removePage(1);
  const pdf = await both.save();
  expectA4(pdf, 1);
  const picture = drawPage(pdf, 0, 300);
  const codes = ARTS.map(({ art }, index) => {
    const { left, top } = proofSpot(index, art);
    return readCode128(picture, { ...BARCODE, x: left + BARCODE.x, y: top + BARCODE.y });
  });
  expect(codes).toEqual(CODES);
  writeFileSync(path.join(out, '4-prova-das-tags.pdf'), pdf);
});

test('tags to cut: two of each price, and the scanner reads all of them', async () => {
  const pdf = await buildCutSheetPdf(ARTS, options);
  const [size, ...others] = pageSizesMm(pdf);
  expect(others).toHaveLength(0);
  expect(size!.width).toBeCloseTo(297, 0);
  const picture = drawPage(pdf, 0, 203);
  const codes = Array.from({ length: 10 }, (_, index) => {
    const { left, top } = cutSpot(index, ARTS[0]!.art, ARTS.length);
    return readCode128(picture, { ...BARCODE, x: left + BARCODE.x, y: top + BARCODE.y });
  });
  expect(codes).toEqual([...CODES, ...CODES]);
  writeFileSync(path.join(out, '5-tags-para-recortar.pdf'), pdf);
});
