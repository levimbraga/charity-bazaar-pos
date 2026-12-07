import { describe, expect, it } from 'vitest';
import {
  formatTierCode,
  isTierCode,
  nextTierCode,
  normalizeScan,
  tierCodeFromScan,
} from './barcode';
import { InvalidTierError } from './errors';
import {
  defaultTierLabel,
  isTierColorKey,
  tierColor,
  TIER_COLORS,
  validateTierLabel,
  validateTierPrice,
} from './tiers';

describe('normalizeScan', () => {
  it.each([
    ['BZ001', 'BZ001'],
    ['bz001', 'BZ001'],
    ['  bz001  ', 'BZ001'],
    ['BZ001\r', 'BZ001'],
    ['BZ001\n', 'BZ001'],
    ['\tBZ001\t', 'BZ001'],
    ['\u0002BZ001\u0003', 'BZ001'],
    ['bZ0\u000001', 'BZ001'],
    ['', ''],
  ])('%j -> %j', (raw, expected) => {
    expect(normalizeScan(raw)).toBe(expected);
  });
});

describe('isTierCode', () => {
  it.each(['BZ001', 'BZ999', 'BZ000'])('%s is a tier code', (code) => {
    expect(isTierCode(code)).toBe(true);
  });
  it.each([
    'bz001',
    'BZ01',
    'BZ0001',
    'BZ10',
    'BX001',
    ' BZ001',
    'BZ001 ',
    'BZ00A',
    '7891234567895',
    '',
  ])('%j is not', (code) => {
    expect(isTierCode(code)).toBe(false);
  });
});

// UX review finding: a key pressed by accident before the scan gave "Etiqueta não reconhecida: 5BZ003".
describe('tierCodeFromScan', () => {
  it('returns the code of a clean scan', () => {
    expect(tierCodeFromScan('BZ003')).toBe('BZ003');
  });

  it('forgives a stray key or two before the label', () => {
    expect(tierCodeFromScan('5BZ003')).toBe('BZ003');
    expect(tierCodeFromScan('?BZ010')).toBe('BZ010');
    expect(tierCodeFromScan('12 BZ010')).toBe('BZ010');
  });

  it('refuses anything else, so the operator reads the label again', () => {
    expect(tierCodeFromScan('BZ0033')).toBeNull(); // typed one digit too many
    expect(tierCodeFromScan('BZ001BZ003')).toBeNull(); // two scans glued: guessing would drop a piece
    expect(tierCodeFromScan('ABCDBZ003')).toBeNull(); // too much before it
    expect(tierCodeFromScan('7891234567895')).toBeNull();
    expect(tierCodeFromScan('BZ03')).toBeNull();
    expect(tierCodeFromScan('')).toBeNull();
  });
});

describe('tier code sequence', () => {
  it('formats with leading zeros', () => {
    expect(formatTierCode(1)).toBe('BZ001');
    expect(formatTierCode(42)).toBe('BZ042');
    expect(formatTierCode(999)).toBe('BZ999');
  });

  it.each([0, -1, 1000, 1.5])('rejects %s', (n) => {
    expect(() => formatTierCode(n)).toThrow(InvalidTierError);
  });

  it('next code is highest + 1 and never reuses a code', () => {
    expect(nextTierCode([])).toBe('BZ001');
    expect(nextTierCode(['BZ001', 'BZ002', 'BZ007'])).toBe('BZ008');
    expect(nextTierCode(['BZ003', 'lixo', 'BZ001'])).toBe('BZ004');
    expect(() => nextTierCode(['BZ999'])).toThrow(InvalidTierError);
  });
});

describe('tiers', () => {
  it('default label derives from the price', () => {
    expect(defaultTierLabel(1000)).toBe('R$ 10');
    expect(defaultTierLabel(250)).toBe('R$ 2,50');
    expect(defaultTierLabel(200)).toBe('R$ 2');
    expect(defaultTierLabel(150000)).toBe('R$ 1.500');
    expect(defaultTierLabel(5)).toBe('R$ 0,05');
  });

  it('validates price and label', () => {
    expect(validateTierPrice(1000)).toBe(1000);
    expect(() => validateTierPrice(0)).toThrow(InvalidTierError);
    expect(() => validateTierPrice(10.5)).toThrow(InvalidTierError);
    expect(() => validateTierPrice(1_000_000)).toThrow(InvalidTierError);
    expect(validateTierLabel('  Promo  ', 1000)).toBe('Promo');
    expect(validateTierLabel('   ', 1000)).toBe('R$ 10');
    expect(validateTierLabel('x'.repeat(50), 1000)).toHaveLength(20);
  });

  it('palette has 10 distinct colours', () => {
    expect(TIER_COLORS).toHaveLength(10);
    expect(new Set(TIER_COLORS.map((c) => c.hex)).size).toBe(10);
    expect(isTierColorKey('teal')).toBe(true);
    expect(isTierColorKey('lime')).toBe(false);
    expect(tierColor('pink').name).toBe('Rosa');
  });
});
