import { describe, expect, it } from 'vitest';
import { parseBRL } from '@charity-bazaar-pos/domain/money';
import { applyKeypadKey, normalizeMoneyText, sanitizeMoneyText } from './keypad';

describe('sanitizeMoneyText', () => {
  it('keeps digits and one decimal comma', () => {
    expect(sanitizeMoneyText('12,50')).toBe('12,50');
    expect(sanitizeMoneyText('12,5,0')).toBe('12,50');
  });

  it('keeps a decimal dot while typing and shows a comma afterwards', () => {
    expect(sanitizeMoneyText('7.5')).toBe('7.5');
    expect(sanitizeMoneyText('7.50')).toBe('7.50');
    expect(normalizeMoneyText('7.5')).toBe('7,5');
    expect(normalizeMoneyText('12,5')).toBe('12,5');
    expect(parseBRL('7.5')).toBe(750);
  });

  // Review finding: "1.234,56" used to end as "1,23" (R$ 1,23).
  it('reads dots as thousands separators, typed one key at a time', () => {
    const typed = (keys: string) =>
      [...keys].reduce((text, key) => sanitizeMoneyText(text + key), '');
    expect(typed('1.234,56')).toBe('1234,56');
    expect(parseBRL(typed('1.234,56'))).toBe(123_456);
    expect(typed('1.250')).toBe('1250');
    expect(parseBRL(typed('1.250'))).toBe(125_000);
    expect(typed('1.250,00')).toBe('1250,00');
    expect(typed('12.345,6')).toBe('12345,6');
  });

  it('reads pasted amounts the same way', () => {
    expect(sanitizeMoneyText('R$ 1.500,00')).toBe('1500,00');
    expect(sanitizeMoneyText('1.234,56')).toBe('1234,56');
    expect(sanitizeMoneyText('1.234.567')).toBe('1234567');
  });

  it('ignores a comma after a decimal dot', () => {
    expect(sanitizeMoneyText('7.5,')).toBe('7.5');
    expect(sanitizeMoneyText('.5')).toBe('0.5');
  });

  it('drops letters, spaces and symbols (a barcode never becomes an amount)', () => {
    expect(sanitizeMoneyText('BZ003')).toBe('003');
    expect(sanitizeMoneyText('R$ 10')).toBe('10');
    expect(sanitizeMoneyText('-5')).toBe('5');
  });

  it('allows at most two decimal places', () => {
    expect(sanitizeMoneyText('1,999')).toBe('1,99');
  });

  it('starts with a zero when the comma comes first', () => {
    expect(sanitizeMoneyText(',5')).toBe('0,5');
  });

  it('limits the length', () => {
    expect(sanitizeMoneyText('12345678901234')).toHaveLength(9);
  });
});

describe('applyKeypadKey', () => {
  it('appends digits and the comma', () => {
    let text = '';
    for (const key of ['1', '2', ',', '5'] as const) text = applyKeypadKey(text, key);
    expect(text).toBe('12,5');
  });

  it('ignores a second comma and a third decimal', () => {
    expect(applyKeypadKey('1,5', ',')).toBe('1,5');
    expect(applyKeypadKey('1,55', '9')).toBe('1,55');
  });

  it('erases the last character', () => {
    expect(applyKeypadKey('12,5', 'backspace')).toBe('12,');
    expect(applyKeypadKey('', 'backspace')).toBe('');
  });
});
