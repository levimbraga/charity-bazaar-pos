// Domain types. Pure data: no React, no Dexie.

/** Integer number of cents, always >= 0. Never use floats for money. */
export type Cents = number;
/** `Date.prototype.toISOString()` output, always UTC. */
export type ISODateTime = string;
export type UUID = string;
/** Local calendar day, `YYYY-MM-DD`. */
export type DayKey = string;

export type PaymentMethod = 'cash' | 'debit' | 'credit' | 'pix';
export const PAYMENT_METHODS: readonly PaymentMethod[] = ['cash', 'debit', 'credit', 'pix'];

export type TierColorKey =
  'blue' | 'red' | 'green' | 'purple' | 'orange' | 'teal' | 'amber' | 'pink' | 'slate' | 'indigo';

/** `day-2026-12-07`: the local calendar day in São Paulo. One cash day per working day, shared by every terminal. */
export type CashDayId = string;

export interface SyncMeta {
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
  /** When the server confirmed this record; null while it only exists on this computer. */
  syncedAt: ISODateTime | null;
}

/** A computer of the checkout. The short code ("A", "B"...) prefixes its sale numbers. */
export interface Terminal {
  id: UUID;
  name: string;
  shortCode: string;
  active: boolean;
  pairedAt: ISODateTime;
}

export interface CardMachineTotal {
  label: string;
  totalCents: Cents;
}

/**
 * One working day of the bazaar: a single cash drawer shared by all terminals.
 * It replaces the per-computer cash session of phase 1.
 */
export interface CashDay {
  id: CashDayId;
  openingFloatCents: Cents;
  openedBy: string;
  openedAt: ISODateTime;
  openedByTerminalId: UUID;
  closedAt: ISODateTime | null;
  closedBy: string | null;
  /** null when the day was closed from the admin panel. */
  closedByTerminalId: UUID | null;
  /** null while open, and also when a forgotten day was closed without counting the drawer. */
  countedCashCents: Cents | null;
  cardMachineTotals: CardMachineTotal[];
  pixCheckedCents: Cents | null;
  closingNotes: string;
  /** How many times the drawer was counted again after the expected amount was shown. */
  recounts: number;
  /** Closed while some terminal still had sales to send. */
  forcedClose: boolean;
  /** When the server confirmed the opening; null while it only exists on this computer. */
  syncedAt: ISODateTime | null;
}

/** Another terminal opened the same day with a different opening float (the first one wins). */
export interface OpeningConflict {
  terminalId: UUID;
  terminalCode: string;
  openedBy: string;
  openedAt: ISODateTime;
  openingFloatCents: Cents;
}

export type CashMovementType = 'withdrawal' | 'deposit';

/** Money taken out of the drawer ("sangria") or put into it ("reforço de troco") during the day. */
export interface CashMovement extends SyncMeta {
  id: UUID;
  cashDayId: CashDayId;
  terminalId: UUID;
  terminalCode: string;
  type: CashMovementType;
  amountCents: Cents;
  reason: string;
  operatorName: string;
  /** It reached the server after the day was closed. */
  lateAfterClose: boolean;
}

export interface PriceTier extends SyncMeta {
  id: UUID;
  /** 'BZ001'. Immutable once created; never reused. */
  code: string;
  label: string;
  priceCents: Cents;
  colorKey: TierColorKey;
  active: boolean;
  sortOrder: number;
  /** True for seeded tiers until someone edits them. */
  isExample: boolean;
}

/** Phase 1 only: the per-computer cash session. Kept to read old local data. */
export interface CashSession extends SyncMeta {
  id: UUID;
  registerName: string;
  operatorName: string;
  openedAt: ISODateTime;
  openingFloatCents: Cents;
  closedAt: ISODateTime | null;
  countedCashCents: Cents | null;
  closingNotes: string;
  /** Starts at 1. */
  nextSaleNumber: number;
}

export type SaleStatus = 'completed' | 'cancelled';

export interface Sale extends SyncMeta {
  id: UUID;
  /** The cash day that was open on the terminal when the sale was made. */
  cashDayId: CashDayId;
  terminalId: UUID;
  /** Frozen at sale time: "B". */
  terminalCode: string;
  /** Sequential per terminal within the day. Shown as "B-17". */
  number: number;
  operatorName: string;
  totalCents: Cents;
  /** Sum of item quantities. */
  itemCount: number;
  status: SaleStatus;
  cancelledAt: ISODateTime | null;
  cancelReason: string | null;
  cancelledByTerminalId: UUID | null;
  cancelledByOperator: string | null;
  /** The sale (or its cancellation) reached the server after the day was closed. */
  lateAfterClose: boolean;
}

export interface SaleItem extends SyncMeta {
  id: UUID;
  saleId: UUID;
  /** null = custom amount ("avulso"). */
  tierId: UUID | null;
  /** Frozen at sale time. */
  label: string;
  /** Frozen at sale time. */
  priceCents: Cents;
  qty: number;
  /** Order in which the item entered the sale (0-based). */
  position: number;
}

export interface Payment extends SyncMeta {
  id: UUID;
  saleId: UUID;
  method: PaymentMethod;
  /** How much of the sale this payment settles (> 0). Cash is net of change. */
  amountCents: Cents;
  /** Cash only. */
  receivedCents: Cents | null;
  /** Cash only. */
  changeCents: Cents | null;
  /** Order in which the payment was added (0-based). */
  position: number;
}

// Cart (a draft, not yet a sale)
export interface CartLine {
  lineId: string;
  tierId: UUID | null;
  label: string;
  priceCents: Cents;
  qty: number;
}

export interface DraftPayment {
  method: PaymentMethod;
  amountCents: Cents;
  receivedCents: Cents | null;
  changeCents: Cents | null;
}

export interface Cart {
  lines: CartLine[];
  payments: DraftPayment[];
}

export interface LabelTemplate {
  id: string;
  name: string;
  pageWidthMm: number;
  pageHeightMm: number;
  marginTopMm: number;
  marginLeftMm: number;
  labelWidthMm: number;
  labelHeightMm: number;
  /** Horizontal space between labels. */
  gapXMm: number;
  gapYMm: number;
  columns: number;
  rows: number;
  /** Printer fine-tuning (default 0). */
  offsetXMm: number;
  offsetYMm: number;
  isDefault: boolean;
}

export interface Setting {
  key: string;
  value: unknown;
}

export interface BackupData {
  terminal: Terminal | null;
  priceTiers: PriceTier[];
  cashDays: CashDay[];
  sales: Sale[];
  saleItems: SaleItem[];
  payments: Payment[];
  cashMovements: CashMovement[];
  settings: Setting[];
  labelTemplates: LabelTemplate[];
  /** Operations not yet confirmed by the server when the file was made. */
  pendingOperations: unknown[];
  /** Phase 1 data found on this computer, untouched. */
  legacy: Record<string, unknown[]>;
}

export interface BackupFile {
  app: 'caixa-bazar';
  schemaVersion: number;
  exportedAt: ISODateTime;
  appVersion: string;
  data: BackupData;
}
