import { InvalidPinError } from '@charity-bazaar-pos/domain/errors';
import { PIN_SALT } from '@charity-bazaar-pos/domain/sync';

export const DEFAULT_PIN = '1234';
export const PIN_LENGTH = 4;

export function isValidPin(pin: string): boolean {
  return /^\d{4}$/.test(pin);
}

/** SHA-256 of a fixed salt + PIN. The PIN only prevents accidental changes: it is NOT real security. */
export async function hashPin(pin: string): Promise<string> {
  if (!isValidPin(pin)) throw new InvalidPinError();
  const bytes = new TextEncoder().encode(PIN_SALT + pin);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}
