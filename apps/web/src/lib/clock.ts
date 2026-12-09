// The terminal's clock, corrected by the server's. A computer with the wrong
// date would otherwise put its sales on the wrong cash day.
import type { ISODateTime } from '@charity-bazaar-pos/domain/types';

/** Differences smaller than this are network delay, not a wrong clock. */
export const CLOCK_TOLERANCE_MS = 5_000;

let offsetMs = 0;

export function getClockOffset(): number {
  return offsetMs;
}

export function setClockOffset(value: number): void {
  offsetMs = Number.isFinite(value) ? Math.round(value) : 0;
}

/** Offset to apply so that this computer agrees with the server (0 when they already agree). */
export function clockOffsetFrom(serverTime: ISODateTime, localMs: number): number {
  const difference = Date.parse(serverTime) - localMs;
  if (!Number.isFinite(difference)) return 0;
  return Math.abs(difference) < CLOCK_TOLERANCE_MS ? 0 : Math.round(difference);
}

export const nowMs = (): number => Date.now() + offsetMs;
export const nowIso = (): ISODateTime => new Date(nowMs()).toISOString();
