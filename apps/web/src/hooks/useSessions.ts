import { useLiveQuery } from 'dexie-react-hooks';
import {
  checkOpenSessionIntegrity,
  getSessionSalesData,
  type SalesData,
} from '../db/repo/salesRepo';
import { getSession, getSessionSummary, listSessions } from '../db/repo/sessionsRepo';
import type { IntegrityIssue, SessionSummary } from '@caixa/domain/v1/closing';
import type { CashSession, UUID } from '@caixa/domain/v1/types';

/** Every cash session, newest first. Undefined until loaded. */
export function useSessions(): CashSession[] | undefined {
  return useLiveQuery(listSessions, []);
}

export interface SessionView {
  session: CashSession;
  summary: SessionSummary;
  /** Oldest sale first. */
  data: SalesData;
}

/**
 * One session with its totals and sales, kept live.
 * Undefined while loading; null when the session does not exist.
 */
export function useSessionView(sessionId: UUID | null | undefined): SessionView | null | undefined {
  return useLiveQuery(async () => {
    if (!sessionId) return null;
    const [session, summary, data] = await Promise.all([
      getSession(sessionId),
      getSessionSummary(sessionId),
      getSessionSalesData(sessionId),
    ]);
    return session && summary ? { session, summary, data } : null;
  }, [sessionId]);
}

/** Sales of the open session whose numbers do not add up (should always be empty). */
export function useOpenSessionIntegrity(): IntegrityIssue[] | undefined {
  return useLiveQuery(checkOpenSessionIntegrity, []);
}
