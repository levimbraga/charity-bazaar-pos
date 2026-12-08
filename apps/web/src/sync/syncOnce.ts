// One round of synchronisation: send what is waiting, then receive what
// changed. Pure logic over the local database and the API: no timers, no
// browser events (those live in engine.ts), so tests can drive it step by step.
import {
  PUSH_MAX_OPS,
  recordsFromBundle,
  type PullResponse,
  type PushResponse,
} from '@caixa/domain/sync';
import type { ISODateTime, Sale } from '@caixa/domain/types';
import { applyPushResults, pendingCount, readyBatch, recordFailure } from '../db/repo/outboxRepo';
import { SETTING_KEYS, getSetting } from '../db/repo/settingsRepo';
import { getIdentity, type Identity } from '../db/repo/terminalRepo';
import { db } from '../db/schema';
import { ApiError, api } from './api';

export interface SyncDeps {
  /** The terminal's (corrected) clock. */
  now: () => ISODateTime;
  /** Called with the server's clock on every answer. */
  onServerTime?: (serverTime: ISODateTime) => void;
}

export type SyncOutcome = 'unpaired' | 'synced';

/** Why the server refuses this terminal, as stored in settings. */
export type SyncBlock = 'terminal_revoked' | 'unauthorized';

/**
 * A cancelled sale never goes back to completed. The server may still show a
 * sale as completed while our cancellation waits in the outbox.
 */
function mergeSale(local: Sale | undefined, remote: Sale): Sale {
  if (local && local.status === 'cancelled' && remote.status === 'completed') {
    return {
      ...remote,
      status: 'cancelled',
      cancelledAt: local.cancelledAt,
      cancelReason: local.cancelReason,
      cancelledByTerminalId: local.cancelledByTerminalId,
      cancelledByOperator: local.cancelledByOperator,
      updatedAt: local.updatedAt,
    };
  }
  return remote;
}

/** Writes what the server sent into the local database, all or nothing. */
export async function applyPull(response: PullResponse, now: ISODateTime): Promise<void> {
  await db.transaction(
    'rw',
    [
      db.settings,
      db.terminals,
      db.priceTiers,
      db.cashDays,
      db.sales,
      db.saleItems,
      db.payments,
      db.cashMovements,
    ],
    async () => {
      const { config } = response;
      if (config) {
        const identity = await getIdentity();
        if (identity) {
          await db.settings.put({
            key: SETTING_KEYS.identity,
            value: { ...identity, terminal: config.terminal } satisfies Identity,
          });
        }
        await db.terminals.clear();
        await db.terminals.bulkPut(config.terminals);
        // The list is always complete and it is the official one.
        const official = new Set(config.tiers.map((tier) => tier.id));
        await db.priceTiers.filter((tier) => !official.has(tier.id)).delete();
        await db.priceTiers.bulkPut(config.tiers);
        await db.settings.put({ key: SETTING_KEYS.shared, value: config.settings });
      }

      for (const day of response.days) {
        const local = await db.cashDays.get(day.id);
        // A closed day never reopens.
        if (local && local.closedAt !== null && day.closedAt === null) continue;
        await db.cashDays.put(day);
      }

      for (const bundle of response.sales) {
        const { sale, items, payments } = recordsFromBundle(bundle);
        await db.sales.put(mergeSale(await db.sales.get(sale.id), sale));
        await db.saleItems.where('saleId').equals(sale.id).delete();
        await db.payments.where('saleId').equals(sale.id).delete();
        await db.saleItems.bulkPut(items);
        await db.payments.bulkPut(payments);
      }

      if (response.movements.length > 0) await db.cashMovements.bulkPut(response.movements);

      await db.settings.bulkPut([
        { key: SETTING_KEYS.syncCursor, value: response.cursor },
        { key: SETTING_KEYS.lastSyncAt, value: now },
      ]);
    },
  );
}

/** The server's answer is about the batch as a whole, not about the connection. */
const isBatchRefusal = (status: number) => status === 400 || status === 413 || status === 500;

async function pushAll(identity: Identity, deps: SyncDeps): Promise<void> {
  let size = PUSH_MAX_OPS;
  for (;;) {
    const batch = await readyBatch(deps.now(), size);
    if (batch.length === 0) return;
    const waiting = await pendingCount();
    let response: PushResponse;
    try {
      response = await api.push(identity.token, {
        ops: batch.map((entry) => entry.op),
        pending: Math.max(0, waiting - batch.length),
        clientTime: deps.now(),
      });
    } catch (error) {
      if (error instanceof ApiError && isBatchRefusal(error.status)) {
        // Find the operation the server chokes on: send half as many, down to one.
        if (batch.length > 1) {
          size = Math.max(1, Math.floor(batch.length / 2));
          continue;
        }
        const outcome = await recordFailure(
          batch[0]!,
          `${error.status} ${error.code}`,
          deps.now(),
          error.status !== 500,
        );
        if (outcome === 'set-aside') continue;
      }
      throw error;
    }
    deps.onServerTime?.(response.serverTime);
    const done = await applyPushResults(batch, response.results, response.serverTime);
    if (done === 0) throw new Error('The server answered none of the operations sent');
  }
}

async function pullAll(identity: Identity, deps: SyncDeps): Promise<void> {
  // The limit only exists so that a faulty server cannot keep us here forever.
  for (let round = 0; round < 500; round += 1) {
    const cursor = await getSetting(SETTING_KEYS.syncCursor, 0);
    const response = await api.pull(identity.token, cursor, await pendingCount());
    deps.onServerTime?.(response.serverTime);
    await applyPull(response, deps.now());
    if (!response.hasMore) return;
    if (response.cursor <= cursor) throw new Error('The server did not advance the cursor');
  }
}

/**
 * Sends everything that is ready and receives everything that changed.
 * Throws when the server cannot be reached or refuses this terminal; whatever
 * was not confirmed stays in the outbox for the next round.
 */
export async function syncOnce(deps: SyncDeps): Promise<SyncOutcome> {
  const identity = await getIdentity();
  if (!identity) return 'unpaired';
  try {
    await pushAll(identity, deps);
    await pullAll(identity, deps);
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      const block: SyncBlock =
        error.code === 'terminal_revoked' ? 'terminal_revoked' : 'unauthorized';
      await db.settings.put({ key: SETTING_KEYS.syncBlocked, value: block });
    }
    throw error;
  }
  await db.settings.delete(SETTING_KEYS.syncBlocked);
  return 'synced';
}
