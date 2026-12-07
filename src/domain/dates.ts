import type { DayKey, ISODateTime } from './types';

// Everything is stored in UTC and shown in the browser's local time zone.
// `timeZone` is only passed explicitly by tests (e.g. 'America/Sao_Paulo').

const formatters = new Map<string, Intl.DateTimeFormat>();

function partsOf(iso: ISODateTime, timeZone?: string): Record<string, string> {
  const key = timeZone ?? 'local';
  let formatter = formatters.get(key);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('pt-BR', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });
    formatters.set(key, formatter);
  }
  const parts: Record<string, string> = {};
  for (const part of formatter.formatToParts(new Date(iso))) parts[part.type] = part.value;
  return parts;
}

/** Local calendar day of an instant: `2026-12-14`. */
export function localDayKey(iso: ISODateTime, timeZone?: string): DayKey {
  const p = partsOf(iso, timeZone);
  return `${p.year}-${p.month}-${p.day}`;
}

/** `14/12/2026` */
export function formatDate(iso: ISODateTime, timeZone?: string): string {
  const p = partsOf(iso, timeZone);
  return `${p.day}/${p.month}/${p.year}`;
}

/** `13:02` */
export function formatTime(iso: ISODateTime, timeZone?: string): string {
  const p = partsOf(iso, timeZone);
  return `${p.hour}:${p.minute}`;
}

/** `14/12/2026 13:02` */
export function formatDateTime(iso: ISODateTime, timeZone?: string): string {
  return `${formatDate(iso, timeZone)} ${formatTime(iso, timeZone)}`;
}

/** `2026-12-14-1302`, for file names. */
export function fileStamp(iso: ISODateTime, timeZone?: string): string {
  const p = partsOf(iso, timeZone);
  return `${p.year}-${p.month}-${p.day}-${p.hour}${p.minute}`;
}

const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;

export function isDayKey(value: string): boolean {
  if (!DAY_KEY.test(value)) return false;
  const time = Date.parse(`${value}T00:00:00Z`);
  // Date.parse rolls "2026-02-30" over into March; a real day survives the round trip.
  return !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === value;
}

/** Inclusive on both ends. Day keys compare correctly as strings. */
export function isDayInRange(day: DayKey, from: DayKey, to: DayKey): boolean {
  return day >= from && day <= to;
}

/** Whole days elapsed between two instants (floor). */
export function daysBetween(fromIso: ISODateTime, toIso: ISODateTime): number {
  return Math.floor((Date.parse(toIso) - Date.parse(fromIso)) / 86_400_000);
}
