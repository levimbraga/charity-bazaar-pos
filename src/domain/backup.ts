import { fileStamp } from './dates';
import { InvalidBackupError } from './errors';
import { templateProblems } from './labels';
import { isCents } from './money';
import { isTierColorKey } from './tiers';
import type { BackupData, BackupFile, ISODateTime, LabelTemplate } from './types';

export const BACKUP_APP = 'caixa-bazar';
/**
 * Version of the backup format = version of the Dexie schema (src/db/schema.ts).
 * When the schema changes, bump both and add a step to `migrateBackup`.
 */
export const BACKUP_SCHEMA_VERSION = 1;

export const BACKUP_TABLES = [
  'priceTiers',
  'cashSessions',
  'sales',
  'saleItems',
  'payments',
  'settings',
  'labelTemplates',
] as const satisfies readonly (keyof BackupData)[];

export function serializeBackup(
  data: BackupData,
  info: { exportedAt: ISODateTime; appVersion: string },
): BackupFile {
  return {
    app: BACKUP_APP,
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt: info.exportedAt,
    appVersion: info.appVersion,
    data,
  };
}

/** `bazar-backup-2026-12-14-1600.json` (local time). */
export function backupFileName(now: ISODateTime, timeZone?: string): string {
  return `bazar-backup-${fileStamp(now, timeZone)}.json`;
}

export interface BackupSummary {
  exportedAt: ISODateTime;
  appVersion: string;
  sessions: number;
  sales: number;
  items: number;
  payments: number;
  tiers: number;
  templates: number;
}

export function summarizeBackup(backup: BackupFile): BackupSummary {
  return {
    exportedAt: backup.exportedAt,
    appVersion: backup.appVersion,
    sessions: backup.data.cashSessions.length,
    sales: backup.data.sales.length,
    items: backup.data.saleItems.length,
    payments: backup.data.payments.length,
    tiers: backup.data.priceTiers.length,
    templates: backup.data.labelTemplates.length,
  };
}

// --- validation -------------------------------------------------------------

type Check = (value: unknown) => boolean;
type Shape = Record<string, Check>;

const isString: Check = (v) => typeof v === 'string';
const isNonEmptyString: Check = (v) => typeof v === 'string' && v.length > 0;
const isBoolean: Check = (v) => typeof v === 'boolean';
const isIso: Check = (v) => typeof v === 'string' && !Number.isNaN(Date.parse(v));
const isPositiveInt: Check = (v) => typeof v === 'number' && Number.isInteger(v) && v >= 1;
const isIndex: Check = (v) => typeof v === 'number' && Number.isInteger(v) && v >= 0;
const isFiniteNumber: Check = (v) => typeof v === 'number' && Number.isFinite(v);
const isPositiveCents: Check = (v) => isCents(v) && v > 0;
const nullable =
  (check: Check): Check =>
  (v) =>
    v === null || check(v);
const oneOf =
  (...values: string[]): Check =>
  (v) =>
    typeof v === 'string' && values.includes(v);

const syncMeta: Shape = { createdAt: isIso, updatedAt: isIso, syncedAt: nullable(isIso) };

const SHAPES: Record<Exclude<(typeof BACKUP_TABLES)[number], 'settings'>, Shape> = {
  priceTiers: {
    id: isNonEmptyString,
    code: isNonEmptyString,
    label: isString,
    priceCents: isPositiveCents,
    colorKey: isTierColorKey,
    active: isBoolean,
    sortOrder: isFiniteNumber,
    isExample: isBoolean,
    ...syncMeta,
  },
  cashSessions: {
    id: isNonEmptyString,
    registerName: isString,
    operatorName: isString,
    openedAt: isIso,
    openingFloatCents: isCents,
    closedAt: nullable(isIso),
    countedCashCents: nullable(isCents),
    closingNotes: isString,
    nextSaleNumber: isPositiveInt,
    ...syncMeta,
  },
  sales: {
    id: isNonEmptyString,
    sessionId: isNonEmptyString,
    number: isPositiveInt,
    totalCents: isCents,
    itemCount: isPositiveInt,
    status: oneOf('completed', 'cancelled'),
    cancelledAt: nullable(isIso),
    cancelReason: nullable(isString),
    ...syncMeta,
  },
  saleItems: {
    id: isNonEmptyString,
    saleId: isNonEmptyString,
    tierId: nullable(isNonEmptyString),
    label: isString,
    priceCents: isPositiveCents,
    qty: isPositiveInt,
    position: isIndex,
    ...syncMeta,
  },
  payments: {
    id: isNonEmptyString,
    saleId: isNonEmptyString,
    method: oneOf('cash', 'debit', 'credit', 'pix'),
    amountCents: isPositiveCents,
    receivedCents: nullable(isCents),
    changeCents: nullable(isCents),
    position: isIndex,
    ...syncMeta,
  },
  labelTemplates: {
    id: isNonEmptyString,
    name: isString,
    pageWidthMm: isFiniteNumber,
    pageHeightMm: isFiniteNumber,
    marginTopMm: isFiniteNumber,
    marginLeftMm: isFiniteNumber,
    labelWidthMm: isFiniteNumber,
    labelHeightMm: isFiniteNumber,
    gapXMm: isFiniteNumber,
    gapYMm: isFiniteNumber,
    columns: isPositiveInt,
    rows: isPositiveInt,
    offsetXMm: isFiniteNumber,
    offsetYMm: isFiniteNumber,
    isDefault: isBoolean,
  },
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Validates each record and returns clean copies holding only the known fields. */
function readTable<T>(data: Record<string, unknown>, table: string, shape: Shape): T[] {
  const rows = data[table];
  if (!Array.isArray(rows)) throw new InvalidBackupError('missing_table', table);
  return rows.map((row, index) => {
    if (!isRecord(row)) throw new InvalidBackupError('bad_record', `${table}[${index}]`);
    const clean: Record<string, unknown> = {};
    for (const [field, check] of Object.entries(shape)) {
      if (!check(row[field])) {
        throw new InvalidBackupError('bad_record', `${table}[${index}].${field}`);
      }
      clean[field] = row[field];
    }
    return clean as T;
  });
}

function assertUniqueIds(table: string, rows: readonly { id?: string; key?: string }[]): void {
  const seen = new Set<string>();
  for (const row of rows) {
    const id = row.id ?? row.key ?? '';
    if (seen.has(id)) throw new InvalidBackupError('duplicate_id', `${table}: ${id}`);
    seen.add(id);
  }
}

/**
 * Checks an untrusted, already parsed backup. Throws InvalidBackupError and
 * never returns a partially valid file: restoring is all or nothing.
 */
export function validateBackup(raw: unknown): BackupFile {
  if (!isRecord(raw)) throw new InvalidBackupError('not_object');
  if (raw.app !== BACKUP_APP) throw new InvalidBackupError('wrong_app');
  if (raw.schemaVersion !== BACKUP_SCHEMA_VERSION) {
    throw new InvalidBackupError('unknown_version', String(raw.schemaVersion));
  }
  if (!isIso(raw.exportedAt)) throw new InvalidBackupError('bad_record', 'exportedAt');
  if (!isString(raw.appVersion)) throw new InvalidBackupError('bad_record', 'appVersion');
  if (!isRecord(raw.data)) throw new InvalidBackupError('missing_table', 'data');
  const source = raw.data;

  const settingsRaw = source.settings;
  if (!Array.isArray(settingsRaw)) throw new InvalidBackupError('missing_table', 'settings');
  const settings = settingsRaw.map((row, index) => {
    if (!isRecord(row) || !isNonEmptyString(row.key) || !('value' in row)) {
      throw new InvalidBackupError('bad_record', `settings[${index}]`);
    }
    return { key: row.key as string, value: row.value };
  });

  const data: BackupData = {
    priceTiers: readTable(source, 'priceTiers', SHAPES.priceTiers),
    cashSessions: readTable(source, 'cashSessions', SHAPES.cashSessions),
    sales: readTable(source, 'sales', SHAPES.sales),
    saleItems: readTable(source, 'saleItems', SHAPES.saleItems),
    payments: readTable(source, 'payments', SHAPES.payments),
    settings,
    labelTemplates: readTable(source, 'labelTemplates', SHAPES.labelTemplates),
  };

  for (const table of BACKUP_TABLES) assertUniqueIds(table, data[table]);

  const codes = new Set<string>();
  for (const tier of data.priceTiers) {
    if (codes.has(tier.code)) throw new InvalidBackupError('duplicate_id', `code ${tier.code}`);
    codes.add(tier.code);
  }
  if (data.cashSessions.filter((session) => session.closedAt === null).length > 1) {
    throw new InvalidBackupError('bad_record', 'more than one open session');
  }
  data.labelTemplates.forEach((template: LabelTemplate, index) => {
    if (templateProblems(template).length > 0) {
      throw new InvalidBackupError('bad_record', `labelTemplates[${index}]`);
    }
  });

  // Referential integrity: item/payment -> sale -> session; item -> tier.
  const sessionIds = new Set(data.cashSessions.map((session) => session.id));
  const saleIds = new Set(data.sales.map((sale) => sale.id));
  const tierIds = new Set(data.priceTiers.map((tier) => tier.id));
  for (const sale of data.sales) {
    if (!sessionIds.has(sale.sessionId)) {
      throw new InvalidBackupError('broken_reference', `sale ${sale.id} -> session`);
    }
  }
  for (const item of data.saleItems) {
    if (!saleIds.has(item.saleId)) {
      throw new InvalidBackupError('broken_reference', `item ${item.id} -> sale`);
    }
    if (item.tierId !== null && !tierIds.has(item.tierId)) {
      throw new InvalidBackupError('broken_reference', `item ${item.id} -> tier`);
    }
  }
  for (const payment of data.payments) {
    if (!saleIds.has(payment.saleId)) {
      throw new InvalidBackupError('broken_reference', `payment ${payment.id} -> sale`);
    }
  }

  return {
    app: BACKUP_APP,
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt: raw.exportedAt as ISODateTime,
    appVersion: raw.appVersion as string,
    data,
  };
}

/** Parses and validates the text of a backup file. */
export function parseBackup(text: string): BackupFile {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new InvalidBackupError('not_json');
  }
  return validateBackup(raw);
}
