import { describe, expect, it } from 'vitest';
import { InvalidTemplateError } from './errors';
import {
  MAX_MODULE_MM,
  MIN_BAR_HEIGHT_MM,
  MIN_MODULE_MM,
  QUIET_ZONE_MODULES,
  code128ModuleCount,
  defaultTemplates,
  designLabel,
  fullSheetsLabelCount,
  labelsPerSheet,
  layoutLabels,
  paginateLabels,
  templateProblems,
  validateTemplate,
} from './labels';
import type { LabelTemplate } from './types';

const [a4x21, a4x24] = defaultTemplates() as [LabelTemplate, LabelTemplate];

describe.each(defaultTemplates())('default template "$name"', (template) => {
  const positions = layoutLabels(template);

  it('has columns x rows labels, numbered left to right, top to bottom', () => {
    expect(positions).toHaveLength(template.columns * template.rows);
    expect(positions.map((p) => p.number)).toEqual(positions.map((_, i) => i + 1));
    expect(positions[0]).toMatchObject({ row: 0, column: 0 });
    expect(positions[template.columns]).toMatchObject({ row: 1, column: 0 });
    expect(labelsPerSheet(template)).toBe(positions.length);
  });

  it('no label leaves the page', () => {
    for (const p of positions) {
      expect(p.xMm).toBeGreaterThanOrEqual(0);
      expect(p.yMm).toBeGreaterThanOrEqual(0);
      expect(p.xMm + p.widthMm).toBeLessThanOrEqual(template.pageWidthMm + 0.001);
      expect(p.yMm + p.heightMm).toBeLessThanOrEqual(template.pageHeightMm + 0.001);
    }
  });

  it('labels do not overlap', () => {
    for (const a of positions) {
      for (const b of positions) {
        if (a.number >= b.number) continue;
        const apartX = a.xMm + a.widthMm <= b.xMm + 0.001 || b.xMm + b.widthMm <= a.xMm + 0.001;
        const apartY = a.yMm + a.heightMm <= b.yMm + 0.001 || b.yMm + b.heightMm <= a.yMm + 0.001;
        expect(apartX || apartY).toBe(true);
      }
    }
  });

  it('is centred on the sheet', () => {
    const first = positions[0]!;
    const last = positions.at(-1)!;
    expect(first.xMm).toBeCloseTo(template.pageWidthMm - (last.xMm + last.widthMm), 2);
    expect(first.yMm).toBeCloseTo(template.pageHeightMm - (last.yMm + last.heightMm), 2);
  });

  it('fits a tier barcode within the print spec', () => {
    const modules = code128ModuleCount(5); // "BZ001": 5 symbols
    const design = designLabel(template, modules);
    expect(design.barcode.moduleMm).toBeGreaterThanOrEqual(MIN_MODULE_MM);
    expect(design.barcode.moduleMm).toBeLessThanOrEqual(MAX_MODULE_MM);
    expect(design.barcode.heightMm).toBeGreaterThanOrEqual(MIN_BAR_HEIGHT_MM);
    expect(design.barcode.quietMm).toBeCloseTo(QUIET_ZONE_MODULES * design.barcode.moduleMm, 3);
    expect(design.barcode.widthMm).toBeCloseTo(
      (modules + 2 * QUIET_ZONE_MODULES) * design.barcode.moduleMm,
      3,
    );
    expect(design.barcode.widthMm).toBeLessThanOrEqual(template.labelWidthMm - design.bandMm);
    expect(design.priceMm / template.labelHeightMm).toBeCloseTo(0.35, 2);
    const usedHeight =
      2 * design.paddingMm +
      design.storeNameMm +
      design.priceMm +
      design.barcode.heightMm +
      design.codeTextMm +
      3 * design.rowGapMm;
    expect(usedHeight).toBeLessThanOrEqual(template.labelHeightMm + 0.001);
  });
});

describe('layoutLabels', () => {
  it('positions of the 21-label sheet', () => {
    const p = layoutLabels(a4x21);
    expect(p[0]).toMatchObject({ xMm: 7.25, yMm: 15.15, widthMm: 63.5, heightMm: 38.1 });
    expect(p[1]).toMatchObject({ xMm: 73.25, yMm: 15.15 });
    expect(p[2]).toMatchObject({ xMm: 139.25 });
    expect(p[3]).toMatchObject({ xMm: 7.25, yMm: 53.25 });
    expect(p[20]).toMatchObject({ xMm: 139.25, yMm: 243.75 });
  });

  it('applies the printer offsets', () => {
    const p = layoutLabels({ ...a4x21, offsetXMm: 1.5, offsetYMm: -2 });
    expect(p[0]).toMatchObject({ xMm: 8.75, yMm: 13.15 });
  });

  it.each<[string, Partial<LabelTemplate>, RegExp]>([
    ['too wide', { labelWidthMm: 80 }, /largura da folha/],
    ['too tall', { rows: 8 }, /altura da folha/],
    ['offset pushes it off the page', { offsetXMm: -10 }, /largura da folha/],
    ['zero columns', { columns: 0 }, /colunas/],
    ['fractional rows', { rows: 2.5 }, /linhas/],
    ['zero label size', { labelHeightMm: 0 }, /tamanho da etiqueta/],
    ['negative gap', { gapXMm: -1 }, /negativos/],
    ['not a number', { marginTopMm: Number.NaN }, /Margem de cima/],
    ['no name', { name: '  ' }, /nome/],
    ['zero page', { pageWidthMm: 0 }, /tamanho da folha/],
  ])('rejects an impossible template: %s', (_name, change, message) => {
    const template = { ...a4x21, ...change };
    expect(templateProblems(template).join(' ')).toMatch(message);
    expect(() => validateTemplate(template)).toThrow(InvalidTemplateError);
    expect(() => layoutLabels(template)).toThrow(InvalidTemplateError);
  });

  it('valid templates have no problems', () => {
    expect(templateProblems(a4x21)).toEqual([]);
    expect(templateProblems(a4x24)).toEqual([]);
  });
});

describe('barcode geometry', () => {
  it('counts Code 128 modules: 11 per symbol + start + checksum + 13 for stop', () => {
    expect(code128ModuleCount(5)).toBe(90);
    expect(code128ModuleCount(1)).toBe(46);
  });

  it('uses the widest module allowed when there is room', () => {
    expect(designLabel(a4x21, 90).barcode).toMatchObject({
      moduleMm: 0.4,
      widthMm: 44,
      quietMm: 4,
    });
  });

  it('shrinks the module on narrower labels but never below 0.33 mm', () => {
    const narrow = designLabel({ labelWidthMm: 45, labelHeightMm: 38.1 }, 90);
    expect(narrow.barcode.moduleMm).toBeGreaterThanOrEqual(MIN_MODULE_MM);
    expect(narrow.barcode.moduleMm).toBeLessThan(MAX_MODULE_MM);
    expect(narrow.barcode.widthMm).toBeLessThanOrEqual(45 - narrow.bandMm - 2 * narrow.paddingMm);
  });

  it('refuses a label too narrow or too short for a readable barcode', () => {
    expect(() => designLabel({ labelWidthMm: 38, labelHeightMm: 38.1 }, 90)).toThrow(
      /estreita demais/,
    );
    expect(() => designLabel({ labelWidthMm: 63.5, labelHeightMm: 25 }, 90)).toThrow(
      /baixa demais/,
    );
    try {
      designLabel({ labelWidthMm: 30, labelHeightMm: 20 }, 90);
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(InvalidTemplateError);
      expect((error as InvalidTemplateError).problems).toHaveLength(2);
    }
  });

  it('hiding the store name leaves more room for the bars', () => {
    const template = { labelWidthMm: 63.5, labelHeightMm: 33 };
    expect(() => designLabel(template, 90, { showStoreName: true })).toThrow(/baixa demais/);
    const design = designLabel(template, 90, { showStoreName: false });
    expect(design.storeNameMm).toBe(0);
    expect(design.barcode.heightMm).toBeGreaterThanOrEqual(MIN_BAR_HEIGHT_MM);
  });
});

describe('paginateLabels', () => {
  it('fills pages in order and pads the last one with blanks', () => {
    const pages = paginateLabels([{ tierId: 'a', count: 5 }], 4);
    expect(pages).toEqual([
      ['a', 'a', 'a', 'a'],
      ['a', null, null, null],
    ]);
  });

  it('mixed queue keeps the order of the jobs', () => {
    const pages = paginateLabels(
      [
        { tierId: 'a', count: 3 },
        { tierId: 'b', count: 2 },
      ],
      6,
    );
    expect(pages).toEqual([['a', 'a', 'a', 'b', 'b', null]]);
  });

  it('"start at label N" leaves the first positions blank', () => {
    const pages = paginateLabels([{ tierId: 'a', count: 3 }], 4, 3);
    expect(pages).toEqual([
      [null, null, 'a', 'a'],
      ['a', null, null, null],
    ]);
    expect(paginateLabels([{ tierId: 'a', count: 1 }], 4, 99)[0]).toEqual([null, null, null, 'a']);
    expect(paginateLabels([{ tierId: 'a', count: 1 }], 4, 0)[0]).toEqual(['a', null, null, null]);
  });

  it('nothing to print', () => {
    expect(paginateLabels([], 21)).toEqual([]);
    expect(paginateLabels([{ tierId: 'a', count: 0 }], 21, 5)).toEqual([]);
    expect(() => paginateLabels([{ tierId: 'a', count: 1 }], 0)).toThrow(InvalidTemplateError);
  });

  it('full sheets count', () => {
    expect(fullSheetsLabelCount(1, 21)).toBe(21);
    expect(fullSheetsLabelCount(2, 21, 5)).toBe(38);
    expect(
      paginateLabels([{ tierId: 'a', count: fullSheetsLabelCount(2, 21, 5) }], 21, 5),
    ).toHaveLength(2);
  });
});
