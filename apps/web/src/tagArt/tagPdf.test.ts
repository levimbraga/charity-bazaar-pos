// The files for the print shop: right size, vector, and the barcode reads back
// from a picture of the page.
import { readFileSync } from 'node:fs';
import fontkit from '@pdf-lib/fontkit';
import {
  CAP_HEIGHT_EM,
  COMMA_DEPTH_EM,
  DOLLAR_DEPTH_EM,
  TAG_FONT_CHARACTERS,
  textWidthEm,
} from '@charity-bazaar-pos/domain/tagFont';
import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { drawPage, pageSizesMm, readCode128 } from '../test/readBarcodes';
import { buildTag, settingsProblems, type TagArtSettings } from './buildTag';
import {
  buildArtPdf,
  buildCutSheetPdf,
  buildProofPdf,
  cutSpot,
  proofGrid,
  proofSpot,
  type TierArt,
} from './tagPdf';

const font = new Uint8Array(
  readFileSync(new URL('../assets/fonts/BebasNeue-Regular.ttf', import.meta.url)),
);
const settings: TagArtSettings = {
  contacts: {
    whatsapp: '(11) 90000-0000',
    facebook: 'Seu Bazar',
    instagram: 'seu.bazar',
  },
  tagWidthMm: 49.8,
  tagHeightMm: 84.9,
};
const generatedAt = '2026-12-15T16:00:00.000Z';
const TIERS = [
  { code: 'BZ001', priceCents: 500 },
  { code: 'BZ002', priceCents: 1000 },
  { code: 'BZ003', priceCents: 1500 },
  { code: 'BZ004', priceCents: 2000 },
  { code: 'BZ005', priceCents: 3000 },
  { code: 'BZ987', priceCents: 99_950 },
];
const arts = (tiers = TIERS, used = settings): TierArt[] =>
  tiers.map((tier) => ({ tier, art: buildTag(tier, used) }));

describe('the font', () => {
  it('has the measures the layout was computed with', () => {
    const file = fontkit.create(font) as unknown as {
      unitsPerEm: number;
      capHeight: number;
      hasGlyphForCodePoint(code: number): boolean;
      glyphForCodePoint(code: number): { advanceWidth: number; bbox: { minY: number } };
    };
    expect(file.capHeight / file.unitsPerEm).toBe(CAP_HEIGHT_EM);
    const depthOf = (character: string) =>
      -file.glyphForCodePoint(character.codePointAt(0)!).bbox.minY / file.unitsPerEm;
    expect(depthOf(',')).toBe(COMMA_DEPTH_EM);
    expect(depthOf('$')).toBe(DOLLAR_DEPTH_EM);
    for (const character of TAG_FONT_CHARACTERS) {
      const code = character.codePointAt(0)!;
      expect(file.hasGlyphForCodePoint(code), character).toBe(true);
      expect(file.glyphForCodePoint(code).advanceWidth / file.unitsPerEm, character).toBeCloseTo(
        textWidthEm(character),
        6,
      );
    }
  });
});

describe('the art for the print shop', () => {
  it('has one page per price, in the real size, and nothing is a picture', async () => {
    const pdf = await buildArtPdf(arts(), { font, generatedAt, guides: true });
    const doc = await PDFDocument.load(pdf, { updateMetadata: false });
    expect(doc.getPageCount()).toBe(TIERS.length);
    for (const page of doc.getPages()) {
      // 49.8 mm = 141.17 pt, 84.9 mm = 240.66 pt (the reference file: 141.12 x 240.75).
      expect(page.getWidth()).toBeCloseTo(141.165, 2);
      expect(page.getHeight()).toBeCloseTo(240.661, 2);
      expect(page.getTrimBox()).toEqual(page.getMediaBox());
    }
    for (const [, object] of doc.context.enumerateIndirectObjects()) {
      expect(String(object).slice(0, 400)).not.toContain('/Subtype /Image');
    }
  });

  // 300 dpi is a common office printer; 203 dpi a poor one.
  it.each([600, 300, 203])('every barcode reads back at %i dpi', async (dpi) => {
    const list = arts();
    const pdf = await buildArtPdf(list, { font, generatedAt, guides: true });
    list.forEach(({ tier, art }, index) => {
      const picture = drawPage(pdf, index, dpi);
      expect(readCode128(picture, art.barcode), `${tier.code} at ${dpi} dpi`).toBe(tier.code);
    });
  });

  it('reads back on the smallest tag the settings accept', async () => {
    const small = { ...settings, tagWidthMm: 38.1, tagHeightMm: 80 };
    expect(settingsProblems(small)).toEqual([]);
    const list = arts(TIERS.slice(0, 1), small);
    expect(list[0]!.art.barcode.moduleMm).toBe(0.25);
    const pdf = await buildArtPdf(list, { font, generatedAt, guides: false });
    expect(readCode128(drawPage(pdf, 0, 600), list[0]!.art.barcode)).toBe('BZ001');
  });

  it('has the guides in a layer that is not printed, only when asked', async () => {
    const layerOf = async (guides: boolean) => {
      const pdf = await buildArtPdf(arts(TIERS.slice(0, 1)), { font, generatedAt, guides });
      const doc = await PDFDocument.load(pdf, { updateMetadata: false });
      return [...doc.context.enumerateIndirectObjects()].some(([, object]) =>
        /\/Type \/OCG[\s\S]*\/PrintState \/OFF/.test(String(object)),
      );
    };
    expect(await layerOf(true)).toBe(true);
    expect(await layerOf(false)).toBe(false);
  });
});

describe('the proof and the instructions', () => {
  it('are A4 pages with every tag in real size, readable from the proof', async () => {
    const list = arts();
    expect(proofGrid(49.8, 84.9)).toEqual({ columns: 3, rows: 2 });
    const pdf = await buildProofPdf(list, { font, generatedAt });
    const sizes = pageSizesMm(pdf);
    expect(sizes).toHaveLength(2);
    for (const size of sizes) {
      expect(size.width).toBeCloseTo(210, 0);
      expect(size.height).toBeCloseTo(297, 0);
    }
    const picture = drawPage(pdf, 0, 300);
    const read = list.map(({ art }, index) => {
      const { left, top } = proofSpot(index, art);
      return readCode128(picture, {
        ...art.barcode,
        x: left + art.barcode.x,
        y: top + art.barcode.y,
      });
    });
    expect(read).toEqual(TIERS.map((tier) => tier.code));
  });

  it('goes on to another page when the prices do not fit in one', async () => {
    const many = Array.from({ length: 13 }, (_, index) => ({
      code: `BZ${String(index + 1).padStart(3, '0')}`,
      priceCents: (index + 1) * 100,
    }));
    const pdf = await buildProofPdf(arts(many), { font, generatedAt });
    expect(pageSizesMm(pdf)).toHaveLength(4);
  });
});

describe('the sheet to cut', () => {
  it('has every price in each row, in real size, and every code reads back', async () => {
    const five = arts(TIERS.slice(0, 5));
    const pdf = await buildCutSheetPdf(five, { font, generatedAt });
    const [sheet, ...others] = pageSizesMm(pdf);
    expect(others).toHaveLength(0);
    expect(sheet!.width).toBeCloseTo(297, 0);
    expect(sheet!.height).toBeCloseTo(210, 0);
    // The last row ends on the sheet, with room for the ruler.
    const last = cutSpot(9, five[0]!.art, 5);
    expect(last.left + 49.8).toBeLessThan(297 - 8);
    expect(last.top + 84.9).toBeLessThan(210 - 10);
    // A home printer (300 dpi) and an old one (203 dpi).
    for (const dpi of [300, 203]) {
      const picture = drawPage(pdf, 0, dpi);
      const read = Array.from({ length: 10 }, (_, index) => {
        const { left, top } = cutSpot(index, five[0]!.art, 5);
        return readCode128(picture, { x: left + 6.75, y: top + 43, width: 36.3, height: 10 });
      });
      expect(read).toEqual([...five, ...five].map(({ tier }) => tier.code));
    }
  });

  it('refuses tags that do not fit instead of cutting them', async () => {
    await expect(buildCutSheetPdf(arts(), { font, generatedAt })).rejects.toThrow('do not fit');
  });
});
