/**
 * IndexedDB schema (Dexie).
 *
 * HOW TO CREATE VERSION 2
 * -----------------------
 * 1. Never edit `version(1)`. Add a new block below it:
 *
 *      this.version(2)
 *        .stores({ sales: 'id, sessionId, [sessionId+number], createdAt, status, newIndex' })
 *        .upgrade(async (tx) => {
 *          await tx.table('sales').toCollection().modify((sale) => { sale.newField = defaultValue; });
 *        });
 *
 *    `stores()` only lists the tables whose indexes changed. Fields that are
 *    not indexed do not need to be declared; `upgrade()` fills them in old records.
 * 2. Bump `DB_SCHEMA_VERSION` here and `BACKUP_SCHEMA_VERSION` in
 *    packages/domain/src/backup.ts to the same number (a test checks they match).
 * 3. Backups carry `schemaVersion`. Teach `validateBackup` (packages/domain/src/backup.ts)
 *    to accept version 1 files and convert them to the version 2 shape, so old
 *    backup files keep working. A file with a version higher than the app
 *    knows is always refused.
 * 4. Add the new fields to the types in packages/domain/src/types.ts and to the backup
 *    shapes, and add an integration test that opens a version 1 database and
 *    checks the upgraded data.
 *
 * Note on `closedAt`: IndexedDB does not index null, so the open session
 * (closedAt === null) is found by scanning the few existing sessions; the
 * index only serves closed sessions.
 */
import Dexie, { type EntityTable, type Table } from 'dexie';
import type {
  Cart,
  CashSession,
  ISODateTime,
  LabelTemplate,
  Payment,
  PriceTier,
  Sale,
  SaleItem,
  Setting,
} from '@caixa/domain/v1/types';

export const DB_NAME = 'caixa-bazar';
export const DB_SCHEMA_VERSION = 1;
export const DRAFT_ID = 'current';

export interface DraftRecord {
  id: typeof DRAFT_ID;
  cart: Cart;
  updatedAt: ISODateTime;
}

export class CaixaDb extends Dexie {
  priceTiers!: EntityTable<PriceTier, 'id'>;
  cashSessions!: EntityTable<CashSession, 'id'>;
  sales!: EntityTable<Sale, 'id'>;
  saleItems!: EntityTable<SaleItem, 'id'>;
  payments!: EntityTable<Payment, 'id'>;
  draftCart!: EntityTable<DraftRecord, 'id'>;
  settings!: Table<Setting, string>;
  labelTemplates!: EntityTable<LabelTemplate, 'id'>;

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
  }
}

export const db = new CaixaDb();

export const newId = (): string => crypto.randomUUID();
