// Database rows (snake_case, 0/1 flags) to the domain's shapes.
import type { DayOpening } from '@charity-bazaar-pos/domain/cashDay';
import { openingConflicts } from '@charity-bazaar-pos/domain/cashDay';
import {
  CONTACT_CHECK_MS,
  CONTACT_REFRESH_MS,
  type ServerCashDay,
  type TerminalStatus,
  type WirePayment,
  type WireSaleItem,
} from '@charity-bazaar-pos/domain/sync';
import type {
  CardMachineTotal,
  CashMovement,
  Payment,
  PriceTier,
  Sale,
  Terminal,
} from '@charity-bazaar-pos/domain/types';

export interface TerminalRow {
  id: string;
  name: string;
  short_code: string;
  active: number;
  paired_at: string;
  last_seen_at: string | null;
  pending_count: number;
  left_at: string | null;
}

/** Never select `token_hash` out of the terminals table except to authenticate. */
export const TERMINAL_COLUMNS =
  'id, name, short_code, active, paired_at, last_seen_at, pending_count, left_at';

export interface TierRow {
  id: string;
  code: string;
  label: string;
  price_cents: number;
  color_key: string;
  active: number;
  sort_order: number;
  is_example: number;
  created_at: string;
  updated_at: string;
}

export interface DayRow {
  id: string;
  day_key: string;
  opening_float_cents: number;
  opened_by: string;
  opened_at: string;
  opened_by_terminal_id: string;
  received_at: string;
  closed_at: string | null;
  closed_by: string | null;
  closed_by_terminal_id: string | null;
  counted_cash_cents: number | null;
  card_machine_totals: string;
  pix_checked_cents: number | null;
  closing_notes: string;
  recounts: number;
  forced_close: number;
  closing_summary: string | null;
  /** The request that closed the day (null for days closed before it was recorded). */
  closing_request_id?: string | null;
  server_seq: number;
}

export interface OpeningRow {
  cash_day_id: string;
  terminal_id: string;
  terminal_code: string;
  opened_by: string;
  opened_at: string;
  opening_float_cents: number;
}

export interface SaleRow {
  id: string;
  cash_day_id: string;
  terminal_id: string;
  terminal_code: string;
  number: number;
  operator_name: string;
  total_cents: number;
  item_count: number;
  status: 'completed' | 'cancelled';
  cancelled_at: string | null;
  cancel_reason: string | null;
  cancelled_by_terminal_id: string | null;
  cancelled_by_operator: string | null;
  late_after_close: number;
  created_at: string;
  received_at: string;
  updated_at: string;
  server_seq: number;
}

export interface ItemRow {
  sale_id: string;
  position: number;
  id: string;
  tier_id: string | null;
  label: string;
  price_cents: number;
  qty: number;
}

export interface PaymentRow {
  sale_id: string;
  position: number;
  id: string;
  method: Payment['method'];
  amount_cents: number;
  received_cents: number | null;
  change_cents: number | null;
}

export interface MovementRow {
  id: string;
  cash_day_id: string;
  terminal_id: string;
  terminal_code: string;
  type: CashMovement['type'];
  amount_cents: number;
  reason: string;
  operator_name: string;
  late_after_close: number;
  created_at: string;
  received_at: string;
  server_seq: number;
}

export function terminalFromRow(row: TerminalRow): Terminal {
  return {
    id: row.id,
    name: row.name,
    shortCode: row.short_code,
    active: row.active === 1,
    pairedAt: row.paired_at,
  };
}

/** The contact window (repo.ts, `contactWindowStatements`) as a reader of statuses sees it. */
export interface ContactWindow {
  /** When the window opened; null when it never did. */
  openedAt: string | null;
  now: string;
}

/**
 * Asked a moment ago to report, and has not yet. One that spoke shortly before
 * the window opened is not asked: what it said is recent enough.
 */
function isChecking(row: TerminalRow, contact: ContactWindow | null): boolean {
  if (contact?.openedAt == null || row.active !== 1) return false;
  // It closed the app cleanly after its last contact: nobody is there to answer.
  if (row.left_at !== null && row.last_seen_at !== null && row.left_at >= row.last_seen_at) {
    return false;
  }
  const opened = Date.parse(contact.openedAt);
  if (Date.parse(contact.now) - opened >= CONTACT_CHECK_MS) return false;
  return row.last_seen_at === null || Date.parse(row.last_seen_at) < opened - CONTACT_REFRESH_MS;
}

/** `since`: when the day in question reached the server, or null when there is no day in question. */
export function statusFromRow(
  row: TerminalRow,
  since: string | null = null,
  contact: ContactWindow | null = null,
): TerminalStatus {
  return {
    checking: isChecking(row, contact),
    terminalId: row.id,
    name: row.name,
    shortCode: row.short_code,
    lastSeenAt: row.last_seen_at,
    pendingCount: row.pending_count,
    leftAt: row.left_at,
    active: row.active === 1,
    absent: since !== null && (row.last_seen_at === null || row.last_seen_at < since),
  };
}

export function tierFromRow(row: TierRow): PriceTier {
  return {
    id: row.id,
    code: row.code,
    label: row.label,
    priceCents: row.price_cents,
    colorKey: row.color_key as PriceTier['colorKey'],
    active: row.active === 1,
    sortOrder: row.sort_order,
    isExample: row.is_example === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    syncedAt: row.updated_at,
  };
}

function parseMachines(json: string): CardMachineTotal[] {
  try {
    const value: unknown = JSON.parse(json);
    return Array.isArray(value) ? (value as CardMachineTotal[]) : [];
  } catch {
    return [];
  }
}

export function openingFromRow(row: OpeningRow): DayOpening {
  return {
    terminalId: row.terminal_id,
    terminalCode: row.terminal_code,
    openedBy: row.opened_by,
    openedAt: row.opened_at,
    openingFloatCents: row.opening_float_cents,
  };
}

export function dayFromRow(row: DayRow, openings: readonly OpeningRow[] = []): ServerCashDay {
  return {
    id: row.id,
    openingFloatCents: row.opening_float_cents,
    openedBy: row.opened_by,
    openedAt: row.opened_at,
    openedByTerminalId: row.opened_by_terminal_id,
    closedAt: row.closed_at,
    closedBy: row.closed_by,
    closedByTerminalId: row.closed_by_terminal_id,
    countedCashCents: row.counted_cash_cents,
    cardMachineTotals: parseMachines(row.card_machine_totals),
    pixCheckedCents: row.pix_checked_cents,
    closingNotes: row.closing_notes,
    recounts: row.recounts,
    forcedClose: row.forced_close === 1,
    syncedAt: row.received_at,
    openingConflicts: openingConflicts(
      { openingFloatCents: row.opening_float_cents },
      openings.filter((opening) => opening.cash_day_id === row.id).map(openingFromRow),
    ),
  };
}

export function saleFromRow(row: SaleRow): Sale {
  return {
    id: row.id,
    cashDayId: row.cash_day_id,
    terminalId: row.terminal_id,
    terminalCode: row.terminal_code,
    number: row.number,
    operatorName: row.operator_name,
    totalCents: row.total_cents,
    itemCount: row.item_count,
    status: row.status,
    cancelledAt: row.cancelled_at,
    cancelReason: row.cancel_reason,
    cancelledByTerminalId: row.cancelled_by_terminal_id,
    cancelledByOperator: row.cancelled_by_operator,
    lateAfterClose: row.late_after_close === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    syncedAt: row.received_at,
  };
}

export function itemFromRow(row: ItemRow): WireSaleItem {
  return {
    id: row.id,
    tierId: row.tier_id,
    label: row.label,
    priceCents: row.price_cents,
    qty: row.qty,
    position: row.position,
  };
}

export function paymentFromRow(row: PaymentRow): WirePayment {
  return {
    id: row.id,
    method: row.method,
    amountCents: row.amount_cents,
    receivedCents: row.received_cents,
    changeCents: row.change_cents,
    position: row.position,
  };
}

export function movementFromRow(row: MovementRow): CashMovement {
  return {
    id: row.id,
    cashDayId: row.cash_day_id,
    terminalId: row.terminal_id,
    terminalCode: row.terminal_code,
    type: row.type,
    amountCents: row.amount_cents,
    reason: row.reason,
    operatorName: row.operator_name,
    lateAfterClose: row.late_after_close === 1,
    createdAt: row.created_at,
    updatedAt: row.received_at,
    syncedAt: row.received_at,
  };
}
