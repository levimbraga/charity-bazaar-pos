// Linking this computer to the bazaar: a 6-digit code from the admin panel.
import { validateTerminalName } from '@caixa/domain/cashDay';
import { api } from '../../sync/api';
import { saveIdentity, type Identity } from './terminalRepo';

export const PAIRING_CODE_PATTERN = /^\d{6}$/;

/** Needs the internet. Throws ApiError ('invalid_code', 'too_many_attempts') or NetworkError. */
export async function pairTerminal(code: string, name: string): Promise<Identity> {
  const identity = await api.pair(code.trim(), validateTerminalName(name));
  await saveIdentity(identity);
  return identity;
}
