// The contract between a terminal and the server. Pure types and rules: the
// client (apps/web) and the Worker (apps/api) both import this file.
import { checkSalesIntegrity, type DaySummary, type IntegrityProblem } from './closing';
import type { SupportContact } from './support';
import type {
  CashDay,
  CashDayId,
  CashMovement,
  CashMovementType,
  Cents,
  ISODateTime,
  OpeningConflict,
  Payment,
  PaymentMethod,
  PriceTier,
  Sale,
  SaleItem,
  Terminal,
  UUID,
} from './types';

/**
 * A push carries at most this many operations. With 50, some took 13 ms of CPU
 * on Cloudflare (the free plan allows 10); a long queue just takes more rounds...
 */
export const PUSH_MAX_OPS = 20;
/** The first push of a round is small: a server that was idle is slower with its first request. */
export const PUSH_FIRST_OPS = 3;
/** ...and at most this many bytes of JSON. */
export const PUSH_MAX_BYTES = 256 * 1024;
/**
 * A pull returns at most this many sales (and movements); `hasMore` asks for
 * another round. Small pages keep each request (above all the first load of a
 * new computer) well inside the free plan's 10 ms of CPU. It must not go below
 * PUSH_MAX_OPS: rows written together are never split.
 */
export const PULL_MAX_ROWS = 50;
/** A sale waits this long in the outbox, so "Desfazer" can still erase it for real. */
export const SALE_HOLD_MS = 15_000;
/**
 * Without contact for this long, a terminal is "sem contato" on the closing
 * screen: four missed cycles. Whoever lost the internet a minute ago may already
 * hold sales nobody else knows about.
 */
export const TERMINAL_STALE_MS = 40_000;
/** Background cycle while online. */
export const SYNC_INTERVAL_MS = 10_000;
/**
 * The terminals record their contact only while somebody is looking at how they
 * stand (closing screen, panel): a sync cycle with nothing new writes nothing
 * (D1's free plan counts every row written, per account). Each look keeps the
 * window open this long.
 */
export const CONTACT_WINDOW_MS = 2 * 60_000;
/** Inside the window, a terminal writes its contact at most this often (half of TERMINAL_STALE_MS, give or take a cycle). */
export const CONTACT_REFRESH_MS = 15_000;
/**
 * Right after a window opens, a terminal that has not reported yet is "conferindo",
 * not "sem contato": it answers on its next cycle.
 */
export const CONTACT_CHECK_MS = 25_000;
/** Longest wait between tries: what was not sent only exists on this computer. */
export const SYNC_BACKOFF_MAX_MS = 60_000;
/** Something waiting to be sent for this long gets a warning nobody misses. */
export const SYNC_WARNING_AFTER_MS = 5 * 60_000;
/** Pull covers days opened this many days back (and any day still open). */
export const PULL_RECENT_DAYS = 3;
/**
 * A terminal may still send what belongs to a day this old (a computer that was
 * put away without internet). Older than this is refused and stays on that
 * computer's problems list, so a stolen computer cannot rewrite the past.
 */
export const LATE_RECORD_DAYS = 60;
/** Cancelling takes money out of a day that was already counted: a shorter time. */
export const LATE_CANCEL_DAYS = 7;
/** A terminal may open tomorrow's day only this close to midnight (clocks differ a little). */
export const NEXT_DAY_TOLERANCE_MS = 2 * 3_600_000;
/** Fixed application salt of the settings PIN (same as phase 1, so the hash is portable). */
export const PIN_SALT = 'caixa-bazar:pin:v1:';

// ---- Wire shapes ---------------------------------------------------------------

/** A sale as its own terminal sends it. The server takes the terminal from the token. */
export interface WireSale {
  id: UUID;
  cashDayId: CashDayId;
  number: number;
  operatorName: string;
  totalCents: Cents;
  itemCount: number;
  createdAt: ISODateTime;
}

export interface WireSaleItem {
  id: UUID;
  tierId: UUID | null;
  label: string;
  priceCents: Cents;
  qty: number;
  position: number;
}

export interface WirePayment {
  id: UUID;
  method: PaymentMethod;
  amountCents: Cents;
  receivedCents: Cents | null;
  changeCents: Cents | null;
  position: number;
}

export interface WireMovement {
  id: UUID;
  cashDayId: CashDayId;
  type: CashMovementType;
  amountCents: Cents;
  reason: string;
  operatorName: string;
  createdAt: ISODateTime;
}

export interface DayOpenOp {
  opId: UUID;
  type: 'day.open';
  dayId: CashDayId;
  openingFloatCents: Cents;
  openedBy: string;
  openedAt: ISODateTime;
}

/** The whole sale travels as one record: there is never a sale without its items. */
export interface SaleCreateOp {
  opId: UUID;
  type: 'sale.create';
  sale: WireSale;
  items: WireSaleItem[];
  payments: WirePayment[];
}

export interface SaleCancelOp {
  opId: UUID;
  type: 'sale.cancel';
  saleId: UUID;
  cancelledAt: ISODateTime;
  reason: string;
  operatorName: string;
}

export interface MovementCreateOp {
  opId: UUID;
  type: 'movement.create';
  movement: WireMovement;
}

export type SyncOp = DayOpenOp | SaleCreateOp | SaleCancelOp | MovementCreateOp;
export type SyncOpType = SyncOp['type'];

export type RejectReason =
  /** The payload does not pass the shared schema or the numbers do not add up. */
  | 'invalid'
  /** The cash day was never opened on the server. */
  | 'unknown_day'
  /** Cancelling a sale the server has never seen. */
  | 'unknown_sale'
  /** A cash day in the future: the computer's clock is wrong. */
  | 'future_day'
  /** A cash day too far in the past to be changed by a terminal. */
  | 'old_day';

export type OpResult =
  | { opId: UUID; status: 'ok' }
  | { opId: UUID; status: 'rejected'; reason: RejectReason; detail: string }
  /** The id already exists with different content; the server keeps what it has. */
  | { opId: UUID; status: 'conflict'; detail: string; current: unknown };

export interface PushRequest {
  ops: SyncOp[];
  /** Operations still waiting on this terminal after this batch (shown on the closing screen). */
  pending: number;
  clientTime: ISODateTime;
}

export interface PushResponse {
  results: OpResult[];
  serverTime: ISODateTime;
}

/** A sale as the server returns it, from any terminal. */
export interface SaleBundle {
  sale: Sale;
  items: WireSaleItem[];
  payments: WirePayment[];
}

export interface ServerCashDay extends CashDay {
  openingConflicts: OpeningConflict[];
}

/** Settings managed in the admin panel that every terminal receives. */
export interface SharedSettings {
  /**
   * SHA-256 (hex) of PIN_SALT + PIN, as in phase 1; '' while nobody chose one
   * (the terminal then uses its default). The PIN only prevents accidental changes.
   */
  pinHash: string;
  /** Name printed on tags, labels, reports and the day summary. */
  storeName: string;
  contacts: TagContacts;
  tagWidthMm: number;
  tagHeightMm: number;
  /** Who to call when something breaks ("?" screen and printed guide). Empty by default. */
  support: SupportContact;
}

export interface TagContacts {
  whatsapp: string;
  facebook: string;
  instagram: string;
}

/** Shown until the panel says otherwise; the panel can change it without touching the code. */
export const DEFAULT_STORE_NAME = 'Bazar Casa Transitória';
export const STORE_NAME_MAX = 40;

/** Example contacts, printed on the back of the tag until the panel says otherwise. */
export const DEFAULT_CONTACTS: TagContacts = {
  whatsapp: '(11) 90000-0000',
  facebook: 'Seu Bazar',
  instagram: 'seu.bazar',
};
/** Size of the tag the bazaar already uses, in mm. */
export const DEFAULT_TAG_SIZE = { widthMm: 49.8, heightMm: 84.9 };

/** What changes rarely. Sent only when something in it changed since the cursor. */
export interface PullConfig {
  /** This terminal (so a rename reaches it). */
  terminal: Terminal;
  terminals: Terminal[];
  /** Always the full list: it is small and it is the official one. */
  tiers: PriceTier[];
  settings: SharedSettings;
}

export interface ClosedBefore {
  id: CashDayId;
  closedAt: ISODateTime;
  closedBy: string | null;
}

export interface PullResponse {
  serverTime: ISODateTime;
  /** Pass it as `since` next time. */
  cursor: number;
  hasMore: boolean;
  /** null = nothing changed in tiers, terminals or settings since the cursor. */
  config: PullConfig | null;
  days: ServerCashDay[];
  /**
   * Days older than PULL_RECENT_DAYS closed since the cursor. Only the fact, not
   * the amounts: a terminal that was away must stop treating them as open.
   */
  closedBefore: ClosedBefore[];
  sales: SaleBundle[];
  movements: CashMovement[];
}

/** How each terminal stands, for the closing screen. */
export interface TerminalStatus {
  terminalId: UUID;
  name: string;
  shortCode: string;
  lastSeenAt: ISODateTime | null;
  /** What it said it still had to send, the last time it spoke. */
  pendingCount: number;
  /** It closed the app cleanly after its last contact. */
  leftAt: ISODateTime | null;
  /** False after it was removed in the panel: it cannot send anything any more. */
  active: boolean;
  /**
   * No contact since before the day was opened. Most likely it was not used,
   * but it may have been selling without internet: only a person knows.
   */
  absent: boolean;
  /**
   * Somebody just started looking and it has not reported since: it is asked to,
   * and answers within a cycle. Optional only because older servers did not send it.
   */
  checking?: boolean;
}

/** Answer of `GET /api/days/:id/status`: the day and how each terminal stands. */
export interface DayStatusResponse {
  day: ServerCashDay;
  terminals: TerminalStatus[];
  serverTime: ISODateTime;
}

/** Answer of the closing preview and of the closing itself: the same, plus the consolidated totals. */
export interface DaySummaryResponse extends DayStatusResponse {
  summary: DaySummary;
}

export type TerminalReadiness = 'ready' | 'pending' | 'checking' | 'stale' | 'absent';

/**
 * `ready`: nothing to send and either in contact right now or it left cleanly.
 * `pending`: it said it still has operations to send.
 * `checking`: asked a moment ago to report; it answers within a cycle.
 * `stale`: no contact for a while and we cannot know what it holds.
 * `absent`: no contact at all on this day.
 */
export function terminalReadiness(status: TerminalStatus, now: ISODateTime): TerminalReadiness {
  if (status.pendingCount > 0) return 'pending';
  if (status.checking === true) return 'checking';
  if (status.absent) return 'absent';
  if (status.leftAt !== null && status.lastSeenAt !== null && status.leftAt >= status.lastSeenAt) {
    return 'ready';
  }
  if (status.lastSeenAt === null) return 'stale';
  return Date.parse(now) - Date.parse(status.lastSeenAt) > TERMINAL_STALE_MS ? 'stale' : 'ready';
}

/**
 * Terminals that prevent a plain closing (it can still be closed with an explicit
 * confirmation). An absent one does not: the screen asks whether it was used.
 */
export function closeBlockers(
  statuses: readonly TerminalStatus[],
  now: ISODateTime,
): TerminalStatus[] {
  return statuses.filter((status) => {
    const readiness = terminalReadiness(status, now);
    return readiness === 'pending' || readiness === 'stale' || readiness === 'checking';
  });
}

// ---- Conversions -----------------------------------------------------------------

export function toWireSale(sale: Sale): WireSale {
  return {
    id: sale.id,
    cashDayId: sale.cashDayId,
    number: sale.number,
    operatorName: sale.operatorName,
    totalCents: sale.totalCents,
    itemCount: sale.itemCount,
    createdAt: sale.createdAt,
  };
}

export function toWireItem(item: SaleItem): WireSaleItem {
  return {
    id: item.id,
    tierId: item.tierId,
    label: item.label,
    priceCents: item.priceCents,
    qty: item.qty,
    position: item.position,
  };
}

export function toWirePayment(payment: Payment): WirePayment {
  return {
    id: payment.id,
    method: payment.method,
    amountCents: payment.amountCents,
    receivedCents: payment.receivedCents,
    changeCents: payment.changeCents,
    position: payment.position,
  };
}

export function saleCreateOp(
  opId: UUID,
  sale: Sale,
  items: readonly SaleItem[],
  payments: readonly Payment[],
): SaleCreateOp {
  return {
    opId,
    type: 'sale.create',
    sale: toWireSale(sale),
    items: [...items].sort((a, b) => a.position - b.position).map(toWireItem),
    payments: [...payments].sort((a, b) => a.position - b.position).map(toWirePayment),
  };
}

export function toWireMovement(movement: CashMovement): WireMovement {
  return {
    id: movement.id,
    cashDayId: movement.cashDayId,
    type: movement.type,
    amountCents: movement.amountCents,
    reason: movement.reason,
    operatorName: movement.operatorName,
    createdAt: movement.createdAt,
  };
}

/** Local records of a sale received from the server. */
export function recordsFromBundle(bundle: SaleBundle): {
  sale: Sale;
  items: SaleItem[];
  payments: Payment[];
} {
  const { sale } = bundle;
  const meta = { createdAt: sale.createdAt, updatedAt: sale.updatedAt, syncedAt: sale.syncedAt };
  return {
    sale,
    items: bundle.items.map((item) => ({ ...item, saleId: sale.id, ...meta })),
    payments: bundle.payments.map((payment) => ({ ...payment, saleId: sale.id, ...meta })),
  };
}

/**
 * Why a sale must be refused, or [] when it is consistent: items and payments
 * add up to the total, the piece count matches and change only exists on cash.
 * The same check the terminal runs on its own database (closing.ts).
 */
export function saleBundleProblems(
  op: Pick<SaleCreateOp, 'sale' | 'items' | 'payments'>,
): IntegrityProblem[] {
  const stub = { createdAt: op.sale.createdAt, updatedAt: op.sale.createdAt, syncedAt: null };
  const sale: Sale = {
    ...op.sale,
    terminalId: '',
    terminalCode: '',
    status: 'completed',
    cancelledAt: null,
    cancelReason: null,
    cancelledByTerminalId: null,
    cancelledByOperator: null,
    lateAfterClose: false,
    updatedAt: op.sale.createdAt,
    syncedAt: null,
  };
  const items = op.items.map((item) => ({ ...item, saleId: sale.id, ...stub }));
  const payments = op.payments.map((payment) => ({ ...payment, saleId: sale.id, ...stub }));
  return [...new Set(checkSalesIntegrity([sale], items, payments).map((issue) => issue.problem))];
}

/** One-way transitions: a cancelled sale never goes back, a closed day never reopens. */
export function canCancel(sale: Pick<Sale, 'status'>): boolean {
  return sale.status === 'completed';
}

/** True when a create for an existing sale id carries the same sale (a harmless resend). */
export function sameSale(stored: Sale, incoming: WireSale): boolean {
  return (
    stored.cashDayId === incoming.cashDayId &&
    stored.number === incoming.number &&
    stored.totalCents === incoming.totalCents &&
    stored.itemCount === incoming.itemCount &&
    stored.createdAt === incoming.createdAt
  );
}
