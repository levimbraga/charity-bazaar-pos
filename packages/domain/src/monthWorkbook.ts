// The month report as a spreadsheet: what goes in each cell of the XLSX file.
// Pure data (no file format here): the app turns this model into the .xlsx.
// Columns, titles and order come from reportLayout.ts.
import { BAZAAR_TIME_ZONE, dayKeyDiff, formatDateTime, formatDayKey } from './dates';
import type { MonthReport } from './monthReport';
import { MONTH_REPORT_COLUMNS, MONTH_REPORT_LAYOUT, monthReportCell } from './reportLayout';
import type { ReportColumn } from './reportLayout';
import type { DayKey, ISODateTime } from './types';

export type CellStyle =
  | 'title'
  | 'subtitle'
  | 'header'
  | 'headerRight'
  | 'text'
  | 'wrapText'
  | 'date'
  | 'integer'
  | 'money'
  | 'signedMoney'
  | 'percent'
  | 'label'
  | 'totalText'
  | 'totalInteger'
  | 'totalMoney'
  | 'totalSignedMoney'
  | 'totalPercent';

export interface SheetCell {
  style: CellStyle;
  /**
   * Text; a count; integer cents (money styles); a day key `2026-12-07` (date
   * style); a ratio such as 0.25 (percent styles). null = empty cell.
   */
  value: string | number | null;
  /** Spreadsheet formula, without the "=". `value` is then the result already calculated. */
  formula?: string;
}

export interface SheetModel {
  name: string;
  /** In characters, one per column. */
  columnWidths: number[];
  rows: SheetCell[][];
  /** `A1:K1` */
  merges: string[];
  /** Rows that stay on screen while scrolling (the title and the headers). */
  frozenRows: number;
  landscape: boolean;
}

export interface WorkbookModel {
  sheets: SheetModel[];
}

/** `A`, `B` … `Z`, `AA` for a 0-based column index. */
export function columnName(index: number): string {
  let name = '';
  for (let n = index; n >= 0; n = Math.floor(n / 26) - 1) {
    name = String.fromCharCode(65 + (n % 26)) + name;
  }
  return name;
}

/** The number a spreadsheet stores for a date (days since 30/12/1899). */
export function spreadsheetDate(day: DayKey): number {
  return dayKeyDiff('1899-12-30', day);
}

const empty = (style: CellStyle = 'text'): SheetCell => ({ style, value: null });
const text = (value: string, style: CellStyle = 'text'): SheetCell => ({ style, value });

const VALUE_STYLE: Record<ReportColumn['kind'], CellStyle> = {
  date: 'date',
  text: 'text',
  integer: 'integer',
  money: 'money',
  signedMoney: 'signedMoney',
};
const TOTAL_STYLE: Record<ReportColumn['kind'], CellStyle> = {
  date: 'totalText',
  text: 'totalText',
  integer: 'totalInteger',
  money: 'totalMoney',
  signedMoney: 'totalSignedMoney',
};
const isNumeric = (column: ReportColumn): boolean =>
  column.kind === 'integer' || column.kind === 'money' || column.kind === 'signedMoney';

/** Row numbers (1-based, as the spreadsheet shows them) of the day-by-day sheet. */
const HEADER_ROW = 4;
const FIRST_DATA_ROW = HEADER_ROW + 1;

function dayByDaySheet(
  report: MonthReport,
  generatedAt: ISODateTime,
): { sheet: SheetModel; totalRow: number } {
  const columns = MONTH_REPORT_COLUMNS;
  const lastColumn = columnName(columns.length - 1);
  const rows: SheetCell[][] = [
    [text(report.title, 'title')],
    [
      text(
        `Gerado em ${formatDateTime(generatedAt, BAZAAR_TIME_ZONE).replace(' ', ' às ')}`,
        'subtitle',
      ),
    ],
    [],
    columns.map((column) => text(column.header, isNumeric(column) ? 'headerRight' : 'header')),
  ];
  const merges = [`A1:${lastColumn}1`, `A2:${lastColumn}2`];

  for (const row of report.rows) {
    rows.push(
      columns.map((column): SheetCell => {
        const value = monthReportCell(row, column.key);
        if (column.kind === 'date') return { style: 'date', value: row.dayKey };
        if (column.key === 'notes') return { style: 'wrapText', value };
        return { style: VALUE_STYLE[column.kind], value };
      }),
    );
  }
  if (report.rows.length === 0) {
    rows.push([text('Nenhum dia de caixa neste mês.')]);
    merges.push(`A${FIRST_DATA_ROW}:${lastColumn}${FIRST_DATA_ROW}`);
  }

  const lastDataRow = rows.length;
  const totalRow = lastDataRow + 1;
  const totals: Record<string, number> = { ...report.totals };
  rows.push(
    columns.map((column, index): SheetCell => {
      if (column.total === 'label') return text(MONTH_REPORT_LAYOUT.totalLabel, 'totalText');
      if (column.total === 'none') return empty('totalText');
      const cell: SheetCell = { style: TOTAL_STYLE[column.kind], value: totals[column.key] ?? 0 };
      // With no day there is nothing to add up: a plain zero, not a formula over a text line.
      if (report.rows.length > 0) {
        const letter = columnName(index);
        cell.formula = `SUM(${letter}${FIRST_DATA_ROW}:${letter}${lastDataRow})`;
      }
      return cell;
    }),
  );

  // The summary under the table: the label takes the first columns, the value sits in
  // the first money column (wide enough for an amount), whatever the layout file says.
  const moneyColumn = columns.findIndex((column) => column.kind === 'money');
  const valueColumn = moneyColumn > 0 ? moneyColumn : Math.min(2, columns.length - 1);
  const summaryLine = (label: string, value: SheetCell, extra?: SheetCell): void => {
    const line: SheetCell[] = [text(label, 'label')];
    while (line.length < valueColumn) line.push(empty());
    line.push(value);
    if (extra) line.push(extra);
    rows.push(line);
    if (valueColumn > 1)
      merges.push(`A${rows.length}:${columnName(valueColumn - 1)}${rows.length}`);
  };
  const best = report.bestDay;
  rows.push([]);
  summaryLine('Dias com bazar aberto', { style: 'integer', value: report.daysOpen });
  summaryLine('Média por dia aberto', { style: 'money', value: report.averagePerDayCents });
  summaryLine(
    'Melhor dia',
    best ? { style: 'money', value: best.totalCents } : text('—'),
    best ? text(formatDayKey(best.dayKey)) : undefined,
  );
  summaryLine(
    'Total do mês anterior',
    report.previousMonthTotalCents === null
      ? text('sem dados')
      : { style: 'money', value: report.previousMonthTotalCents },
  );
  summaryLine(
    'Comparação com o mês anterior',
    report.changeFromPreviousPct === null
      ? text('—')
      : { style: 'percent', value: Math.round(report.changeFromPreviousPct * 10) / 1000 },
  );

  return {
    sheet: {
      name: MONTH_REPORT_LAYOUT.sheetName,
      columnWidths: columns.map((column) => column.width),
      rows,
      merges,
      frozenRows: HEADER_ROW,
      landscape: true,
    },
    totalRow,
  };
}

function paymentsSheet(report: MonthReport, totalRow: number): SheetModel {
  const layout = MONTH_REPORT_LAYOUT.paymentsSheet;
  const source = `'${MONTH_REPORT_LAYOUT.sheetName}'`;
  const first = 4;
  const last = first + layout.rows.length - 1;
  const total = last + 1;
  const totalCents = layout.rows.reduce((sum, row) => sum + report.totals[row.key], 0);
  const share = (cents: number): number => (totalCents === 0 ? 0 : cents / totalCents);

  const rows: SheetCell[][] = [
    [text(report.title, 'title')],
    [],
    [
      text(layout.headers[0], 'header'),
      ...layout.headers.slice(1).map((h) => text(h, 'headerRight')),
    ],
  ];
  layout.rows.forEach((row, index) => {
    const line = first + index;
    const column = MONTH_REPORT_COLUMNS.findIndex((candidate) => candidate.key === row.key);
    rows.push([
      text(row.label),
      {
        style: 'money',
        value: report.totals[row.key],
        // Read from the total line of the first sheet: one number, one place.
        formula: `${source}!${columnName(column)}${totalRow}`,
      },
      {
        style: 'percent',
        value: share(report.totals[row.key]),
        formula: `IF($B$${total}=0,0,B${line}/$B$${total})`,
      },
    ]);
  });
  rows.push([
    text('Total', 'totalText'),
    { style: 'totalMoney', value: totalCents, formula: `SUM(B${first}:B${last})` },
    {
      style: 'totalPercent',
      value: totalCents === 0 ? 0 : 1,
      formula: `SUM(C${first}:C${last})`,
    },
  ]);

  return {
    name: layout.name,
    columnWidths: [26, 16, 12],
    rows,
    merges: ['A1:C1'],
    frozenRows: 0,
    landscape: false,
  };
}

/**
 * The two sheets of the month file: day by day (with the total line as SUM
 * formulas) and the split by payment method.
 */
export function buildMonthWorkbook(report: MonthReport, generatedAt: ISODateTime): WorkbookModel {
  const { sheet, totalRow } = dayByDaySheet(report, generatedAt);
  return { sheets: [sheet, paymentsSheet(report, totalRow)] };
}
