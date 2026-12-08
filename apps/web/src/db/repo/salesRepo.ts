import { checkSalesIntegrity, type IntegrityIssue } from '@caixa/domain/v1/closing';
import {
  CartNotEmptyError,
  NoOpenSessionError,
  SaleNotFoundError,
  SessionClosedError,
} from '@caixa/domain/errors';
import {
  UNDO_REASON,
  assertCanUndo,
  buildSaleRecords,
  cancelSaleRecord,
  cartFromSaleItems,
} from '@caixa/domain/v1/sales';
import type {
  Cart,
  CashSession,
  DayKey,
  ISODateTime,
  Payment,
  Sale,
  SaleItem,
  UUID,
} from '@caixa/domain/v1/types';
import { DRAFT_ID, db, newId } from '../schema';
import { getOpenSession } from './sessionsRepo';

const byPosition = <T extends { position: number }>(a: T, b: T) => a.position - b.position;

/**
 * Records a fully paid cart as a sale of the open session. All or nothing:
 * sale + items + payments + sale counter + clearing the draft in one transaction.
 * If anything fails nothing is written and the draft cart stays untouched.
 */
export async function finalizeSale(cart: Cart, now: ISODateTime): Promise<Sale> {
  return db.transaction(
    'rw',
    [db.cashSessions, db.sales, db.saleItems, db.payments, db.draftCart],
    async () => {
      const session = await getOpenSession();
      if (!session) throw new NoOpenSessionError();
      const records = buildSaleRecords(cart, {
        sessionId: session.id,
        number: session.nextSaleNumber,
        now,
        newId,
      });
      await db.sales.add(records.sale);
      await db.saleItems.bulkAdd(records.items);
      await db.payments.bulkAdd(records.payments);
      await db.cashSessions.update(session.id, {
        nextSaleNumber: session.nextSaleNumber + 1,
        updatedAt: now,
      });
      await db.draftCart.delete(DRAFT_ID);
      return records.sale;
    },
  );
}

async function requireSaleOfOpenSession(
  saleId: UUID,
): Promise<{ sale: Sale; session: CashSession }> {
  const sale = await db.sales.get(saleId);
  if (!sale) throw new SaleNotFoundError();
  const session = await db.cashSessions.get(sale.sessionId);
  if (!session || session.closedAt !== null) throw new SessionClosedError();
  return { sale, session };
}

/** Sales are never deleted, only cancelled with a reason (open session only). */
export async function cancelSale(saleId: UUID, reason: string, now: ISODateTime): Promise<Sale> {
  return db.transaction('rw', [db.sales, db.cashSessions], async () => {
    const { sale } = await requireSaleOfOpenSession(saleId);
    const cancelled = cancelSaleRecord(sale, reason, now);
    await db.sales.put(cancelled);
    return cancelled;
  });
}

/**
 * Undo of the sale that was just made: cancels it and puts its items back in
 * the draft cart so the operator can fix and finalize again.
 */
export async function undoSale(saleId: UUID, now: ISODateTime): Promise<Cart> {
  return db.transaction('rw', [db.sales, db.saleItems, db.cashSessions, db.draftCart], async () => {
    const { sale, session } = await requireSaleOfOpenSession(saleId);
    if ((await db.draftCart.count()) > 0) throw new CartNotEmptyError();
    assertCanUndo(sale, session.nextSaleNumber - 1, now);
    await db.sales.put(cancelSaleRecord(sale, UNDO_REASON, now));
    const items = await db.saleItems.where('saleId').equals(saleId).toArray();
    const cart = cartFromSaleItems(items, newId);
    await db.draftCart.put({ id: DRAFT_ID, cart, updatedAt: now });
    return cart;
  });
}

/** Newest first. Uses the [sessionId+number] index: never loads other sessions. */
export async function listSalesBySession(sessionId: UUID): Promise<Sale[]> {
  const sales = await db.sales
    .where('[sessionId+number]')
    .between([sessionId, 0], [sessionId, Number.MAX_SAFE_INTEGER])
    .toArray();
  return sales.reverse();
}

export interface SaleDetail {
  sale: Sale;
  items: SaleItem[];
  payments: Payment[];
}

export async function getSaleDetail(saleId: UUID): Promise<SaleDetail | undefined> {
  return db.transaction('r', [db.sales, db.saleItems, db.payments], async () => {
    const sale = await db.sales.get(saleId);
    if (!sale) return undefined;
    const [items, payments] = await Promise.all([
      db.saleItems.where('saleId').equals(saleId).toArray(),
      db.payments.where('saleId').equals(saleId).toArray(),
    ]);
    return { sale, items: items.sort(byPosition), payments: payments.sort(byPosition) };
  });
}

export interface SalesData {
  sales: Sale[];
  items: SaleItem[];
  payments: Payment[];
}

async function withChildren(sales: Sale[]): Promise<SalesData> {
  const saleIds = sales.map((sale) => sale.id);
  const [items, payments] = await Promise.all([
    db.saleItems.where('saleId').anyOf(saleIds).toArray(),
    db.payments.where('saleId').anyOf(saleIds).toArray(),
  ]);
  return { sales, items: items.sort(byPosition), payments: payments.sort(byPosition) };
}

/** Everything of one session, oldest sale first (lists, summary, CSV). */
export async function getSessionSalesData(sessionId: UUID): Promise<SalesData> {
  return db.transaction('r', [db.sales, db.saleItems, db.payments], async () => {
    const sales = await db.sales
      .where('[sessionId+number]')
      .between([sessionId, 0], [sessionId, Number.MAX_SAFE_INTEGER])
      .toArray();
    return withChildren(sales);
  });
}

/** Local midnight of a `YYYY-MM-DD` day, as a UTC instant. */
function localMidnight(day: DayKey, plusDays = 0): ISODateTime {
  const [year = 1970, month = 1, date = 1] = day.split('-').map(Number);
  return new Date(year, month - 1, date + plusDays).toISOString();
}

/** Sales made between two local days (inclusive), oldest first. For the CSV export. */
export async function getSalesDataForPeriod(fromDay: DayKey, toDay: DayKey): Promise<SalesData> {
  return db.transaction('r', [db.sales, db.saleItems, db.payments], async () => {
    const sales = await db.sales
      .where('createdAt')
      .between(localMidnight(fromDay), localMidnight(toDay, 1), true, false)
      .toArray();
    return withChildren(sales);
  });
}

/** Cheap consistency check of the open session's sales (spec 7.6). Never fixes anything. */
export async function checkOpenSessionIntegrity(): Promise<IntegrityIssue[]> {
  const session = await getOpenSession();
  if (!session) return [];
  const { sales, items, payments } = await getSessionSalesData(session.id);
  return checkSalesIntegrity(sales, items, payments);
}

/** Integrity check over every sale ever made on this computer (the "Sobre" screen). */
export async function checkAllSalesIntegrity(): Promise<{
  sales: number;
  issues: IntegrityIssue[];
}> {
  return db.transaction('r', [db.sales, db.saleItems, db.payments], async () => {
    const [sales, items, payments] = await Promise.all([
      db.sales.toArray(),
      db.saleItems.toArray(),
      db.payments.toArray(),
    ]);
    return { sales: sales.length, issues: checkSalesIntegrity(sales, items, payments) };
  });
}
