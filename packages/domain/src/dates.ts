import type { CashDayId, DayKey, ISODateTime } from './types';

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
  const instant = new Date(iso);
  if (Number.isNaN(instant.getTime())) {
    // A bad date is shown as dashes; it must never take a whole screen down.
    return { year: '----', month: '--', day: '--', hour: '--', minute: '--', second: '--' };
  }
  for (const part of formatter.formatToParts(instant)) parts[part.type] = part.value;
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

// ---- Cash days (phase 2) ----------------------------------------------------

/** The bazaar's time zone. Cash days are always São Paulo days, whatever the computer says. */
export const BAZAAR_TIME_ZONE = 'America/Sao_Paulo';
export const CASH_DAY_PREFIX = 'day-';

/** `day-2026-12-07` for an instant, by the São Paulo calendar. */
export function cashDayIdFor(iso: ISODateTime): CashDayId {
  return `${CASH_DAY_PREFIX}${localDayKey(iso, BAZAAR_TIME_ZONE)}`;
}

export function isCashDayId(value: unknown): value is CashDayId {
  return (
    typeof value === 'string' &&
    value.startsWith(CASH_DAY_PREFIX) &&
    isDayKey(value.slice(CASH_DAY_PREFIX.length))
  );
}

/** `2026-12-07` from `day-2026-12-07`. */
export function dayKeyOfCashDay(id: CashDayId): DayKey {
  return id.slice(CASH_DAY_PREFIX.length);
}

/** `2026-12` */
export type MonthKey = string;
const MONTH_KEY = /^\d{4}-(0[1-9]|1[0-2])$/;

export function isMonthKey(value: unknown): value is MonthKey {
  return typeof value === 'string' && MONTH_KEY.test(value);
}

export function monthOfDay(day: DayKey): MonthKey {
  return day.slice(0, 7);
}

export function previousMonth(month: MonthKey): MonthKey {
  const year = Number(month.slice(0, 4));
  const index = Number(month.slice(5, 7));
  return index === 1 ? `${year - 1}-12` : `${year}-${String(index - 1).padStart(2, '0')}`;
}

export function nextMonth(month: MonthKey): MonthKey {
  const year = Number(month.slice(0, 4));
  const index = Number(month.slice(5, 7));
  return index === 12 ? `${year + 1}-01` : `${year}-${String(index + 1).padStart(2, '0')}`;
}

/** Calendar arithmetic on day keys (no time zone involved). */
export function addDays(day: DayKey, amount: number): DayKey {
  return new Date(Date.parse(`${day}T00:00:00Z`) + amount * 86_400_000).toISOString().slice(0, 10);
}

/** 0 = Sunday ... 6 = Saturday. */
export function weekdayOf(day: DayKey): number {
  return new Date(`${day}T00:00:00Z`).getUTCDay();
}

export const WEEKDAY_NAMES = [
  'domingo',
  'segunda-feira',
  'terça-feira',
  'quarta-feira',
  'quinta-feira',
  'sexta-feira',
  'sábado',
] as const;
export const WEEKDAY_SHORT = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'] as const;
export const MONTH_NAMES = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
] as const;

export function weekdayName(day: DayKey): string {
  return WEEKDAY_NAMES[weekdayOf(day)] ?? '';
}

/** `07/12/2026` from `2026-12-07`. */
export function formatDayKey(day: DayKey): string {
  return `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}`;
}

/** `dezembro de 2026` from `2026-12`. */
export function formatMonth(month: MonthKey): string {
  return `${MONTH_NAMES[Number(month.slice(5, 7)) - 1] ?? ''} de ${month.slice(0, 4)}`;
}

/** Signed difference in whole calendar days between two day keys (b - a). */
export function dayKeyDiff(a: DayKey, b: DayKey): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}
