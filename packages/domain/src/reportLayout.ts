// ONE place for the layout of the monthly report sent to the board: titles,
// columns and their order. The screen, the XLSX, the CSV and the printed page
// all read this file. The format is provisional (the coordinator will send a
// picture of her current spreadsheet): to match it, edit only this file.
import { formatMonth, type MonthKey } from './dates';
import type { MonthDayRow } from './monthReport';

export type ReportColumnKey =
  | 'date'
  | 'weekday'
  | 'salesCount'
  | 'itemsCount'
  | 'cashCents'
  | 'debitCents'
  | 'creditCents'
  | 'pixCents'
  | 'totalCents'
  | 'cashDifferenceCents'
  | 'notes';

/** `money` and `signedMoney` hold integer cents; `signedMoney` may be negative or empty. */
export type ReportColumnKind = 'date' | 'text' | 'integer' | 'money' | 'signedMoney';

export interface ReportColumn {
  key: ReportColumnKey;
  header: string;
  /** Shorter header for narrow screens. */
  shortHeader: string;
  kind: ReportColumnKind;
  /** Column width in the spreadsheet, in characters. */
  width: number;
  /** In the total row: sum the column, show the "Total" label, or leave empty. */
  total: 'sum' | 'label' | 'none';
}

export const ORGANIZATION_NAME = 'Bazar Casa Transitória';

export const MONTH_REPORT_COLUMNS: readonly ReportColumn[] = [
  { key: 'date', header: 'Data', shortHeader: 'Data', kind: 'date', width: 12, total: 'label' },
  {
    key: 'weekday',
    header: 'Dia da semana',
    shortHeader: 'Dia',
    kind: 'text',
    width: 15,
    total: 'none',
  },
  {
    key: 'salesCount',
    header: 'Vendas',
    shortHeader: 'Vendas',
    kind: 'integer',
    width: 9,
    total: 'sum',
  },
  {
    key: 'itemsCount',
    header: 'Peças',
    shortHeader: 'Peças',
    kind: 'integer',
    width: 9,
    total: 'sum',
  },
  {
    key: 'cashCents',
    header: 'Dinheiro',
    shortHeader: 'Dinheiro',
    kind: 'money',
    width: 14,
    total: 'sum',
  },
  {
    key: 'debitCents',
    header: 'Débito',
    shortHeader: 'Débito',
    kind: 'money',
    width: 14,
    total: 'sum',
  },
  {
    key: 'creditCents',
    header: 'Crédito',
    shortHeader: 'Crédito',
    kind: 'money',
    width: 14,
    total: 'sum',
  },
  { key: 'pixCents', header: 'Pix', shortHeader: 'Pix', kind: 'money', width: 14, total: 'sum' },
  {
    key: 'totalCents',
    header: 'Total',
    shortHeader: 'Total',
    kind: 'money',
    width: 15,
    total: 'sum',
  },
  {
    key: 'cashDifferenceCents',
    header: 'Diferença de caixa',
    shortHeader: 'Diferença',
    kind: 'signedMoney',
    width: 18,
    total: 'sum',
  },
  {
    key: 'notes',
    header: 'Observações',
    shortHeader: 'Obs.',
    kind: 'text',
    width: 48,
    total: 'none',
  },
];

export const MONTH_REPORT_LAYOUT = {
  organization: ORGANIZATION_NAME,
  /** "Bazar Casa Transitória — Relatório de dezembro de 2026" */
  title: (month: MonthKey): string => `${ORGANIZATION_NAME} — Relatório de ${formatMonth(month)}`,
  sheetName: 'Dia a dia',
  totalLabel: 'Total do mês',
  columns: MONTH_REPORT_COLUMNS,
  /** Second sheet of the XLSX: one line per payment method. */
  paymentsSheet: {
    name: 'Formas de pagamento',
    headers: ['Forma de pagamento', 'Valor', '% do total'] as const,
    rows: [
      { key: 'cashCents', label: 'Dinheiro' },
      { key: 'debitCents', label: 'Débito' },
      { key: 'creditCents', label: 'Crédito' },
      { key: 'pixCents', label: 'Pix' },
    ] as const,
  },
  /** `relatorio-bazar-2026-12` (the extension is added by each export). */
  fileBase: (month: MonthKey): string => `relatorio-bazar-${month}`,
} as const;

/** Raw value of a cell: text, a count, or integer cents (null = empty). */
export function monthReportCell(row: MonthDayRow, key: ReportColumnKey): string | number | null {
  return row[key];
}
