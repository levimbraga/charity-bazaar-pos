export type KeypadKey =
  '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | ',' | 'backspace';

export const MONEY_MAX_LENGTH = 9; // "9.999,99" fits; parseBRL enforces the real limit

/** Keeps only what can be part of an amount in reais: digits and one decimal comma with 2 places. */
export function sanitizeMoneyText(text: string): string {
  let result = '';
  let hasComma = false;
  let decimals = 0;
  for (const char of text.replaceAll('.', ',')) {
    if (char >= '0' && char <= '9') {
      if (hasComma) {
        if (decimals >= 2) continue;
        decimals++;
      }
      result += char;
    } else if (char === ',' && !hasComma) {
      hasComma = true;
      result += result === '' ? '0,' : ',';
    }
  }
  return result.slice(0, MONEY_MAX_LENGTH);
}

/** What a tap on the on-screen keypad does to the text of a money field. */
export function applyKeypadKey(text: string, key: KeypadKey): string {
  if (key === 'backspace') return text.slice(0, -1);
  return sanitizeMoneyText(text + key);
}
