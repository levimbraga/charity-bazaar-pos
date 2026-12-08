import { InvalidAmountError, InvalidClosingError, InvalidMovementError } from './errors';
import { MAX_DRAWER_CENTS, isCents } from './money';
import { validateOperatorName } from './sales';
import type {
  CardMachineTotal,
  CashDay,
  CashDayId,
  CashMovement,
  CashMovementType,
  Cents,
  ISODateTime,
  OpeningConflict,
  Sale,
  UUID,
} from './types';

export const MOVEMENT_REASON_MIN = 3;
export const MOVEMENT_REASON_MAX = 120;
export const CLOSING_NOTES_MAX = 500;
export const MAX_CARD_MACHINES = 6;
export const CARD_MACHINE_LABEL_MAX = 30;
export const TERMINAL_NAME_MIN = 2;
export const TERMINAL_NAME_MAX = 30;

export const MOVEMENT_LABEL: Record<CashMovementType, string> = {
  withdrawal: 'Sangria',
  deposit: 'Reforço de troco',
};

/** The opening float (and any drawer amount) may be zero, up to R$ 99.999,99. */
export function validateDrawerAmount(cents: unknown): Cents {
  if (!isCents(cents) || cents > MAX_DRAWER_CENTS) {
    throw new InvalidAmountError('drawer amount out of range');
  }
  return cents;
}

/** The day as the first terminal opens it. */
export function buildCashDay(input: {
  id: CashDayId;
  openingFloatCents: Cents;
  openedBy: string;
  openedAt: ISODateTime;
  terminalId: UUID;
}): CashDay {
  return {
    id: input.id,
    openingFloatCents: validateDrawerAmount(input.openingFloatCents),
    openedBy: validateOperatorName(input.openedBy),
    openedAt: input.openedAt,
    openedByTerminalId: input.terminalId,
    closedAt: null,
    closedBy: null,
    closedByTerminalId: null,
    countedCashCents: null,
    cardMachineTotals: [],
    pixCheckedCents: null,
    closingNotes: '',
    recounts: 0,
    forcedClose: false,
    syncedAt: null,
  };
}

export function isDayOpen(day: Pick<CashDay, 'closedAt'>): boolean {
  return day.closedAt === null;
}

export function validateMovementReason(reason: string): string {
  const clean = reason.trim();
  if (clean.length < MOVEMENT_REASON_MIN || clean.length > MOVEMENT_REASON_MAX) {
    throw new InvalidMovementError('reason length');
  }
  return clean;
}

/** A withdrawal ("sangria") or a deposit ("reforço de troco"). Amount > 0, reason required. */
export function buildMovement(
  input: { type: CashMovementType; amountCents: Cents; reason: string },
  ctx: {
    id: UUID;
    cashDayId: CashDayId;
    terminalId: UUID;
    terminalCode: string;
    operatorName: string;
    now: ISODateTime;
  },
): CashMovement {
  if (input.type !== 'withdrawal' && input.type !== 'deposit') {
    throw new InvalidMovementError('type');
  }
  if (
    !isCents(input.amountCents) ||
    input.amountCents <= 0 ||
    input.amountCents > MAX_DRAWER_CENTS
  ) {
    throw new InvalidMovementError('amount must be > 0');
  }
  return {
    id: ctx.id,
    cashDayId: ctx.cashDayId,
    terminalId: ctx.terminalId,
    terminalCode: ctx.terminalCode,
    type: input.type,
    amountCents: input.amountCents,
    reason: validateMovementReason(input.reason),
    operatorName: validateOperatorName(ctx.operatorName),
    lateAfterClose: false,
    createdAt: ctx.now,
    updatedAt: ctx.now,
    syncedAt: null,
  };
}

/** `B-17` */
export function formatSaleNumber(sale: Pick<Sale, 'terminalCode' | 'number'>): string {
  return `${sale.terminalCode}-${sale.number}`;
}

export interface ClosingInput {
  /** null only when a forgotten day is closed without counting the drawer. */
  countedCashCents: Cents | null;
  cardMachineTotals: CardMachineTotal[];
  pixCheckedCents: Cents | null;
  closingNotes: string;
  closedBy: string;
  recounts: number;
}

/** Returns a cleaned copy or throws. Empty machine lines are dropped; labels get a default. */
export function validateClosingInput(input: ClosingInput): ClosingInput {
  if (input.countedCashCents !== null) validateDrawerAmount(input.countedCashCents);
  if (input.pixCheckedCents !== null) validateDrawerAmount(input.pixCheckedCents);
  if (
    !Array.isArray(input.cardMachineTotals) ||
    input.cardMachineTotals.length > MAX_CARD_MACHINES
  ) {
    throw new InvalidClosingError('too many card machines');
  }
  const cardMachineTotals = input.cardMachineTotals.map((machine, index) => ({
    label:
      String(machine.label ?? '')
        .trim()
        .slice(0, CARD_MACHINE_LABEL_MAX) || `Maquininha ${index + 1}`,
    totalCents: validateDrawerAmount(machine.totalCents),
  }));
  if (!Number.isInteger(input.recounts) || input.recounts < 0 || input.recounts > 99) {
    throw new InvalidClosingError('recounts');
  }
  return {
    countedCashCents: input.countedCashCents,
    cardMachineTotals,
    pixCheckedCents: input.pixCheckedCents,
    closingNotes: input.closingNotes.trim().slice(0, CLOSING_NOTES_MAX),
    closedBy: validateOperatorName(input.closedBy),
    recounts: input.recounts,
  };
}

export interface DayOpening {
  terminalId: UUID;
  terminalCode: string;
  openedBy: string;
  openedAt: ISODateTime;
  openingFloatCents: Cents;
}

/**
 * Openings by other terminals that disagree with the day's opening float.
 * Happens when two terminals opened the same day while offline: the first one
 * recorded by the server wins and the others are shown at closing.
 */
export function openingConflicts(
  day: Pick<CashDay, 'openingFloatCents'>,
  openings: readonly DayOpening[],
): OpeningConflict[] {
  return openings
    .filter((opening) => opening.openingFloatCents !== day.openingFloatCents)
    .map((opening) => ({ ...opening }));
}

/** "A", "B" ... "Z", "AA", "AB" ... Codes are never reused, so: the one after the highest. */
export function nextShortCode(existing: readonly string[]): string {
  const toNumber = (code: string): number =>
    [...code].reduce((total, char) => total * 26 + (char.charCodeAt(0) - 64), 0);
  const toCode = (value: number): string => {
    let code = '';
    let rest = value;
    while (rest > 0) {
      const digit = (rest - 1) % 26;
      code = String.fromCharCode(65 + digit) + code;
      rest = Math.floor((rest - 1) / 26);
    }
    return code;
  };
  const highest = existing
    .filter((code) => /^[A-Z]+$/.test(code))
    .reduce((max, code) => Math.max(max, toNumber(code)), 0);
  return toCode(highest + 1);
}

export function validateTerminalName(name: string): string {
  const clean = name.trim().replace(/\s+/g, ' ').slice(0, TERMINAL_NAME_MAX);
  if (clean.length < TERMINAL_NAME_MIN) throw new InvalidClosingError('terminal name');
  return clean;
}

/**
 * What the terminal should do about cash days when it starts or the date changes.
 * `forgotten` are open days from before today: they must be closed first
 * (or, without internet, left pending) - sales are never moved between days.
 */
export function dayAttention(
  openDays: readonly CashDay[],
  todayId: CashDayId,
): { today: CashDay | null; forgotten: CashDay[] } {
  const open = openDays.filter(isDayOpen);
  return {
    today: open.find((day) => day.id === todayId) ?? null,
    forgotten: open.filter((day) => day.id < todayId).sort((a, b) => a.id.localeCompare(b.id)),
  };
}
