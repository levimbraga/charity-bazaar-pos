// The back of the print-shop tag: price, barcode and contacts, in millimetres
// from the top left corner. The layout follows the tag the bazaar
// already uses (a local copy for reference stays in docs/referencia/, ignored by git).
// It is only geometry: the PDF file and the preview on the screen draw the same
// list of shapes, so what is approved on the screen is what is printed.
//
// The sums for "BZ010" on the current tag (49.8 x 84.9 mm):
//   Code 128 with 5 characters = 11 x (5 + 2) + 13 = 90 modules
//   + 10 modules of white on each side = 110 modules
//   110 x 0.33 mm = 36.3 mm, inside a frame of 38.8 mm (37.7 mm between the lines)
// The old frame (35 x 20 mm) held 0.30 mm modules and bars of about 6 mm under a
// price that can be read from a distance, so the frame grew to about 39 x 29 mm.
import { QUIET_ZONE_MODULES } from './labels';
import type { TagContacts } from './sync';
import {
  CAP_HEIGHT_EM,
  COMMA_DEPTH_EM,
  DOLLAR_DEPTH_EM,
  tagText,
  textWidthEm,
  unprintableCharacters,
} from './tagFont';
import { defaultTierLabel } from './tiers';
import type { Cents } from './types';

/** A print shop holds 0.25 mm; cheap readers are happier with more. */
export const TAG_MIN_MODULE_MM = 0.25;
export const TAG_MAX_MODULE_MM = 0.33;
export const TAG_MIN_BAR_HEIGHT_MM = 10;
/** No part of the barcode comes closer than this to the hole. */
export const TAG_MIN_HOLE_DISTANCE_MM = 5;

/** Colours read from the reference PDF. Black is pure black ink (see tagPdf.ts). */
export const TAG_COLORS = { navy: '#134377', sky: '#7fc1dd', guide: '#cf0f0f' } as const;
export type TagColor = keyof typeof TAG_COLORS | 'black';
export type TagIcon = 'whatsapp' | 'facebook' | 'instagram';

export type TagShape =
  | { kind: 'bar'; x: number; y: number; width: number; height: number }
  | {
      kind: 'frame';
      x: number;
      y: number;
      width: number;
      height: number;
      radius: number;
      line: number;
      color: TagColor;
    }
  /** `x` is the left end and `y` the baseline; `size` is the font size (1 em). */
  | { kind: 'text'; x: number; y: number; size: number; text: string; color: TagColor }
  | { kind: 'icon'; icon: TagIcon; x: number; y: number; size: number; color: TagColor };

/** Help for who cuts and drills; never printed on the tag. */
export interface TagGuides {
  hole: { x: number; y: number; radius: number };
  /** The dotted line of the current art: nothing important outside of it. */
  safe: { x: number; y: number; width: number; height: number };
}

export interface TagBarcode {
  moduleMm: number;
  /** Bars + both white margins. */
  x: number;
  y: number;
  width: number;
  height: number;
  quietMm: number;
}

export interface TagArt {
  widthMm: number;
  heightMm: number;
  shapes: TagShape[];
  guides: TagGuides;
  barcode: TagBarcode;
}

export interface TagSize {
  widthMm: number;
  heightMm: number;
}

export interface TagInput extends TagSize {
  priceCents: Cents;
  code: string;
  /** The encoded barcode: how many modules, and where each bar is. */
  modules: number;
  bars: readonly { start: number; width: number }[];
  contacts: TagContacts;
}

const round = (value: number) => Math.round(value * 1000) / 1000;
const fmt = (value: number) => String(Math.round(value * 10) / 10).replace('.', ',');

// Where things are on the current tag, as a share of its width or height.
const SAFE = { left: 3.3 / 49.8, top: 6.4 / 84.9, bottom: 76 / 84.9 };
const HOLE = { y: 14.9 / 84.9, radius: 1.9 };
const NOTICE_BASELINE = 27.6 / 84.9;
const NOTICE_CAP_MM = 2.9;
const FRAME = { top: 31 / 84.9, bottom: 60 / 84.9, inset: 2.2, line: 0.55, radius: 1.1 };
const CONTACT_CENTRES = [63.9 / 84.9, 68.6 / 84.9, 73.3 / 84.9] as const;
const PRICE_SHARE = 0.3;
/** White between the price, comma included, and the bars. */
const PRICE_CLEAR_MM = 0.6;
const CODE_CAP_MM = 2.1;
const ICON_MM = 3;
const CONTACT_GAP_MM = 1;

const NOTICE = 'NÃO EFETUAMOS TROCAS';

interface Frame {
  x: number;
  y: number;
  width: number;
  height: number;
}

function frameOf({ widthMm, heightMm }: TagSize): Frame {
  const left = widthMm * SAFE.left + FRAME.inset;
  return {
    x: left,
    y: heightMm * FRAME.top,
    width: widthMm - 2 * left,
    height: heightMm * (FRAME.bottom - FRAME.top),
  };
}

function barcodeOf(size: TagSize, modules: number): TagBarcode {
  const frame = frameOf(size);
  const total = modules + 2 * QUIET_ZONE_MODULES;
  const inside = frame.width - 2 * FRAME.line;
  // The tiny addition undoes the rounding error of the division (0.33 read as 0.3299…).
  const moduleMm = Math.min(TAG_MAX_MODULE_MM, Math.floor((inside / total) * 100 + 1e-9) / 100);
  const width = total * moduleMm;
  // Top to bottom: line, gap, price, gap, bars, gap, code, gap, line.
  const top = FRAME.line + 1.3 + frame.height * PRICE_SHARE + 1.3;
  const bottom = 0.8 + CODE_CAP_MM + 1.2 + FRAME.line;
  return {
    moduleMm,
    x: frame.x + (frame.width - width) / 2,
    y: frame.y + top,
    width,
    height: frame.height - top - bottom,
    quietMm: QUIET_ZONE_MODULES * moduleMm,
  };
}

/** Why the art cannot be made with this size and these contacts; empty when it can. */
export function tagProblems(size: TagSize, modules: number, contacts: TagContacts): string[] {
  const problems: string[] = [];
  const barcode = barcodeOf(size, modules);
  if (barcode.moduleMm < TAG_MIN_MODULE_MM) {
    const needed =
      ((modules + 2 * QUIET_ZONE_MODULES) * TAG_MIN_MODULE_MM + 2 * (FRAME.line + FRAME.inset)) /
      (1 - 2 * SAFE.left);
    problems.push(
      `A tag é estreita demais para o código de barras: precisa de pelo menos ${fmt(Math.ceil(needed * 10) / 10)} mm de largura.`,
    );
  }
  if (barcode.height < TAG_MIN_BAR_HEIGHT_MM) {
    const fixed = 2 * FRAME.line + 1.3 + 1.3 + 0.8 + CODE_CAP_MM + 1.2;
    const needed =
      (TAG_MIN_BAR_HEIGHT_MM + fixed) / ((1 - PRICE_SHARE) * (FRAME.bottom - FRAME.top));
    problems.push(
      `A tag é baixa demais para o código de barras: precisa de pelo menos ${fmt(Math.ceil(needed * 10) / 10)} mm de altura.`,
    );
  }
  const names = { whatsapp: 'WhatsApp', facebook: 'Facebook', instagram: 'Instagram' } as const;
  for (const key of ['whatsapp', 'facebook', 'instagram'] as const) {
    const strange = unprintableCharacters(tagText(contacts[key]));
    if (strange.length > 0) {
      problems.push(
        `O contato do ${names[key]} tem símbolo que a letra da tag não tem: ${strange.join(' ')}`,
      );
    }
  }
  return problems;
}

/** Font size for capitals of this height, or smaller so that the text fits the width. */
function fitted(text: string, capMm: number, maxWidth: number): number {
  return Math.min(capMm / CAP_HEIGHT_EM, maxWidth / textWidthEm(text));
}

/** Splits a long name in two lines of similar width, at a space. */
function inTwoLines(text: string): string[] {
  const words = text.split(' ');
  let best: { lines: string[]; width: number } | null = null;
  for (let cut = 1; cut < words.length; cut += 1) {
    const lines = [words.slice(0, cut).join(' '), words.slice(cut).join(' ')];
    const width = Math.max(...lines.map(textWidthEm));
    if (!best || width < best.width) best = { lines, width };
  }
  return best ? best.lines : [text];
}

function contactShapes(icon: TagIcon, raw: string, centre: number, size: TagSize): TagShape[] {
  const text = tagText(raw);
  if (text === '') return [];
  const left = size.widthMm * SAFE.left + FRAME.inset;
  const textX = left + ICON_MM + CONTACT_GAP_MM;
  const maxWidth = size.widthMm - left - textX;
  const cap = icon === 'whatsapp' ? 2.1 : 1.6;
  const shapes: TagShape[] = [
    { kind: 'icon', icon, x: left, y: centre - ICON_MM / 2, size: ICON_MM, color: 'sky' },
  ];
  // A name that would cross the tag goes in two lines, like the Facebook name today.
  const lines =
    (cap / CAP_HEIGHT_EM) * textWidthEm(text) > maxWidth * 0.7 ? inTwoLines(text) : [text];
  const lineHeight = cap + 0.65;
  const fontSize = Math.min(...lines.map((line) => fitted(line, cap, maxWidth)));
  lines.forEach((line, index) => {
    const lineCentre = centre + (index - (lines.length - 1) / 2) * lineHeight;
    shapes.push({
      kind: 'text',
      x: textX,
      y: lineCentre + (fontSize * CAP_HEIGHT_EM) / 2,
      size: fontSize,
      text: line,
      color: 'navy',
    });
  });
  return shapes;
}

/** The art of one price. Call `tagProblems` first: this one throws when it cannot be printed. */
export function designTag(input: TagInput): TagArt {
  const { widthMm, heightMm, contacts } = input;
  const problems = tagProblems(input, input.modules, contacts);
  if (problems.length > 0) throw new RangeError(problems.join(' '));

  const frame = frameOf(input);
  const barcode = barcodeOf(input, input.modules);
  const centred = (text: string, capMm: number, baseline: number, color: TagColor): TagShape => {
    const size = fitted(text, capMm, barcode.width);
    return {
      kind: 'text',
      x: (widthMm - size * textWidthEm(text)) / 2,
      y: baseline,
      size,
      text,
      color,
    };
  };

  // The comma of "R$ 7,50" goes below the line of the numbers: it must not touch the bars.
  const price = tagText(defaultTierLabel(input.priceCents));
  const priceTop = frame.y + FRAME.line + 1.3;
  const depth = price.includes(',') ? COMMA_DEPTH_EM : DOLLAR_DEPTH_EM;
  const priceEm = Math.min(
    (frame.height * PRICE_SHARE) / CAP_HEIGHT_EM,
    (barcode.y - PRICE_CLEAR_MM - priceTop) / (CAP_HEIGHT_EM + depth),
  );
  const priceCap = priceEm * CAP_HEIGHT_EM;
  const priceBottom = priceTop + priceCap;
  const barsLeft = barcode.x + barcode.quietMm;
  const shapes: TagShape[] = [
    centred(NOTICE, NOTICE_CAP_MM, heightMm * NOTICE_BASELINE, 'navy'),
    {
      kind: 'frame',
      // The line is drawn centred on the path: half of it goes to each side.
      x: frame.x + FRAME.line / 2,
      y: frame.y + FRAME.line / 2,
      width: frame.width - FRAME.line,
      height: frame.height - FRAME.line,
      radius: FRAME.radius,
      line: FRAME.line,
      color: 'navy',
    },
    centred(price, priceCap, priceBottom, 'navy'),
    ...input.bars.map((bar): TagShape => ({
      kind: 'bar',
      x: barsLeft + bar.start * barcode.moduleMm,
      y: barcode.y,
      width: bar.width * barcode.moduleMm,
      height: barcode.height,
    })),
    centred(input.code, CODE_CAP_MM, barcode.y + barcode.height + 0.8 + CODE_CAP_MM, 'black'),
    ...contactShapes('whatsapp', contacts.whatsapp, heightMm * CONTACT_CENTRES[0], input),
    ...contactShapes('facebook', contacts.facebook, heightMm * CONTACT_CENTRES[1], input),
    ...contactShapes('instagram', contacts.instagram, heightMm * CONTACT_CENTRES[2], input),
  ];

  const safeLeft = widthMm * SAFE.left;
  const safeTop = heightMm * SAFE.top;
  return {
    widthMm,
    heightMm,
    shapes: shapes.map(
      (shape) =>
        Object.fromEntries(
          Object.entries(shape).map(([key, value]) => [
            key,
            typeof value === 'number' ? round(value) : value,
          ]),
        ) as unknown as TagShape,
    ),
    guides: {
      hole: { x: round(widthMm / 2), y: round(heightMm * HOLE.y), radius: HOLE.radius },
      safe: {
        x: round(safeLeft),
        y: round(safeTop),
        width: round(widthMm - 2 * safeLeft),
        height: round(heightMm * SAFE.bottom - safeTop),
      },
    },
    barcode: {
      moduleMm: barcode.moduleMm,
      x: round(barcode.x),
      y: round(barcode.y),
      width: round(barcode.width),
      height: round(barcode.height),
      quietMm: round(barcode.quietMm),
    },
  };
}
