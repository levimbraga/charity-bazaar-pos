import { describe, expect, it } from 'vitest';
import { InvalidAmountError } from './errors';
import {
  MAX_INPUT_CENTS,
  formatBRL,
  formatDecimal,
  isCents,
  parseBRL,
  parseBRLDetailed,
  sumCents,
} from './money';

const nbsp = (s: string) => s.replace(/\u00a0/g, ' ');

describe('formatBRL', () => {
  it.each([
    [0, 'R$ 0,00'],
    [1, 'R$ 0,01'],
    [99, 'R$ 0,99'],
    [100, 'R$ 1,00'],
    [1000, 'R$ 10,00'],
    [150000, 'R$ 1.500,00'],
    [999999, 'R$ 9.999,99'],
  ])('%i cents -> %s', (cents, expected) => {
    expect(nbsp(formatBRL(cents))).toBe(expected);
  });
});

describe('formatDecimal', () => {
  it('has no symbol and no thousands separator', () => {
    expect(formatDecimal(1000)).toBe('10,00');
    expect(formatDecimal(150000)).toBe('1500,00');
    expect(formatDecimal(5)).toBe('0,05');
  });
});

describe('parseBRL', () => {
  it.each([
    ['15', 1500],
    ['15,5', 1550],
    ['15,50', 1550],
    ['15.50', 1550],
    ['15.5', 1550],
    ['1.500', 150000],
    ['1.500,00', 150000],
    ['R$ 15,00', 1500],
    ['R$\u00a015,00', 1500],
    ['r$15', 1500],
    [' 15 ', 1500],
    ['0', 0],
    ['0,05', 5],
    ['007', 700],
    ['9999,99', 999999],
    ['9.999,99', 999999],
  ])('%j -> %i', (input, expected) => {
    expect(parseBRL(input)).toBe(expected);
  });

  it.each([
    '',
    '   ',
    'abc',
    '15,555',
    '-5',
    '15,5,5',
    '1.5,0',
    '15,',
    ',50',
    '1,500.00',
    '1 500',
    '1e3',
  ])('%j -> null', (input) => {
    expect(parseBRL(input)).toBeNull();
  });

  it('refuses values above R$ 9.999,99', () => {
    expect(parseBRL('10000')).toBeNull();
    expect(parseBRL('9999,999')).toBeNull();
    expect(parseBRL('10.000,00')).toBeNull();
    expect(parseBRL('99999999999999999999999')).toBeNull();
    expect(MAX_INPUT_CENTS).toBe(999999);
  });

  it('explains why', () => {
    expect(parseBRLDetailed('')).toEqual({ ok: false, reason: 'empty' });
    expect(parseBRLDetailed('abc')).toEqual({ ok: false, reason: 'invalid' });
    expect(parseBRLDetailed('10000')).toEqual({ ok: false, reason: 'too_large' });
    expect(parseBRLDetailed('12,3')).toEqual({ ok: true, cents: 1230 });
  });

  it('never produces float artefacts', () => {
    expect(parseBRL('0,29')).toBe(29);
    expect(parseBRL('1,15')).toBe(115);
    expect(parseBRL('4,35')).toBe(435);
    expect(parseBRL('8,7')).toBe(870);
  });
});

describe('sumCents / isCents', () => {
  it('sums integers', () => {
    expect(sumCents([])).toBe(0);
    expect(sumCents([100, 250, 1])).toBe(351);
  });

  it.each([[[1.5]], [[-1]], [[Number.NaN]], [[Number.POSITIVE_INFINITY]]])(
    'rejects %j',
    (values) => {
      expect(() => sumCents(values)).toThrow(InvalidAmountError);
    },
  );

  it('isCents', () => {
    expect(isCents(0)).toBe(true);
    expect(isCents(10)).toBe(true);
    expect(isCents(-1)).toBe(false);
    expect(isCents(0.1)).toBe(false);
    expect(isCents('10')).toBe(false);
    expect(isCents(null)).toBe(false);
  });
});
