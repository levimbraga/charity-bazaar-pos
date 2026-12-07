import { describe, expect, it } from 'vitest';
import { applyKeypadKey, sanitizeMoneyText } from './keypad';

describe('sanitizeMoneyText', () => {
  it('keeps digits and one decimal comma', () => {
    expect(sanitizeMoneyText('12,50')).toBe('12,50');
    expect(sanitizeMoneyText('12,5,0')).toBe('12,50');
  });

  it('turns a dot into the decimal comma', () => {
    expect(sanitizeMoneyText('7.5')).toBe('7,5');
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
