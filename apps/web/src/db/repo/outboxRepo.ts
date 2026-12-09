// The queue of operations waiting for the server. A business record and its
// outbox entry are always written in the same transaction, so nothing that was
// done on this computer can be missing from the queue.
import {
  PUSH_MAX_BYTES,
  PUSH_MAX_OPS,
  SALE_HOLD_MS,
  type OpResult,
  type SyncOp,
} from '@charity-bazaar-pos/domain/sync';
import type { CashDayId, ISODateTime, UUID } from '@charity-bazaar-pos/domain/types';
import { db, newId, type OutboxEntry, type SyncProblem } from '../schema';

export type { SyncProblem };

/** After this many failures of the server on one operation alone, it is set aside so the others can go. */
export const MAX_ATTEMPTS = 5;

/** What an operation is about: its sale, movement or day. */
export function refOf(op: SyncOp): string {
  switch (op.type) {
    case 'day.open':
      return op.dayId;
    case 'sale.create':
      return op.sale.id;
    case 'sale.cancel':
      return op.saleId;
    case 'movement.create':
      return op.movement.id;
  }
}

/** Call inside the transaction that writes the record (it must include `db.outbox`). */
export async function enqueue(
  op: SyncOp,
  now: ISODateTime,
  notBefore: ISODateTime | null = null,
): Promise<void> {
  await db.outbox.add({
    opId: op.opId,
    op,
    ref: refOf(op),
    createdAt: now,
    notBefore,
    attempts: 0,
  });
}

export async function pendingCount(): Promise<number> {
  return db.outbox.count();
}

/** The cash day an operation belongs to, or null when this computer does not know. */
async function dayOf(op: SyncOp): Promise<CashDayId | null> {
  switch (op.type) {
    case 'day.open':
      return op.dayId;
    case 'sale.create':
      return op.sale.cashDayId;
    case 'sale.cancel':
      return (await db.sales.get(op.saleId))?.cashDayId ?? null;
    case 'movement.create':
      return op.movement.cashDayId;
  }
}

/**
 * What the server is told is still missing from this computer: the queue and
 * also what was set aside for a day not closed yet. Whoever closes the day must
 * not read "em dia" while a sale of it exists only here.
 */
export async function unsentCount(): Promise<number> {
  return db.transaction('r', [db.outbox, db.syncProblems, db.sales, db.cashDays], async () => {
    let count = await db.outbox.count();
    for (const problem of await db.syncProblems.toArray()) {
      const dayId = await dayOf(problem.op);
      const day = dayId === null ? undefined : await db.cashDays.get(dayId);
      if (!day || day.closedAt === null) count += 1;
    }
    return count;
  });
}

/**
 * Still waiting for "Desfazer". Never longer than the hold itself: after the
 * computer's clock is corrected backwards, the stored instant may be hours ahead
 * and would otherwise stop the whole queue.
 */
export function isHeld(entry: Pick<OutboxEntry, 'notBefore'>, now: ISODateTime): boolean {
  if (entry.notBefore === null) return false;
  const left = Date.parse(entry.notBefore) - Date.parse(now);
  return left > 0 && left <= SALE_HOLD_MS;
}

/** When the operation that has been waiting the longest was recorded, or null when nothing waits. */
export async function oldestPendingAt(): Promise<ISODateTime | null> {
  return (await db.outbox.orderBy('seq').first())?.createdAt ?? null;
}

/**
 * The next operations to send, oldest first: at most `maxOps` and never past
 * one that is still being held (a cancellation must not overtake its sale).
 */
export async function readyBatch(now: ISODateTime, maxOps = PUSH_MAX_OPS): Promise<OutboxEntry[]> {
  const entries = await db.outbox.orderBy('seq').limit(Math.min(maxOps, PUSH_MAX_OPS)).toArray();
  const batch: OutboxEntry[] = [];
  // Room for the envelope around the operations.
  let bytes = 512;
  for (const entry of entries) {
    if (isHeld(entry, now)) break;
    bytes += new TextEncoder().encode(JSON.stringify(entry.op)).length + 1;
    if (batch.length > 0 && bytes > PUSH_MAX_BYTES) break;
    batch.push(entry);
  }
  return batch;
}

/** When the first held operation may go, or null when nothing is being held. */
export async function nextReleaseAt(now: ISODateTime): Promise<ISODateTime | null> {
  const first = await db.outbox.orderBy('seq').first();
  return first && isHeld(first, now) ? first.notBefore : null;
}

/**
 * Lets everything that is being held go now. Used when the person leaves the
 * sale screen to close the day: the "Desfazer" button is gone, so there is
 * nothing left to wait for.
 */
export async function releaseHeld(): Promise<void> {
  await db.outbox.filter((entry) => entry.notBefore !== null).modify({ notBefore: null });
}

async function markSynced(op: SyncOp, at: ISODateTime): Promise<void> {
  switch (op.type) {
    case 'day.open':
      await db.cashDays.where('id').equals(op.dayId).modify({ syncedAt: at });
      break;
    case 'sale.create': {
      const stamp = { syncedAt: at };
      await db.sales.where('id').equals(op.sale.id).modify(stamp);
      await db.saleItems.where('saleId').equals(op.sale.id).modify(stamp);
      await db.payments.where('saleId').equals(op.sale.id).modify(stamp);
      break;
    }
    case 'sale.cancel':
      await db.sales.where('id').equals(op.saleId).modify({ syncedAt: at });
      break;
    case 'movement.create':
      await db.cashMovements.where('id').equals(op.movement.id).modify({ syncedAt: at });
      break;
  }
}

async function setAside(
  entry: OutboxEntry,
  problem: Pick<SyncProblem, 'status' | 'reason' | 'detail'>,
  at: ISODateTime,
): Promise<void> {
  await db.syncProblems.put({ opId: entry.opId, op: entry.op, ref: entry.ref, at, ...problem });
  await db.outbox.where('opId').equals(entry.opId).delete();
}

/**
 * The server does not know the cash day of this operation (its database went
 * back in time, or the opening was lost). This computer knows how the day was
 * opened, so the opening goes out again, ahead of everything. False when that
 * cannot help: the operation must be set aside.
 */
async function sendOpeningAgain(entry: OutboxEntry, now: ISODateTime): Promise<boolean> {
  const dayId = await dayOf(entry.op);
  const day = dayId === null ? undefined : await db.cashDays.get(dayId);
  if (!day || entry.reopened || entry.op.type === 'day.open') return false;
  const refused = await db.syncProblems
    .filter((problem) => problem.op.type === 'day.open' && problem.ref === day.id)
    .count();
  if (refused > 0) return false;
  await db.outbox.where('opId').equals(entry.opId).modify({ reopened: true });
  const queued = await db.outbox
    .where('ref')
    .equals(day.id)
    .filter((other) => other.op.type === 'day.open')
    .count();
  if (queued === 0) {
    const first = await db.outbox.orderBy('seq').first();
    const opId = newId();
    await db.outbox.add({
      seq: (first?.seq ?? 1) - 1,
      opId,
      op: {
        opId,
        type: 'day.open',
        dayId: day.id,
        openingFloatCents: day.openingFloatCents,
        openedBy: day.openedBy,
        openedAt: day.openedAt,
      },
      ref: day.id,
      createdAt: now,
      notBefore: null,
      attempts: 0,
    });
  }
  return true;
}

export const OUTBOX_TABLES = () => [
  db.outbox,
  db.syncProblems,
  db.cashDays,
  db.sales,
  db.saleItems,
  db.payments,
  db.cashMovements,
];

/**
 * Records the server's answer to a push. Confirmed operations leave the queue;
 * refused ones leave it too, but go to the problems list - never to nowhere.
 * Returns how many operations were settled (or will be, after an opening sent again).
 */
export async function applyPushResults(
  sent: readonly OutboxEntry[],
  results: readonly OpResult[],
  serverTime: ISODateTime,
): Promise<number> {
  const byOpId = new Map(results.map((result) => [result.opId, result]));
  return db.transaction('rw', OUTBOX_TABLES(), async () => {
    let done = 0;
    for (const entry of sent) {
      const result = byOpId.get(entry.opId);
      if (!result) continue; // not answered: it stays in the queue
      if (result.status === 'ok') {
        await db.outbox.where('opId').equals(entry.opId).delete();
        await markSynced(entry.op, serverTime);
      } else if (
        result.status === 'rejected' &&
        result.reason === 'unknown_day' &&
        (await sendOpeningAgain(entry, serverTime))
      ) {
        // It stays in the queue, now behind the opening of its day.
      } else if (result.status === 'rejected') {
        await setAside(
          entry,
          { status: 'rejected', reason: result.reason, detail: result.detail },
          serverTime,
        );
      } else {
        await setAside(
          entry,
          { status: 'conflict', reason: 'conflict', detail: result.detail },
          serverTime,
        );
      }
      done += 1;
    }
    return done;
  });
}

/**
 * The server works, but not with this operation alone. It is tried again a
 * few times; then it is set aside so the queue can move. Never the opening of a
 * day: without it the server refuses every sale that comes after.
 */
export async function recordFailure(
  entry: OutboxEntry,
  detail: string,
  at: ISODateTime,
  giveUp = false,
): Promise<'kept' | 'set-aside'> {
  return db.transaction('rw', [db.outbox, db.syncProblems], async () => {
    const attempts = entry.attempts + 1;
    if (entry.op.type !== 'day.open' && (giveUp || attempts >= MAX_ATTEMPTS)) {
      await setAside(entry, { status: 'failed', reason: 'server_error', detail }, at);
      return 'set-aside';
    }
    await db.outbox.where('opId').equals(entry.opId).modify({ attempts });
    return 'kept';
  });
}

/** Newest first. */
export async function listProblems(): Promise<SyncProblem[]> {
  return (await db.syncProblems.orderBy('at').toArray()).reverse();
}

/** "Tentar enviar de novo": the operation goes back to the end of the queue. */
export async function retryProblem(opId: UUID, now: ISODateTime): Promise<void> {
  await db.transaction('rw', [db.outbox, db.syncProblems], async () => {
    const problem = await db.syncProblems.get(opId);
    if (!problem) return;
    if (!(await db.outbox.where('opId').equals(opId).first())) {
      await db.outbox.add({
        opId,
        op: problem.op,
        ref: problem.ref,
        createdAt: now,
        notBefore: null,
        attempts: 0,
      });
    }
    await db.syncProblems.delete(opId);
  });
}
