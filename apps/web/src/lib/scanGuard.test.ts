// @vitest-environment jsdom
// Reader or person? The times between the keys decide, so they are set by hand here.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  installScanGuard,
  onBlockedScan,
  resetScanGuardForTests,
  setNativeValue,
} from './scanGuard';

let field: HTMLInputElement;
let blocked: string[];
let clock = 1000;
let enters = 0;

/** Types like a keyboard: the key event first, then the character in the field. */
function type(text: string, gapMs: number, enterGapMs = gapMs, lateKey = -1): void {
  clock += 1000;
  [...text, 'Enter'].forEach((key, index) => {
    if (index > 0) clock += key === 'Enter' ? enterGapMs : gapMs;
    if (index === lateKey) clock += 35;
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    Object.defineProperty(event, 'timeStamp', { value: clock });
    field.dispatchEvent(event);
    if (!event.defaultPrevented && key.length === 1) setNativeValue(field, field.value + key);
  });
}

beforeEach(() => {
  installScanGuard();
  resetScanGuardForTests();
  blocked = [];
  enters = 0;
  onBlockedScan((text) => blocked.push(text));
  field = document.createElement('input');
  field.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') enters += 1;
  });
  document.body.append(field);
  field.focus();
});
afterEach(() => field.remove());

describe('a reader with a window open never becomes typed text', () => {
  it.each([5, 35, 45, 60])('a product code with %i ms between the keys', (gap) => {
    setNativeValue(field, '12');
    type('7891234567895', gap);
    expect(blocked).toEqual(['7891234567895']);
    expect(field.value).toBe('12');
    expect(enters).toBe(0);
  });

  it.each([5, 60, 120, 250])('a bazaar label with %i ms between the keys', (gap) => {
    type('BZ003', gap);
    expect(blocked).toEqual(['BZ003']);
    expect(field.value).toBe('');
    expect(enters).toBe(0);
  });

  it('a slow reader on a busy computer: one key comes late', () => {
    type('7891234567895', 55, 80, 6);
    expect(blocked).toEqual(['7891234567895']);
    expect(field.value).toBe('');
  });

  it('a short code from a fast reader', () => {
    type('1234', 10);
    expect(blocked).toEqual(['1234']);
  });
});

describe('a person', () => {
  it.each([
    ['100', 50],
    ['100', 64],
    ['1250,00', 50],
    ['Casaco de inverno', 110],
  ])('typing %s with %i ms between the keys is left alone', (text, gap) => {
    type(text, gap);
    expect(blocked).toEqual([]);
    expect(field.value).toBe(text);
    expect(enters).toBe(1);
  });
});
