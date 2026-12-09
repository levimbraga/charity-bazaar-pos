import type { DaySummary } from './closing';
import { dayKeyOfCashDay, formatDayKey, monthOfDay, weekdayName, type MonthKey } from './dates';
import { csvMoney, csvText, toCsv } from './csv';
import { formatBRL } from './money';
import { MONTH_REPORT_COLUMNS, MONTH_REPORT_LAYOUT, monthReportCell } from './reportLayout';
import type { CashDay, Cents, DayKey } from './types';
import { DEFAULT_STORE_NAME } from './sync';

export interface MonthDayInput {
  day: CashDay;
  summary: DaySummary;
}

/** One line of the day-by-day table. Money in integer cents. */
export interface MonthDayRow {
  dayId: string;
  /** `07/12/2026` */
  date: string;
  dayKey: DayKey;
  weekday: string;
  closed: boolean;
  salesCount: number;
  itemsCount: number;
  cashCents: Cents;
  debitCents: Cents;
  creditCents: Cents;
  pixCents: Cents;
  totalCents: Cents;
  /** null when the day is still open or the drawer was not counted. */
  cashDifferenceCents: number | null;
  notes: string;
  /** Sales that arrived after the closing (already inside the totals). */
  lateSalesCount: number;
}

export interface MonthTotals {
  salesCount: number;
  itemsCount: number;
  cashCents: Cents;
  debitCents: Cents;
  creditCents: Cents;
  pixCents: Cents;
  totalCents: Cents;
  /** Sum of the differences of the days that have one. */
  cashDifferenceCents: number;
}

export interface MonthReport {
  month: MonthKey;
  title: string;
  rows: MonthDayRow[];
  totals: MonthTotals;
  /** Days with a cash day (the bazaar opened). */
  daysOpen: number;
  averagePerDayCents: Cents;
  bestDay: { date: string; dayKey: DayKey; totalCents: Cents } | null;
  previousMonthTotalCents: Cents | null;
  /** Percentage against the previous month, one decimal; null when there is nothing to compare. */
  changeFromPreviousPct: number | null;
}

const plural = (count: number, one: string, many: string): string =>
  `${count} ${count === 1 ? one : many}`;
const money = (cents: Cents): string => formatBRL(cents).replace(/\u00a0/g, ' ');

/** Remarks the system adds to a day, before what the person wrote at closing. */
export function dayNotes(day: CashDay, summary: DaySummary): string {
  const notes: string[] = [];
  if (day.closedAt === null) notes.push('Dia ainda não fechado');
  else if (day.countedCashCents === null) notes.push('Gaveta não contada');
  if (summary.late.salesCount > 0) {
    notes.push(
      `${plural(summary.late.salesCount, 'venda', 'vendas')} após o fechamento (${money(summary.late.grossCents)})`,
    );
  }
  if (summary.late.cancelledCount > 0) {
    notes.push(
      `${plural(summary.late.cancelledCount, 'cancelamento', 'cancelamentos')} após o fechamento`,
    );
  }
  if (summary.late.movementsCount > 0) {
    notes.push(
      `${plural(summary.late.movementsCount, 'movimento de gaveta', 'movimentos de gaveta')} após o fechamento`,
    );
  }
  if (day.forcedClose) notes.push('Fechado com caixa ainda sem enviar');
  if (summary.withdrawalsCents > 0) notes.push(`Sangria ${money(summary.withdrawalsCents)}`);
  if (summary.depositsCents > 0) notes.push(`Reforço ${money(summary.depositsCents)}`);
  if (day.closingNotes.trim() !== '') notes.push(day.closingNotes.trim());
  return notes.join('. ');
}

export function monthDayRow({ day, summary }: MonthDayInput): MonthDayRow {
  const dayKey = dayKeyOfCashDay(day.id);
  return {
    dayId: day.id,
    date: formatDayKey(dayKey),
    dayKey,
    weekday: weekdayName(dayKey),
    closed: day.closedAt !== null,
    salesCount: summary.salesCount,
    itemsCount: summary.itemsCount,
    cashCents: summary.byMethod.cash,
    debitCents: summary.byMethod.debit,
    creditCents: summary.byMethod.credit,
    pixCents: summary.byMethod.pix,
    totalCents: summary.grossCents,
    cashDifferenceCents: day.closedAt === null ? null : summary.cash.differenceCents,
    notes: dayNotes(day, summary),
    lateSalesCount: summary.late.salesCount,
  };
}

/**
 * Day-by-day report of a month. A day belongs to the month of its id (the
 * São Paulo calendar day), never to the clock of a sale. Days of other
 * months are ignored; days are listed in order.
 */
export function buildMonthReport(
  month: MonthKey,
  inputs: readonly MonthDayInput[],
  previousMonthTotalCents: Cents | null = null,
  storeName: string = DEFAULT_STORE_NAME,
): MonthReport {
  const rows = inputs
    .filter(({ day }) => monthOfDay(dayKeyOfCashDay(day.id)) === month)
    .map(monthDayRow)
    .sort((a, b) => a.dayKey.localeCompare(b.dayKey));

  const totals: MonthTotals = {
    salesCount: 0,
    itemsCount: 0,
    cashCents: 0,
    debitCents: 0,
    creditCents: 0,
    pixCents: 0,
    totalCents: 0,
    cashDifferenceCents: 0,
  };
  let bestDay: MonthReport['bestDay'] = null;
  for (const row of rows) {
    totals.salesCount += row.salesCount;
    totals.itemsCount += row.itemsCount;
    totals.cashCents += row.cashCents;
    totals.debitCents += row.debitCents;
    totals.creditCents += row.creditCents;
    totals.pixCents += row.pixCents;
    totals.totalCents += row.totalCents;
    totals.cashDifferenceCents += row.cashDifferenceCents ?? 0;
    if (row.totalCents > 0 && (bestDay === null || row.totalCents > bestDay.totalCents)) {
      bestDay = { date: row.date, dayKey: row.dayKey, totalCents: row.totalCents };
    }
  }

  const changeFromPreviousPct =
    previousMonthTotalCents === null || previousMonthTotalCents === 0
      ? null
      : Math.round(
          ((totals.totalCents - previousMonthTotalCents) / previousMonthTotalCents) * 1000,
        ) / 10;

  return {
    month,
    title: MONTH_REPORT_LAYOUT.title(month, storeName),
    rows,
    totals,
    daysOpen: rows.length,
    averagePerDayCents: rows.length === 0 ? 0 : Math.round(totals.totalCents / rows.length),
    bestDay,
    previousMonthTotalCents,
    changeFromPreviousPct,
  };
}

function signedMoney(cents: number): string {
  return cents < 0 ? `-${csvMoney(-cents)}` : csvMoney(cents);
}

/** The month as CSV for Excel in pt-BR (same columns as the layout, plus the total line). */
export function buildMonthCsv(report: MonthReport): string {
  const cell = (value: string | number | null, kind: string): string => {
    if (value === null) return '';
    if (kind === 'money' || kind === 'signedMoney') return signedMoney(value as number);
    if (kind === 'integer') return String(value);
    return csvText(String(value));
  };
  const lines = report.rows.map((row) =>
    MONTH_REPORT_COLUMNS.map((column) => cell(monthReportCell(row, column.key), column.kind)),
  );
  const totals: Record<string, number> = { ...report.totals };
  lines.push(
    MONTH_REPORT_COLUMNS.map((column) => {
      if (column.total === 'label') return MONTH_REPORT_LAYOUT.totalLabel;
      if (column.total === 'none') return '';
      return cell(totals[column.key] ?? 0, column.kind);
    }),
  );
  return toCsv(
    MONTH_REPORT_COLUMNS.map((column) => column.header),
    lines,
  );
}
