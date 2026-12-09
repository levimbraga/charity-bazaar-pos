// The cash day: one per working day, shared by every terminal (one drawer).
import { buildCashDay } from '@charity-bazaar-pos/domain/cashDay';
import {
  summarizeDay,
  type ClosingCounts,
  type DaySummary,
} from '@charity-bazaar-pos/domain/closing';
import { cashDayIdFor } from '@charity-bazaar-pos/domain/dates';
import { NoOpenSessionError, SessionAlreadyOpenError } from '@charity-bazaar-pos/domain/errors';
import { validateOperatorName } from '@charity-bazaar-pos/domain/sales';
import type { ServerCashDay } from '@charity-bazaar-pos/domain/sync';
import type {
  CashDayId,
  CashMovement,
  Cents,
  ISODateTime,
  Payment,
  Sale,
  SaleItem,
} from '@charity-bazaar-pos/domain/types';
import { db, newId } from '../schema';
import { enqueue } from './outboxRepo';
import { SETTING_KEYS } from './settingsRepo';
import { requireIdentity, type Operator } from './terminalRepo';

const byPosition = <T extends { position: number }>(a: T, b: T) => a.position - b.position;

export async function getDay(id: CashDayId): Promise<ServerCashDay | undefined> {
  return db.cashDays.get(id);
}

/** Every cash day this computer knows, newest first. */
export async function listDays(): Promise<ServerCashDay[]> {
  return (await db.cashDays.orderBy('id').toArray()).reverse();
}

export interface OpenDayInput {
  operatorName: string;
  openingFloatCents: Cents;
}

/**
 * Opens today's cash day from this terminal. If another terminal opened it
 * first (and we did not know, being offline), the server keeps the first
 * opening and shows ours as a difference at closing.
 */
export async function openDay(input: OpenDayInput, now: ISODateTime): Promise<ServerCashDay> {
  return db.transaction('rw', [db.settings, db.cashDays, db.outbox], async () => {
    const { terminal } = await requireIdentity();
    const id = cashDayIdFor(now);
    if (await db.cashDays.get(id)) throw new SessionAlreadyOpenError();
    const day: ServerCashDay = {
      ...buildCashDay({
        id,
        openingFloatCents: input.openingFloatCents,
        openedBy: input.operatorName,
        openedAt: now,
        terminalId: terminal.id,
      }),
      openingConflicts: [],
    };
    await db.cashDays.add(day);
    await enqueue(
      {
        opId: newId(),
        type: 'day.open',
        dayId: id,
        openingFloatCents: day.openingFloatCents,
        openedBy: day.openedBy,
        openedAt: now,
      },
      now,
    );
    const operator: Operator = { name: day.openedBy, dayId: id, late: false };
    await db.settings.put({ key: SETTING_KEYS.operator, value: operator });
    return day;
  });
}

/**
 * Starts working on a cash day that already exists here (another terminal
 * opened it, or it is this terminal coming back). `late` = keep selling on a
 * day that was already closed.
 */
export async function joinDay(
  dayId: CashDayId,
  operatorName: string,
  options: { late?: boolean } = {},
): Promise<Operator> {
  const name = validateOperatorName(operatorName);
  return db.transaction('rw', [db.settings, db.cashDays], async () => {
    await requireIdentity();
    const day = await db.cashDays.get(dayId);
    if (!day) throw new NoOpenSessionError();
    const late = day.closedAt !== null;
    if (late && !options.late) throw new NoOpenSessionError();
    const operator: Operator = { name, dayId, late };
    await db.settings.put({ key: SETTING_KEYS.operator, value: operator });
    return operator;
  });
}

export interface DayData {
  /** Oldest first. */
  sales: Sale[];
  items: SaleItem[];
  payments: Payment[];
  /** Oldest first. */
  movements: CashMovement[];
}

async function childrenOf(sales: readonly Sale[]): Promise<Pick<DayData, 'items' | 'payments'>> {
  const saleIds = sales.map((sale) => sale.id);
  const [items, payments] = await Promise.all([
    db.saleItems.where('saleId').anyOf(saleIds).toArray(),
    db.payments.where('saleId').anyOf(saleIds).toArray(),
  ]);
  return { items: items.sort(byPosition), payments: payments.sort(byPosition) };
}

const DATA_TABLES = () => [db.cashDays, db.sales, db.saleItems, db.payments, db.cashMovements];

async function dataOf(dayId: CashDayId): Promise<DayData> {
  const [sales, movements] = await Promise.all([
    db.sales.where('cashDayId').equals(dayId).sortBy('createdAt'),
    db.cashMovements.where('cashDayId').equals(dayId).sortBy('createdAt'),
  ]);
  return { sales, movements, ...(await childrenOf(sales)) };
}

/** Everything of one cash day as this computer knows it, from every terminal. */
export async function getDayData(dayId: CashDayId): Promise<DayData> {
  return db.transaction('r', DATA_TABLES(), () => dataOf(dayId));
}

export interface DayView {
  day: ServerCashDay;
  summary: DaySummary;
  data: DayData;
}

/**
 * A cash day with its totals, from what is on this computer. `counts`
 * previews the differences while the closing is being typed.
 */
export async function getDayView(
  dayId: CashDayId,
  counts?: ClosingCounts,
): Promise<DayView | undefined> {
  return db.transaction('r', DATA_TABLES(), async () => {
    const day = await db.cashDays.get(dayId);
    if (!day) return undefined;
    const data = await dataOf(dayId);
    const summary = summarizeDay(day, data.sales, data.payments, data.movements, counts ?? day);
    return { day, summary, data };
  });
}

/** Records what the server says about a day (after closing it, for instance). */
export async function storeServerDay(day: ServerCashDay): Promise<void> {
  await db.transaction('rw', db.cashDays, async () => {
    const local = await db.cashDays.get(day.id);
    // A closed day never reopens: this answer left the server before the closing did.
    if (local && local.closedAt !== null && day.closedAt === null) return;
    await db.cashDays.put(day);
  });
}
