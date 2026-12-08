export type KeypadKey =
  '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | ',' | 'backspace';

export const MONEY_MAX_LENGTH = 9; // "99999,99" fits; parseBRL enforces the real limit

const THOUSANDS = /^\d{1,3}(?:\.\d{3})+$/;

/**
 * Keeps only what can be part of an amount in reais, as the person types it.
 *
 * - "12,50" stays. A second comma and a third decimal are ignored.
 * - A dot is ambiguous until more is typed: "1.5" may become "1.50" (decimal,
 *   numeric keypads on a US layout) or "1.500" (thousands). So one dot followed
 *   by up to two digits is kept as typed (parseBRL reads it as decimal and the
 *   field shows a comma on blur); with three digits or more after it, or once a
 *   comma follows a well-formed "1.234", the dots were thousands separators and
 *   are removed. "1.234,56" therefore ends as "1234,56", never as "1,23".
 */
export function sanitizeMoneyText(text: string): string {
  const kept = [...text]
    .filter((char) => (char >= '0' && char <= '9') || char === ',' || char === '.')
    .join('');
  const commaAt = kept.indexOf(',');
  let result: string;
  if (commaAt >= 0) {
    const before = kept.slice(0, commaAt);
    if (before.includes('.') && !THOUSANDS.test(before)) {
      // "7.5," : the dot already is the decimal separator; a second separator is ignored.
      return sanitizeMoneyText(kept.replaceAll(',', ''));
    }
    const integer = before.replaceAll('.', '');
    const decimals = kept
      .slice(commaAt + 1)
      .replace(/[.,]/g, '')
      .slice(0, 2);
    result = `${integer === '' ? '0' : integer},${decimals}`;
  } else {
    const parts = kept.split('.');
    if (parts.length === 2 && (parts[1] ?? '').length <= 2) {
      result = `${parts[0] === '' ? '0' : parts[0]}.${parts[1]}`;
    } else {
      result = parts.join(''); // no dot, or dots used as thousands separators
    }
  }
  return result.slice(0, MONEY_MAX_LENGTH);
}

/** What the field shows when the person leaves it: the decimal dot becomes a comma. */
export function normalizeMoneyText(text: string): string {
  return sanitizeMoneyText(text).replace('.', ',');
}

/** What a tap on the on-screen keypad does to the text of a money field. */
export function applyKeypadKey(text: string, key: KeypadKey): string {
  if (key === 'backspace') return text.slice(0, -1);
  return sanitizeMoneyText(text + key);
}
