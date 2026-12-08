import { useLiveQuery } from 'dexie-react-hooks';
import { getOpenSession } from '../db/repo/sessionsRepo';
import type { CashSession } from '@caixa/domain/v1/types';

/** The open cash session, kept live. `loading` is true until the first read. */
export function useCurrentSession(): { loading: boolean; session: CashSession | null } {
  const result = useLiveQuery(async () => ({ session: (await getOpenSession()) ?? null }), []);
  return { loading: result === undefined, session: result?.session ?? null };
}
