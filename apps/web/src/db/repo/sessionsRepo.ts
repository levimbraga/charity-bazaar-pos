import { summarizeSession, type SessionSummary } from '@caixa/domain/v1/closing';
import {
  CartNotEmptyError,
  NoOpenSessionError,
  SessionAlreadyOpenError,
} from '@caixa/domain/errors';
import { assertCents } from '@caixa/domain/money';
import { REGISTER_NAME_MAX, validateOperatorName } from '@caixa/domain/v1/sales';
import type { CashSession, Cents, ISODateTime, UUID } from '@caixa/domain/v1/types';
import { db, newId } from '../schema';
import { DEFAULT_REGISTER_NAME } from './settingsRepo';

export const CLOSING_NOTES_MAX = 500;

/** IndexedDB cannot index null, so scan the (few) sessions for the open one. */
export async function getOpenSession(): Promise<CashSession | undefined> {
  return db.cashSessions.filter((session) => session.closedAt === null).first();
}

export async function getSession(id: UUID): Promise<CashSession | undefined> {
  return db.cashSessions.get(id);
}

/** Newest first. */
export async function listSessions(): Promise<CashSession[]> {
  return db.cashSessions.orderBy('openedAt').reverse().toArray();
}

export interface OpenSessionInput {
  registerName: string;
  operatorName: string;
  openingFloatCents: Cents;
}

export async function openSession(input: OpenSessionInput, now: ISODateTime): Promise<CashSession> {
  const operatorName = validateOperatorName(input.operatorName);
  assertCents(input.openingFloatCents, 'opening float');
  return db.transaction('rw', db.cashSessions, async () => {
    if (await getOpenSession()) throw new SessionAlreadyOpenError();
    const session: CashSession = {
      id: newId(),
      registerName: input.registerName.trim().slice(0, REGISTER_NAME_MAX) || DEFAULT_REGISTER_NAME,
      operatorName,
      openedAt: now,
      openingFloatCents: input.openingFloatCents,
      closedAt: null,
      countedCashCents: null,
      closingNotes: '',
      nextSaleNumber: 1,
      createdAt: now,
      updatedAt: now,
      syncedAt: null,
    };
    await db.cashSessions.add(session);
    return session;
  });
}

async function summaryOf(session: CashSession, counted?: Cents | null): Promise<SessionSummary> {
  const sales = await db.sales.where('sessionId').equals(session.id).toArray();
  const saleIds = sales.map((sale) => sale.id);
  const [items, payments] = await Promise.all([
    db.saleItems.where('saleId').anyOf(saleIds).toArray(),
    db.payments.where('saleId').anyOf(saleIds).toArray(),
  ]);
  return summarizeSession(
    session,
    sales,
    items,
    payments,
    counted === undefined ? session.countedCashCents : counted,
  );
}

/** Totals of a session. `countedCashCents` previews the difference while typing. */
export async function getSessionSummary(
  sessionId: UUID,
  countedCashCents?: Cents | null,
): Promise<SessionSummary | undefined> {
  return db.transaction('r', [db.cashSessions, db.sales, db.saleItems, db.payments], async () => {
    const session = await db.cashSessions.get(sessionId);
    return session ? summaryOf(session, countedCashCents) : undefined;
  });
}

export interface CloseSessionInput {
  countedCashCents: Cents;
  closingNotes?: string;
}

/** Closes the open session. After this it is read-only everywhere. */
export async function closeSession(
  input: CloseSessionInput,
  now: ISODateTime,
): Promise<{ session: CashSession; summary: SessionSummary }> {
  assertCents(input.countedCashCents, 'counted cash');
  return db.transaction(
    'rw',
    [db.cashSessions, db.sales, db.saleItems, db.payments, db.draftCart],
    async () => {
      const open = await getOpenSession();
      if (!open) throw new NoOpenSessionError();
      if ((await db.draftCart.count()) > 0) throw new CartNotEmptyError();
      const session: CashSession = {
        ...open,
        closedAt: now,
        countedCashCents: input.countedCashCents,
        closingNotes: (input.closingNotes ?? '').trim().slice(0, CLOSING_NOTES_MAX),
        updatedAt: now,
      };
      await db.cashSessions.put(session);
      return { session, summary: await summaryOf(session) };
    },
  );
}
