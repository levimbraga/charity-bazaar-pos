// Measures of Bebas Neue, the font of the print-shop tag (the same one of the
// current tag). Having them here lets the layout be computed, tested and
// previewed without opening the font file. A test compares them with the file.

/** Height of a capital letter, in em. */
export const CAP_HEIGHT_EM = 0.7;
/** Height of an accent over a capital (Ã, Ó), from the baseline, in em. */
export const ACCENT_HEIGHT_EM = 0.9;
/** How far the signs of a price go below the baseline, in em. */
export const COMMA_DEPTH_EM = 0.12;
export const DOLLAR_DEPTH_EM = 0.055;

// Advance widths in thousandths of an em. The font has capitals only.
const WIDTHS: Readonly<Record<string, number>> = {
  ' ': 160,
  '!': 210,
  '"': 336,
  '#': 412,
  $: 400,
  '%': 589,
  '&': 417,
  "'": 188,
  '(': 276,
  ')': 276,
  '*': 422,
  '+': 400,
  ',': 188,
  '-': 270,
  '.': 188,
  '/': 389,
  ':': 188,
  ';': 188,
  '=': 400,
  '?': 363,
  '@': 696,
  _: 300,
  ...Object.fromEntries([...'0123456789'].map((digit) => [digit, 400])),
  A: 401,
  B: 404,
  C: 383,
  D: 406,
  E: 363,
  F: 344,
  G: 391,
  H: 420,
  I: 192,
  J: 265,
  K: 414,
  L: 344,
  M: 538,
  N: 427,
  O: 400,
  P: 386,
  Q: 400,
  R: 403,
  S: 372,
  T: 364,
  U: 402,
  V: 382,
  W: 557,
  X: 406,
  Y: 394,
  Z: 362,
  ...Object.fromEntries([...'ÀÁÂÃÄ'].map((letter) => [letter, 401])),
  ...Object.fromEntries([...'ÈÉÊË'].map((letter) => [letter, 363])),
  ...Object.fromEntries([...'ÌÍÎÏ'].map((letter) => [letter, 192])),
  ...Object.fromEntries([...'ÒÓÔÕÖ'].map((letter) => [letter, 400])),
  ...Object.fromEntries([...'ÙÚÛÜ'].map((letter) => [letter, 402])),
  Ç: 383,
  Ñ: 427,
  º: 282,
  ª: 280,
  '·': 188,
};

export const TAG_FONT_CHARACTERS: readonly string[] = Object.keys(WIDTHS);

/** The text as the tag prints it: capitals, plain spaces. */
export function tagText(text: string): string {
  return text.normalize('NFC').replace(/\s+/g, ' ').trim().toUpperCase();
}

/** Characters of the (already prepared) text that the font cannot print. */
export function unprintableCharacters(text: string): string[] {
  return [...new Set([...text].filter((character) => WIDTHS[character] === undefined))];
}

/** Width of the text at 1 em (unknown characters count as a wide letter). */
export function textWidthEm(text: string): number {
  return [...text].reduce((sum, character) => sum + (WIDTHS[character] ?? 600), 0) / 1000;
}
