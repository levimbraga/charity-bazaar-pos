// Linking this computer to the bazaar: a 6-digit code from the admin panel.
import { validateTerminalName } from '@charity-bazaar-pos/domain/cashDay';
import { api } from '../../sync/api';
import { randomToken, withServerRetry, type RetryOptions } from '../../sync/retry';
import { saveIdentity, type Identity } from './terminalRepo';

export const PAIRING_CODE_PATTERN = /^\d{6}$/;

/**
 * The token goes with the code. Kept while the code is the same, also across
 * clicks: if the server paired but the answer was lost, sending the same code
 * and token again gets this computer's pairing back instead of "invalid code".
 */
let attempt: { code: string; token: string } | null = null;

/**
 * Needs the internet. Tries again by itself when the server fails (5xx).
 * Throws ApiError ('invalid_code', 'too_many_attempts') or NetworkError.
 */
export async function pairTerminal(
  code: string,
  name: string,
  options: Pick<RetryOptions, 'onRetry' | 'wait'> = {},
): Promise<Identity> {
  const typed = code.trim();
  if (attempt?.code !== typed) attempt = { code: typed, token: randomToken() };
  const { token } = attempt;
  const identity = await withServerRetry(
    () => api.pair(typed, validateTerminalName(name), token),
    options,
  );
  await saveIdentity(identity);
  attempt = null;
  return identity;
}
