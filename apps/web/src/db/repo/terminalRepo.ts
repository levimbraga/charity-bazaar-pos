// Who this computer is (its pairing with the server) and who is at the register.
import { isDayOpen } from '@charity-bazaar-pos/domain/cashDay';
import { cashDayIdFor } from '@charity-bazaar-pos/domain/dates';
import { NotPairedError } from '@charity-bazaar-pos/domain/errors';
import { validateOperatorName } from '@charity-bazaar-pos/domain/sales';
import type { ServerCashDay } from '@charity-bazaar-pos/domain/sync';
import type { CashDayId, ISODateTime, Terminal } from '@charity-bazaar-pos/domain/types';
import { db } from '../schema';
import { SETTING_KEYS, getSetting } from './settingsRepo';

export interface Identity {
  terminal: Terminal;
  /** Secret of this terminal. It never leaves this computer except towards the server. */
  token: string;
}

export interface Operator {
  name: string;
  /** The cash day this person opened or joined. */
  dayId: CashDayId;
  /** They chose to keep selling after this day was closed (the sales arrive marked as late). */
  late: boolean;
}

export async function getIdentity(): Promise<Identity | null> {
  return getSetting<Identity | null>(SETTING_KEYS.identity, null);
}

export async function requireIdentity(): Promise<Identity> {
  const identity = await getIdentity();
  if (!identity) throw new NotPairedError();
  return identity;
}

/**
 * Stores a pairing. A new pairing is a new terminal for the server, so the
 * next sync starts from the beginning; what is waiting in the outbox stays and
 * is sent under the new identity.
 */
export async function saveIdentity(identity: Identity): Promise<void> {
  await db.transaction('rw', db.settings, async () => {
    await db.settings.bulkPut([
      { key: SETTING_KEYS.identity, value: identity },
      { key: SETTING_KEYS.syncCursor, value: 0 },
    ]);
    await db.settings.bulkDelete([SETTING_KEYS.syncBlocked, SETTING_KEYS.operator]);
  });
}

export async function getOperator(): Promise<Operator | null> {
  return getSetting<Operator | null>(SETTING_KEYS.operator, null);
}

export async function listTerminals(): Promise<Terminal[]> {
  const terminals = await db.terminals.toArray();
  return terminals.sort((a, b) => a.shortCode.localeCompare(b.shortCode));
}

/** "Trocar operador": another person takes over the register, on the same day. */
export async function changeOperator(name: string): Promise<Operator> {
  const clean = validateOperatorName(name);
  return db.transaction('rw', db.settings, async () => {
    const current = await getOperator();
    if (!current) throw new NotPairedError();
    const next = { ...current, name: clean };
    await db.settings.put({ key: SETTING_KEYS.operator, value: next });
    return next;
  });
}

export type RegisterState =
  /** This computer was never linked to the bazaar. */
  | { kind: 'unpaired' }
  /** Today's cash day does not exist here yet. */
  | { kind: 'needs-open'; todayId: CashDayId; forgotten: ServerCashDay[] }
  /** Another terminal opened today's cash day: only the operator's name is missing. */
  | { kind: 'needs-join'; day: ServerCashDay; forgotten: ServerCashDay[] }
  /** Today's cash day was closed. */
  | { kind: 'closed-today'; day: ServerCashDay }
  | {
      kind: 'selling';
      day: ServerCashDay;
      operator: Operator;
      /** Open days from before today that somebody still has to close. */
      forgotten: ServerCashDay[];
    };

export interface RegisterSnapshot {
  identity: Identity | null;
  state: RegisterState;
}

/** Pure: what the register screen must show. */
export function registerStateOf(
  identity: Identity | null,
  operator: Operator | null,
  days: readonly ServerCashDay[],
  todayId: CashDayId,
): RegisterState {
  if (!identity) return { kind: 'unpaired' };
  const today = days.find((day) => day.id === todayId) ?? null;
  const forgotten = days
    .filter((day) => isDayOpen(day) && day.id < todayId)
    .sort((a, b) => a.id.localeCompare(b.id));
  if (!today) return { kind: 'needs-open', todayId, forgotten };
  const mine = operator !== null && operator.dayId === todayId ? operator : null;
  if (isDayOpen(today)) {
    return mine
      ? { kind: 'selling', day: today, operator: { ...mine, late: false }, forgotten }
      : { kind: 'needs-join', day: today, forgotten };
  }
  return mine?.late
    ? { kind: 'selling', day: today, operator: mine, forgotten }
    : { kind: 'closed-today', day: today };
}

export async function getRegisterSnapshot(now: ISODateTime): Promise<RegisterSnapshot> {
  return db.transaction('r', [db.settings, db.cashDays], async () => {
    const [identity, operator, days] = await Promise.all([
      getIdentity(),
      getOperator(),
      db.cashDays.toArray(),
    ]);
    return { identity, state: registerStateOf(identity, operator, days, cashDayIdFor(now)) };
  });
}

/** Thrown by the repositories when there is no cash day to write to. */
export interface SellingContext {
  identity: Identity;
  operator: Operator;
  day: ServerCashDay;
}

/** Inside a transaction that includes `settings` and `cashDays`. */
export async function sellingContext(now: ISODateTime): Promise<SellingContext | null> {
  const snapshot = await getRegisterSnapshot(now);
  if (!snapshot.identity || snapshot.state.kind !== 'selling') return null;
  return {
    identity: snapshot.identity,
    operator: snapshot.state.operator,
    day: snapshot.state.day,
  };
}
