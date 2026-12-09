import { describe, expect, it } from 'vitest';
import { code128ModuleCount } from '@charity-bazaar-pos/domain/labels';
import { barRuns, encodeCode128 } from './code128';

// Code 128 symbol patterns needed to decode a code-set-B barcode by hand.
const START_B = '11010010000';
const STOP = '1100011101011';
const PATTERN: Record<string, string> = {
  B: '10001011000',
  Z: '11101100010', // widths 3-1-2-3-1-1
  '0': '10011101100',
  '1': '10011100110',
  '3': '11001011100',
};

describe('encodeCode128', () => {
  it('encodes a tier code as start B + data + checksum + stop', () => {
    const data = encodeCode128('BZ001');
    expect(data).toHaveLength(code128ModuleCount(5)); // 90 modules
    expect(data.startsWith(START_B)).toBe(true);
    expect(data.endsWith(STOP)).toBe(true);
    const symbols = [...'BZ001'].map((char) => PATTERN[char]).join('');
    expect(data.slice(11, 11 + 55)).toBe(symbols);
  });

  it('has the right checksum symbol (mod 103)', () => {
    // Values in code set B: char code - 32. Start B = 104.
    const text = 'BZ003';
    const sum = [...text].reduce(
      (total, char, index) => total + (char.charCodeAt(0) - 32) * (index + 1),
      104,
    );
    const checksum = sum % 103;
    // Encoding the checksum value as a data character gives its pattern.
    const checksumPattern = encodeCode128(String.fromCharCode(checksum + 32)).slice(11, 22);
    expect(encodeCode128(text).slice(66, 77)).toBe(checksumPattern);
  });

  it('gives the same width for every tier code', () => {
    for (const code of ['BZ001', 'BZ010', 'BZ123', 'BZ999']) {
      expect(encodeCode128(code)).toHaveLength(90);
    }
  });

  it('refuses characters outside printable ASCII', () => {
    expect(() => encodeCode128('BZç01')).toThrow();
    expect(() => encodeCode128('')).toThrow();
  });
});

describe('barRuns', () => {
  it('merges neighbouring bar modules', () => {
    expect(barRuns('1101000111')).toEqual([
      { start: 0, width: 2 },
      { start: 3, width: 1 },
      { start: 7, width: 3 },
    ]);
  });

  it('covers exactly the bar modules of a real symbol', () => {
    const data = encodeCode128('BZ003');
    const runs = barRuns(data);
    const rebuilt = Array.from({ length: data.length }, () => '0');
    for (const run of runs) for (let i = 0; i < run.width; i++) rebuilt[run.start + i] = '1';
    expect(rebuilt.join('')).toBe(data);
    // Every symbol has 3 bars and ends with a space; the stop has 4: (start + 5 + checksum) * 3 + 4.
    expect(runs).toHaveLength(3 * 7 + 4);
    expect(runs.every((run) => run.width >= 1 && run.width <= 4)).toBe(true);
  });
});
