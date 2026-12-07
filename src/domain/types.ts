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

export interface SyncMeta {
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
  /** Always null for now: reserved for the future cloud sync. */
  syncedAt: ISODateTime | null;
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
  sessionId: UUID;
  /** Sequential within the session. */
  number: number;
  totalCents: Cents;
  /** Sum of item quantities. */
  itemCount: number;
  status: SaleStatus;
  cancelledAt: ISODateTime | null;
  cancelReason: string | null;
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
  priceTiers: PriceTier[];
  cashSessions: CashSession[];
  sales: Sale[];
  saleItems: SaleItem[];
  payments: Payment[];
  settings: Setting[];
  labelTemplates: LabelTemplate[];
}

export interface BackupFile {
  app: 'caixa-bazar';
  schemaVersion: number;
  exportedAt: ISODateTime;
  appVersion: string;
  data: BackupData;
}
