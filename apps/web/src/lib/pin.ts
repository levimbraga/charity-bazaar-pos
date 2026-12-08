import { InvalidPinError } from '@caixa/domain/errors';

export const DEFAULT_PIN = '1234';
export const PIN_LENGTH = 4;
/** Fixed application salt. The PIN only prevents accidental changes: it is NOT real security. */
const PIN_SALT = 'caixa-bazar:pin:v1:';

export function isValidPin(pin: string): boolean {
  return /^\d{4}$/.test(pin);
}

export async function hashPin(pin: string): Promise<string> {
  if (!isValidPin(pin)) throw new InvalidPinError();
  const bytes = new TextEncoder().encode(PIN_SALT + pin);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}
