import { InvalidTierError } from './errors';

// Tier codes use only uppercase letters and digits: cheap scanners are usually
// configured as a US keyboard while Windows uses ABNT2, which swaps symbols.
// Letters and digits come out the same in both layouts.
export const TIER_CODE_PREFIX = 'BZ';
export const TIER_CODE_DIGITS = 3;
export const MAX_TIER_NUMBER = 999;
const TIER_CODE_PATTERN = /^BZ\d{3}$/;

/** Cleans what the scanner "typed": trim, uppercase, no control characters. */
export function normalizeScan(raw: string): string {
  return (
    raw
      // eslint-disable-next-line no-control-regex -- stripping control chars is the point
      .replace(/[\u0000-\u001f\u007f-\u009f]/g, '')
      .trim()
      .toUpperCase()
  );
}

export function isTierCode(value: string): boolean {
  return TIER_CODE_PATTERN.test(value);
}

export function formatTierCode(sequence: number): string {
  if (!Number.isInteger(sequence) || sequence < 1 || sequence > MAX_TIER_NUMBER) {
    throw new InvalidTierError(`tier number out of range: ${sequence}`);
  }
  return `${TIER_CODE_PREFIX}${String(sequence).padStart(TIER_CODE_DIGITS, '0')}`;
}

/**
 * Next sequential code. Codes are never reused: tiers are only deactivated,
 * so "highest existing + 1" is always a fresh code.
 */
export function nextTierCode(existingCodes: readonly string[]): string {
  let highest = 0;
  for (const code of existingCodes) {
    if (isTierCode(code)) highest = Math.max(highest, Number(code.slice(TIER_CODE_PREFIX.length)));
  }
  return formatTierCode(highest + 1);
}
