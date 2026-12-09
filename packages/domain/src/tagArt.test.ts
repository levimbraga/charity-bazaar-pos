import { describe, expect, it } from 'vitest';
import {
  TAG_MAX_MODULE_MM,
  TAG_MIN_BAR_HEIGHT_MM,
  TAG_MIN_HOLE_DISTANCE_MM,
  TAG_MIN_MODULE_MM,
  designTag,
  tagProblems,
  type TagInput,
  type TagShape,
} from './tagArt';
import {
  CAP_HEIGHT_EM,
  COMMA_DEPTH_EM,
  DOLLAR_DEPTH_EM,
  tagText,
  textWidthEm,
  unprintableCharacters,
} from './tagFont';

const CONTACTS = {
  whatsapp: '(11) 90000-0000',
  // Long enough to need two lines, like the real name of the bazaar's page.
  facebook: 'Bazar Beneficente da Cidade de Exemplo',
  instagram: 'seu.bazar',
};
// 90 modules, the length of a Code 128 with 5 characters.
const BARS = [
  { start: 0, width: 2 },
  { start: 40, width: 3 },
  { start: 88, width: 2 },
];
const input = (overrides: Partial<TagInput> = {}): TagInput => ({
  widthMm: 49.8,
  heightMm: 84.9,
  priceCents: 1000,
  code: 'BZ002',
  modules: 90,
  bars: BARS,
  contacts: CONTACTS,
  ...overrides,
});
const texts = (shapes: TagShape[]) =>
  shapes.filter((shape) => shape.kind === 'text').map((shape) => shape.text);
const frameOf = (shapes: TagShape[]) => {
  const frame = shapes.find((shape) => shape.kind === 'frame');
  if (!frame) throw new Error('no frame');
  return frame;
};

describe('designTag on the current tag', () => {
  const art = designTag(input());

  it('has everything the current tag has, plus the price and the code', () => {
    expect(texts(art.shapes)).toEqual([
      'NÃO EFETUAMOS TROCAS',
      'R$ 10',
      'BZ002',
      '(11) 90000-0000',
      'BAZAR BENEFICENTE',
      'DA CIDADE DE EXEMPLO',
      'SEU.BAZAR',
    ]);
    expect(art.shapes.filter((shape) => shape.kind === 'icon').map((shape) => shape.icon)).toEqual([
      'whatsapp',
      'facebook',
      'instagram',
    ]);
  });

  it('prints the barcode within the numbers a print shop and a cheap reader need', () => {
    const { barcode } = art;
    expect(barcode.moduleMm).toBe(0.33);
    expect(barcode.width).toBeCloseTo(110 * 0.33, 3);
    expect(barcode.quietMm).toBeGreaterThanOrEqual(10 * barcode.moduleMm - 0.001);
    expect(barcode.height).toBeGreaterThanOrEqual(TAG_MIN_BAR_HEIGHT_MM);
  });

  it('keeps the bars and their white margins inside the frame, centred', () => {
    const frame = frameOf(art.shapes);
    const { barcode } = art;
    expect(barcode.x).toBeGreaterThanOrEqual(frame.x + frame.line / 2);
    expect(barcode.x + barcode.width).toBeLessThanOrEqual(frame.x + frame.width - frame.line / 2);
    expect(barcode.x + barcode.width / 2).toBeCloseTo(49.8 / 2, 2);
    expect(barcode.y + barcode.height).toBeLessThan(frame.y + frame.height);
    const bars = art.shapes.filter((shape) => shape.kind === 'bar');
    expect(bars).toHaveLength(BARS.length);
    expect(bars[0]!.x).toBeCloseTo(barcode.x + barcode.quietMm, 2);
    const last = bars.at(-1)!;
    expect(last.x + last.width).toBeCloseTo(barcode.x + barcode.width - barcode.quietMm, 2);
  });

  it.each([500, 1000, 750, 12_590, 99_950])(
    'leaves white between the price (%i cents) and the bars, comma included',
    (priceCents) => {
      const art = designTag(input({ priceCents }));
      const price = art.shapes.find(
        (shape) => shape.kind === 'text' && shape.text.startsWith('R$'),
      );
      if (price?.kind !== 'text') throw new Error('no price');
      const depth = price.text.includes(',') ? COMMA_DEPTH_EM : DOLLAR_DEPTH_EM;
      expect(price.y + price.size * depth).toBeLessThanOrEqual(art.barcode.y - 0.599);
    },
  );

  it('keeps the barcode far from the hole', () => {
    const { hole } = art.guides;
    expect(art.barcode.y - (hole.y + hole.radius)).toBeGreaterThan(TAG_MIN_HOLE_DISTANCE_MM);
  });
});

/** Everything drawn stays inside the dotted line of the current art. */
function expectInsideSafeArea(art: ReturnType<typeof designTag>) {
  const { safe } = art.guides;
  for (const shape of art.shapes) {
    const box =
      shape.kind === 'text'
        ? {
            left: shape.x,
            right: shape.x + shape.size * textWidthEm(shape.text),
            top: shape.y - shape.size * CAP_HEIGHT_EM,
            bottom: shape.y,
          }
        : {
            left: shape.x,
            right: shape.x + (shape.kind === 'icon' ? shape.size : shape.width),
            top: shape.y,
            bottom: shape.y + (shape.kind === 'icon' ? shape.size : shape.height),
          };
    expect(box.left).toBeGreaterThanOrEqual(safe.x - 0.01);
    expect(box.right).toBeLessThanOrEqual(safe.x + safe.width + 0.01);
    expect(box.top).toBeGreaterThanOrEqual(safe.y - 0.01);
    expect(box.bottom).toBeLessThanOrEqual(safe.y + safe.height + 0.01);
  }
}

describe('designTag with other prices, sizes and contacts', () => {
  it.each([
    [500, 'R$ 5'],
    [750, 'R$ 7,50'],
    [99_999, 'R$ 999,99'],
  ])('fits the price %i', (priceCents, text) => {
    const art = designTag(input({ priceCents }));
    expect(texts(art.shapes)).toContain(text);
    expectInsideSafeArea(art);
  });

  it.each([
    [45, 80],
    [55, 90],
    [90, 150],
    [120, 200],
  ])('works on a tag of %i x %i mm', (widthMm, heightMm) => {
    const art = designTag(input({ widthMm, heightMm }));
    expect(art.barcode.moduleMm).toBeGreaterThanOrEqual(TAG_MIN_MODULE_MM);
    expect(art.barcode.moduleMm).toBeLessThanOrEqual(TAG_MAX_MODULE_MM);
    expect(art.barcode.height).toBeGreaterThanOrEqual(TAG_MIN_BAR_HEIGHT_MM);
    expectInsideSafeArea(art);
  });

  it('shrinks long contacts and leaves out empty ones', () => {
    const long = designTag(
      input({
        contacts: { whatsapp: '', facebook: 'M'.repeat(60), instagram: 'casa '.repeat(11) },
      }),
    );
    expectInsideSafeArea(long);
    expect(long.shapes.filter((shape) => shape.kind === 'icon')).toHaveLength(2);
  });
});

describe('tagProblems', () => {
  it('says the size the tag needs, and that size works', () => {
    const narrow = tagProblems({ widthMm: 35, heightMm: 84.9 }, 90, CONTACTS);
    expect(narrow).toEqual([expect.stringMatching(/estreita demais.* ([\d,]+) mm de largura/)]);
    const low = tagProblems({ widthMm: 49.8, heightMm: 60 }, 90, CONTACTS);
    expect(low).toEqual([expect.stringMatching(/baixa demais.* ([\d,]+) mm de altura/)]);

    const millimetres = (text: string) =>
      Number(/de pelo menos ([\d,]+) mm/.exec(text)![1]!.replace(',', '.'));
    expect(tagProblems({ widthMm: millimetres(narrow[0]!), heightMm: 84.9 }, 90, CONTACTS)).toEqual(
      [],
    );
    expect(tagProblems({ widthMm: 49.8, heightMm: millimetres(low[0]!) }, 90, CONTACTS)).toEqual(
      [],
    );
    expect(() => designTag(input({ widthMm: 35 }))).toThrow(RangeError);
  });

  it('points at a contact the font cannot print', () => {
    expect(
      tagProblems({ widthMm: 49.8, heightMm: 84.9 }, 90, { ...CONTACTS, facebook: 'Bazar 💙' }),
    ).toEqual(['O contato do Facebook tem símbolo que a letra da tag não tem: 💙']);
  });
});

describe('the text of the tag', () => {
  it('is in capitals, with accents and single spaces', () => {
    expect(tagText('  Transito\u0301ria \u00a0de Jundiaí ')).toBe('TRANSITÓRIA DE JUNDIAÍ');
    expect(unprintableCharacters(tagText('ação, coração: 10% (já)'))).toEqual([]);
  });
});
