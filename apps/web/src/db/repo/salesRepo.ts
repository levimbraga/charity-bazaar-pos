import Dexie from 'dexie';
import { isDayOpen } from '@charity-bazaar-pos/domain/cashDay';
import { checkSalesIntegrity, type IntegrityIssue } from '@charity-bazaar-pos/domain/closing';
import {
  CartNotEmptyError,
  NoOpenSessionError,
  SaleNotFoundError,
  SessionClosedError,
  UndoNotAllowedError,
} from '@charity-bazaar-pos/domain/errors';
import {
  UNDO_REASON,
  assertCanUndo,
  buildSaleRecords,
  cancelSaleRecord,
  cartFromSaleItems,
} from '@charity-bazaar-pos/domain/sales';
import { SALE_HOLD_MS, saleCreateOp } from '@charity-bazaar-pos/domain/sync';
import type {
  Cart,
  CashDayId,
  DayKey,
  ISODateTime,
  Payment,
  Sale,
  SaleItem,
  UUID,
} from '@charity-bazaar-pos/domain/types';
import { DRAFT_ID, db, newId } from '../schema';
import { enqueue, isHeld } from './outboxRepo';
import { requireIdentity, sellingContext, type SellingContext } from './terminalRepo';

const byPosition = <T extends { position: number }>(a: T, b: T) => a.position - b.position;

const plusMs = (iso: ISODateTime, ms: number): ISODateTime =>
  new Date(Date.parse(iso) + ms).toISOString();

/** The highest sale number this terminal used on a day (0 = none yet). */
async function lastNumber(dayId: CashDayId, terminalId: UUID): Promise<number> {
  const last = await db.sales
    .where('[cashDayId+terminalId+number]')
    .between([dayId, terminalId, Dexie.minKey], [dayId, terminalId, Dexie.maxKey])
    .last();
  return last?.number ?? 0;
}

const SALE_TABLES = () => [
  db.settings,
  db.cashDays,
  db.sales,
  db.saleItems,
  db.payments,
  db.draftCart,
  db.outbox,
];

/**
 * Records a fully paid cart as a sale of the cash day this terminal is on.
 * All or nothing: sale + items + payments + the operation for the server +
 * clearing the draft, in one transaction. It never needs the internet.
 * The operation is held for a few seconds, so "Desfazer" can erase the sale
 * before anybody else has seen it.
 */
export async function finalizeSale(cart: Cart, now: ISODateTime): Promise<Sale> {
  return db.transaction('rw', SALE_TABLES(), async () => {
    const context = await sellingContext(now);
    if (!context) throw new NoOpenSessionError();
    const { terminal } = context.identity;
    const records = buildSaleRecords(cart, {
      cashDayId: context.day.id,
      terminalId: terminal.id,
      terminalCode: terminal.shortCode,
      operatorName: context.operator.name,
      number: (await lastNumber(context.day.id, terminal.id)) + 1,
      now,
      newId,
    });
    // Sold after the closing this computer already knows about: marked at once, also with
    // no internet. The server decides again when it receives the sale (it may know more).
    const sale: Sale = { ...records.sale, lateAfterClose: !isDayOpen(context.day) };
    await db.sales.add(sale);
    await db.saleItems.bulkAdd(records.items);
    await db.payments.bulkAdd(records.payments);
    await enqueue(
      saleCreateOp(newId(), sale, records.items, records.payments),
      now,
      plusMs(now, SALE_HOLD_MS),
    );
    await db.draftCart.delete(DRAFT_ID);
    return sale;
  });
}

/**
 * A sale can be changed while its day is open. After the closing, only a sale
 * made after it: the others were already counted and signed for.
 */
async function requireChangeableSale(
  saleId: UUID,
  now: ISODateTime,
): Promise<{ sale: Sale; context: SellingContext }> {
  const sale = await db.sales.get(saleId);
  if (!sale) throw new SaleNotFoundError();
  const context = await sellingContext(now);
  const day = await db.cashDays.get(sale.cashDayId);
  if (!day || (!isDayOpen(day) && !(sale.lateAfterClose && day.id === context?.day.id))) {
    throw new SessionClosedError();
  }
  if (!context) throw new NoOpenSessionError();
  return { sale, context };
}

/**
 * Sales are never deleted, only cancelled with a reason. Any terminal can
 * cancel a sale of the open day, including one made on another computer.
 */
export async function cancelSale(saleId: UUID, reason: string, now: ISODateTime): Promise<Sale> {
  return db.transaction('rw', [db.settings, db.cashDays, db.sales, db.outbox], async () => {
    const { sale, context } = await requireChangeableSale(saleId, now);
    const cancelled = cancelSaleRecord(sale, reason, now, {
      terminalId: context.identity.terminal.id,
      operatorName: context.operator.name,
    });
    await db.sales.put(cancelled);
    await enqueue(
      {
        opId: newId(),
        type: 'sale.cancel',
        saleId,
        cancelledAt: now,
        reason: cancelled.cancelReason ?? reason,
        operatorName: context.operator.name,
      },
      now,
    );
    return cancelled;
  });
}

/**
 * Undo of the sale that was just made on this terminal: its items go back to
 * the draft cart so the operator can fix and finalize again. While the sale is
 * still being held it is erased for real (nobody else saw it, so it does not
 * matter what happened to the day meanwhile); if it was already sent, it is
 * cancelled like any other sale.
 */
export async function undoSale(saleId: UUID, now: ISODateTime): Promise<Cart> {
  return db.transaction('rw', SALE_TABLES(), async () => {
    const sale = await db.sales.get(saleId);
    if (!sale) throw new SaleNotFoundError();
    const { terminal } = await requireIdentity();
    if (sale.terminalId !== terminal.id) throw new UndoNotAllowedError('made on another terminal');
    if ((await db.draftCart.count()) > 0) throw new CartNotEmptyError();
    assertCanUndo(sale, await lastNumber(sale.cashDayId, terminal.id), now);
    const items = await db.saleItems.where('saleId').equals(saleId).toArray();
    const held = await db.outbox
      .where('ref')
      .equals(saleId)
      .filter((entry) => entry.op.type === 'sale.create')
      .first();
    if (held && isHeld(held, now)) {
      await db.outbox.delete(held.seq!);
      await db.saleItems.where('saleId').equals(saleId).delete();
      await db.payments.where('saleId').equals(saleId).delete();
      await db.sales.delete(saleId);
    } else {
      const { context } = await requireChangeableSale(saleId, now);
      await db.sales.put(
        cancelSaleRecord(sale, UNDO_REASON, now, {
          terminalId: terminal.id,
          operatorName: context.operator.name,
        }),
      );
      await enqueue(
        {
          opId: newId(),
          type: 'sale.cancel',
          saleId,
          cancelledAt: now,
          reason: UNDO_REASON,
          operatorName: context.operator.name,
        },
        now,
      );
    }
    const cart = cartFromSaleItems(items, newId);
    await db.draftCart.put({ id: DRAFT_ID, cart, updatedAt: now });
    return cart;
  });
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
    const saleIds = sales.map((sale) => sale.id);
    const [items, payments] = await Promise.all([
      db.saleItems.where('saleId').anyOf(saleIds).toArray(),
      db.payments.where('saleId').anyOf(saleIds).toArray(),
    ]);
    return { sales, items: items.sort(byPosition), payments: payments.sort(byPosition) };
  });
}

/** Cheap consistency check of one day's sales as stored here. Never fixes anything. */
export async function checkDayIntegrity(dayId: CashDayId): Promise<IntegrityIssue[]> {
  return db.transaction('r', [db.sales, db.saleItems, db.payments], async () => {
    const sales = await db.sales.where('cashDayId').equals(dayId).toArray();
    const saleIds = sales.map((sale) => sale.id);
    const [items, payments] = await Promise.all([
      db.saleItems.where('saleId').anyOf(saleIds).toArray(),
      db.payments.where('saleId').anyOf(saleIds).toArray(),
    ]);
    return checkSalesIntegrity(sales, items, payments);
  });
}

/** Integrity check over every sale stored on this computer (the "Sobre" screen). */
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
