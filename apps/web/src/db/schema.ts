/**
 * IndexedDB schema (Dexie) of one terminal.
 *
 * Since phase 2 the server is the source of truth. This database is the
 * terminal's working copy: it sells without internet, keeps every operation in
 * the `outbox` until the server confirms it, and mirrors what the other
 * terminals did (received by `pull`).
 *
 * HOW TO CREATE THE NEXT VERSION
 * ------------------------------
 * 1. Never edit an existing `version(n)` block. Add a new one below the last:
 *
 *      this.version(3)
 *        .stores({ sales: 'id, cashDayId, [cashDayId+terminalId+number], createdAt, newIndex' })
 *        .upgrade(async (tx) => {
 *          await tx.table('sales').toCollection().modify((sale) => { sale.newField = defaultValue; });
 *        });
 *
 *    `stores()` only lists the tables whose indexes changed (`null` removes a
 *    table). A removed table can still be read inside `upgrade()`.
 * 2. Bump `DB_SCHEMA_VERSION` here and `BACKUP_SCHEMA_VERSION` in
 *    packages/domain/src/backup.ts to the same number (a test checks they match).
 * 3. Add an integration test that opens a database of the previous version and
 *    checks the upgraded data (see migration.test.ts).
 *
 * Version 1 was phase 1: one cash session per computer and nothing else. Its
 * records are not converted (a session is not a cash day): the upgrade moves
 * them, untouched, to the `legacy*` tables, where the backup still finds them.
 */
import Dexie, { type EntityTable, type Table } from 'dexie';
import type { ServerCashDay, SyncOp } from '@charity-bazaar-pos/domain/sync';
import type {
  Cart,
  CashMovement,
  ISODateTime,
  LabelTemplate,
  Payment,
  PriceTier,
  Sale,
  SaleItem,
  Setting,
  Terminal,
  UUID,
} from '@charity-bazaar-pos/domain/types';

export const DB_NAME = 'caixa-bazar';
export const DB_SCHEMA_VERSION = 2;
export const DRAFT_ID = 'current';

export interface DraftRecord {
  id: typeof DRAFT_ID;
  cart: Cart;
  updatedAt: ISODateTime;
}

/** An operation waiting for the server. Sent in `seq` order, never skipped. */
export interface OutboxEntry {
  /** Assigned by the database. */
  seq?: number;
  opId: UUID;
  op: SyncOp;
  /** The sale, movement or day the operation is about. */
  ref: string;
  createdAt: ISODateTime;
  /** A sale just made waits until this instant, so "Desfazer" can still erase it for real. */
  notBefore: ISODateTime | null;
  /** How many times the server failed on this operation alone. */
  attempts: number;
  /** The server did not know its cash day, so the opening was put in the queue again (once). */
  reopened?: boolean;
}

/** An operation the server refused. Never dropped: it stays here, visible, until someone looks at it. */
export interface SyncProblem {
  opId: UUID;
  op: SyncOp;
  ref: string;
  status: 'rejected' | 'conflict' | 'failed';
  reason: string;
  detail: string;
  at: ISODateTime;
}

export const LEGACY_TABLES = [
  'legacyCashSessions',
  'legacySales',
  'legacySaleItems',
  'legacyPayments',
  'legacyPriceTiers',
] as const;

export class CaixaDb extends Dexie {
  priceTiers!: EntityTable<PriceTier, 'id'>;
  terminals!: EntityTable<Terminal, 'id'>;
  cashDays!: EntityTable<ServerCashDay, 'id'>;
  sales!: EntityTable<Sale, 'id'>;
  saleItems!: EntityTable<SaleItem, 'id'>;
  payments!: EntityTable<Payment, 'id'>;
  cashMovements!: EntityTable<CashMovement, 'id'>;
  outbox!: EntityTable<OutboxEntry, 'seq'>;
  syncProblems!: EntityTable<SyncProblem, 'opId'>;
  draftCart!: EntityTable<DraftRecord, 'id'>;
  settings!: Table<Setting, string>;
  labelTemplates!: EntityTable<LabelTemplate, 'id'>;
  legacyCashSessions!: Table<unknown, string>;
  legacySales!: Table<unknown, string>;
  legacySaleItems!: Table<unknown, string>;
  legacyPayments!: Table<unknown, string>;
  legacyPriceTiers!: Table<unknown, string>;

  constructor(name: string = DB_NAME) {
    // 'strict': a sale is on disk before "Venda registrada" appears, even if the power fails right after.
    super(name, { chromeTransactionDurability: 'strict' });
    this.version(1).stores({
      priceTiers: 'id, &code, sortOrder, active',
      cashSessions: 'id, openedAt, closedAt',
      sales: 'id, sessionId, [sessionId+number], createdAt, status',
      saleItems: 'id, saleId',
      payments: 'id, saleId, method',
      draftCart: 'id',
      settings: 'key',
      labelTemplates: 'id',
    });
    this.version(2)
      .stores({
        cashSessions: null,
        terminals: 'id',
        cashDays: 'id',
        sales: 'id, cashDayId, [cashDayId+terminalId+number], createdAt',
        cashMovements: 'id, cashDayId',
        outbox: '++seq, &opId, ref',
        syncProblems: 'opId, at',
        legacyCashSessions: 'id',
        legacySales: 'id',
        legacySaleItems: 'id',
        legacyPayments: 'id',
        legacyPriceTiers: 'id',
      })
      .upgrade(async (tx) => {
        // Phase 1 data is kept as it was, out of the way. Nothing is deleted for good.
        const moves: [from: string, to: string][] = [
          ['cashSessions', 'legacyCashSessions'],
          ['sales', 'legacySales'],
          ['saleItems', 'legacySaleItems'],
          ['payments', 'legacyPayments'],
          // The example tiers of phase 1: the official ones now come from the server.
          ['priceTiers', 'legacyPriceTiers'],
        ];
        for (const [from, to] of moves) {
          const rows = await tx.table(from).toArray();
          if (rows.length > 0) await tx.table(to).bulkPut(rows);
          await tx.table(from).clear();
        }
        // The sale in progress (draftCart) stays: its lines carry their own label and price.
        // The register name became the terminal name, given when the computer is paired.
        await tx.table('settings').bulkDelete(['registerName']);
      });
  }
}

/**
 * The database of this terminal. Tests that simulate several terminals in one
 * process point it to another database with `setDatabase` (a live binding:
 * every repository sees the change).
 */
export let db = new CaixaDb();

/** Tests only. */
export function setDatabase(next: CaixaDb): void {
  db = next;
}

export const newId = (): string => crypto.randomUUID();
