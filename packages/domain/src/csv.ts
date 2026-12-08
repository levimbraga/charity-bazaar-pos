import { formatDate, formatTime } from './dates';
import { formatDecimal } from './money';
import { MOVEMENT_LABEL, formatSaleNumber } from './cashDay';
import type { CashMovement, Cents, DayKey, Payment, PaymentMethod, Sale, SaleItem } from './types';

// CSV made for Excel in pt-BR: ';' separator, decimal comma, UTF-8 with BOM, CRLF.
export const CSV_SEPARATOR = ';';
export const CSV_EOL = '\r\n';
export const CSV_BOM = '\ufeff';

export const SALES_CSV_HEADERS = [
  'Data',
  'Hora',
  'Caixa',
  'Operador',
  'Venda',
  'Status',
  'Motivo do cancelamento',
  'Peças',
  'Total',
  'Dinheiro',
  'Débito',
  'Crédito',
  'Pix',
  'Troco',
  'Após o fechamento',
] as const;

export const MOVEMENTS_CSV_HEADERS = [
  'Data',
  'Hora',
  'Caixa',
  'Operador',
  'Tipo',
  'Valor',
  'Motivo',
  'Após o fechamento',
] as const;

export const ITEMS_CSV_HEADERS = [
  'Data',
  'Hora',
  'Caixa',
  'Venda',
  'Status da venda',
  'Item',
  'Código',
  'Preço unitário',
  'Quantidade',
  'Subtotal',
] as const;

/** Quotes a field when it has the separator, quotes or line breaks. */
export function csvEscape(value: string): string {
  return /[;"\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
}

/**
 * Typed text (operator name, cancel reason, custom item label) must never be
 * read by Excel as a formula: neutralise a leading = + - @ with an apostrophe.
 */
export function csvText(value: string): string {
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}

/** Money without "R$" so Excel treats it as a number: `10,00`. */
export function csvMoney(cents: Cents): string {
  return formatDecimal(cents);
}

export function toCsv(headers: readonly string[], rows: readonly (readonly string[])[]): string {
  const lines = [headers, ...rows].map((row) => row.map(csvEscape).join(CSV_SEPARATOR));
  return CSV_BOM + lines.join(CSV_EOL) + CSV_EOL;
}

const STATUS_LABEL = { completed: 'Concluída', cancelled: 'Cancelada' } as const;

export interface CsvSaleRow {
  sale: Sale;
  /** Name of the terminal that made the sale ("Caixa 2"). */
  terminalName: string;
  payments: readonly Payment[];
}

export function buildSalesCsv(rows: readonly CsvSaleRow[], timeZone?: string): string {
  const lines = rows.map(({ sale, terminalName, payments }) => {
    const byMethod: Record<PaymentMethod, Cents> = { cash: 0, debit: 0, credit: 0, pix: 0 };
    let change = 0;
    for (const payment of payments) {
      byMethod[payment.method] += payment.amountCents;
      change += payment.changeCents ?? 0;
    }
    return [
      formatDate(sale.createdAt, timeZone),
      formatTime(sale.createdAt, timeZone),
      csvText(terminalName),
      csvText(sale.operatorName),
      formatSaleNumber(sale),
      STATUS_LABEL[sale.status],
      csvText(sale.cancelReason ?? ''),
      String(sale.itemCount),
      csvMoney(sale.totalCents),
      csvMoney(byMethod.cash),
      csvMoney(byMethod.debit),
      csvMoney(byMethod.credit),
      csvMoney(byMethod.pix),
      csvMoney(change),
      sale.lateAfterClose ? 'Sim' : '',
    ];
  });
  return toCsv(SALES_CSV_HEADERS, lines);
}

export interface CsvItemRow {
  sale: Sale;
  terminalName: string;
  item: SaleItem;
  /** Tier code ('BZ003') or '' for a custom amount. */
  tierCode: string;
}

export function buildItemsCsv(rows: readonly CsvItemRow[], timeZone?: string): string {
  const lines = rows.map(({ sale, terminalName, item, tierCode }) => [
    formatDate(sale.createdAt, timeZone),
    formatTime(sale.createdAt, timeZone),
    csvText(terminalName),
    formatSaleNumber(sale),
    STATUS_LABEL[sale.status],
    csvText(item.label),
    csvText(tierCode),
    csvMoney(item.priceCents),
    String(item.qty),
    csvMoney(item.priceCents * item.qty),
  ]);
  return toCsv(ITEMS_CSV_HEADERS, lines);
}

export interface CsvMovementRow {
  movement: CashMovement;
  terminalName: string;
}

export function buildMovementsCsv(rows: readonly CsvMovementRow[], timeZone?: string): string {
  const lines = rows.map(({ movement, terminalName }) => [
    formatDate(movement.createdAt, timeZone),
    formatTime(movement.createdAt, timeZone),
    csvText(terminalName),
    csvText(movement.operatorName),
    MOVEMENT_LABEL[movement.type],
    csvMoney(movement.amountCents),
    csvText(movement.reason),
    movement.lateAfterClose ? 'Sim' : '',
  ]);
  return toCsv(MOVEMENTS_CSV_HEADERS, lines);
}

/** `bazar-vendas-2026-12-14.csv` or `bazar-itens-2026-12-01_a_2026-12-14.csv`. */
export function csvFileName(
  kind: 'vendas' | 'itens' | 'movimentos',
  fromDay: DayKey,
  toDay?: DayKey,
): string {
  const range = toDay && toDay !== fromDay ? `${fromDay}_a_${toDay}` : fromDay;
  return `bazar-${kind}-${range}.csv`;
}
