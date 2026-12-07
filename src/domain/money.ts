import { InvalidAmountError } from './errors';
import type { Cents } from './types';

/** Largest amount a person may type in a single field: R$ 9.999,99. */
export const MAX_INPUT_CENTS: Cents = 999_999;
/** The whole drawer (opening float, counted cash at closing) may hold more: R$ 99.999,99. */
export const MAX_DRAWER_CENTS: Cents = 9_999_999;

export function isCents(value: unknown): value is Cents {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

export function assertCents(value: unknown, what = 'value'): asserts value is Cents {
  if (!isCents(value)) throw new InvalidAmountError(`${what} must be an integer >= 0`);
}

/** Sum that refuses anything that is not a non-negative integer number of cents. */
export function sumCents(values: readonly Cents[]): Cents {
  let total = 0;
  for (const value of values) {
    assertCents(value);
    total += value;
  }
  assertCents(total, 'sum');
  return total;
}

const brlFormatter = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const decimalFormatter = new Intl.NumberFormat('pt-BR', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
  useGrouping: false,
});

/** `1000` -> `"R$ 10,00"`. Note: Intl puts a non-breaking space after "R$". */
export function formatBRL(cents: Cents): string {
  return brlFormatter.format(cents / 100);
}

/** `1000` -> `"10,00"` (no symbol, no thousands separator). Used in CSV and inputs. */
export function formatDecimal(cents: Cents): string {
  return decimalFormatter.format(cents / 100);
}

export type ParseBRLResult =
  { ok: true; cents: Cents } | { ok: false; reason: 'empty' | 'invalid' | 'too_large' };

const DIGITS_ONLY = /^\d+$/;
// 15,5 | 15,50 | 1.500,00
const COMMA_DECIMAL = /^(\d{1,3}(?:\.\d{3})+|\d+),(\d{1,2})$/;
// 1.500 | 12.345.678 (dot as thousands separator)
const DOT_THOUSANDS = /^\d{1,3}(?:\.\d{3})+$/;
// 15.5 | 15.50 (dot as decimal: the only separator, with 1 or 2 digits after it)
const DOT_DECIMAL = /^(\d+)\.(\d{1,2})$/;

/**
 * Parses what a person typed, in **reais**: "15" -> 1500, "15,5" -> 1550,
 * "1.500,00" -> 150000. Returns the reason when it cannot be parsed.
 */
export function parseBRLDetailed(input: string, maxCents: Cents = MAX_INPUT_CENTS): ParseBRLResult {
  const text = input
    .replace(/\u00a0/g, ' ')
    .trim()
    .replace(/^R\$\s*/i, '')
    .trim();
  if (text === '') return { ok: false, reason: 'empty' };

  let reais: string;
  let decimals = '';
  let match: RegExpExecArray | null;
  if (DIGITS_ONLY.test(text)) {
    reais = text;
  } else if ((match = COMMA_DECIMAL.exec(text))) {
    reais = (match[1] ?? '').replaceAll('.', '');
    decimals = match[2] ?? '';
  } else if (DOT_THOUSANDS.test(text)) {
    reais = text.replaceAll('.', '');
  } else if ((match = DOT_DECIMAL.exec(text))) {
    reais = match[1] ?? '';
    decimals = match[2] ?? '';
  } else {
    return { ok: false, reason: 'invalid' };
  }

  // Integer arithmetic only. Long digit strings are "too large" without overflow risk.
  const significant = reais.replace(/^0+(?=\d)/, '');
  if (significant.length > 7) return { ok: false, reason: 'too_large' };
  const cents = Number(significant) * 100 + Number(decimals.padEnd(2, '0'));
  if (cents > maxCents) return { ok: false, reason: 'too_large' };
  return { ok: true, cents };
}

export function parseBRL(input: string): Cents | null {
  const result = parseBRLDetailed(input);
  return result.ok ? result.cents : null;
}
