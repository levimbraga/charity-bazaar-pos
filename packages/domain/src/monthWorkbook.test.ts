import { describe, expect, it } from 'vitest';
import { summarizeDay } from './closing';
import { buildMonthReport, type MonthDayInput } from './monthReport';
import { buildMonthWorkbook, columnName, spreadsheetDate } from './monthWorkbook';
import { MONTH_REPORT_COLUMNS } from './reportLayout';
import { T0, makeDay, makePayment, makeSale } from './test/factories';
import type { Payment, PaymentMethod, Sale } from './types';

let n = 0;
function day(dayId: string, sales: Partial<Record<PaymentMethod, number>>[]): MonthDayInput {
  const cashDay = makeDay({ id: dayId, closedAt: T0, openingFloatCents: 0, countedCashCents: 0 });
  const list: Sale[] = [];
  const payments: Payment[] = [];
  for (const spec of sales) {
    const id = `w${++n}`;
    const total = Object.values(spec).reduce((sum, cents) => sum + cents, 0);
    list.push(makeSale({ id, cashDayId: dayId, totalCents: total, itemCount: 2 }));
    for (const [method, cents] of Object.entries(spec) as [PaymentMethod, number][]) {
      payments.push(
        method === 'cash'
          ? makePayment(id, method, cents, { receivedCents: cents, changeCents: 0 })
          : makePayment(id, method, cents),
      );
    }
  }
  return { day: cashDay, summary: summarizeDay(cashDay, list, payments, []) };
}

const GENERATED = '2026-12-31T21:05:00.000Z';
const col = (key: string) => MONTH_REPORT_COLUMNS.findIndex((column) => column.key === key);

describe('columnName and spreadsheetDate', () => {
  it('names columns as a spreadsheet does', () => {
    expect([0, 1, 10, 25, 26, 27, 51, 52, 701, 702].map(columnName)).toEqual([
      'A',
      'B',
      'K',
      'Z',
      'AA',
      'AB',
      'AZ',
      'BA',
      'ZZ',
      'AAA',
    ]);
  });

  it('counts days from 30/12/1899, as Excel and LibreOffice do', () => {
    expect(spreadsheetDate('1900-01-01')).toBe(2);
    expect(spreadsheetDate('2000-01-01')).toBe(36526);
    expect(spreadsheetDate('2026-12-07')).toBe(46363);
  });
});

describe('buildMonthWorkbook', () => {
  const report = buildMonthReport(
    '2026-12',
    [
      day('day-2026-12-02', [{ cash: 1000 }, { debit: 1500 }, { credit: 500, cash: 500 }]),
      day('day-2026-12-09', [{ pix: 2050 }]),
    ],
    4000,
  );
  const workbook = buildMonthWorkbook(report, GENERATED);
  const [days, payments] = workbook.sheets;

  it('first sheet: title, headers from the layout file and one line per day', () => {
    expect(workbook.sheets.map((sheet) => sheet.name)).toEqual([
      'Dia a dia',
      'Formas de pagamento',
    ]);
    expect(days!.rows[0]![0]).toEqual({
      style: 'title',
      value: 'Bazar Casa Transitória — Relatório de dezembro de 2026',
    });
    expect(days!.rows[1]![0]!.value).toBe('Gerado em 31/12/2026 às 18:05');
    expect(days!.rows[3]!.map((cell) => cell.value)).toEqual(
      MONTH_REPORT_COLUMNS.map((column) => column.header),
    );
    expect(days!.columnWidths).toEqual(MONTH_REPORT_COLUMNS.map((column) => column.width));
    expect(days!.merges.slice(0, 2)).toEqual(['A1:K1', 'A2:K2']);
    expect(days!.frozenRows).toBe(4);
    expect(days!.landscape).toBe(true);

    const first = days!.rows[4]!;
    expect(first[col('date')]).toEqual({ style: 'date', value: '2026-12-02' });
    expect(first[col('weekday')]).toEqual({ style: 'text', value: 'quarta-feira' });
    expect(first[col('salesCount')]).toEqual({ style: 'integer', value: 3 });
    expect(first[col('cashCents')]).toEqual({ style: 'money', value: 1500 });
    expect(first[col('totalCents')]).toEqual({ style: 'money', value: 3500 });
    expect(first[col('cashDifferenceCents')]).toEqual({ style: 'signedMoney', value: -1500 });
    expect(first[col('notes')]!.style).toBe('wrapText');
  });

  it('total line: SUM formulas over the days, with the result already calculated', () => {
    const total = days!.rows[6]!;
    expect(total[col('date')]).toEqual({ style: 'totalText', value: 'Total do mês' });
    expect(total[col('weekday')]).toEqual({ style: 'totalText', value: null });
    expect(total[col('salesCount')]).toEqual({
      style: 'totalInteger',
      value: 4,
      formula: 'SUM(C5:C6)',
    });
    expect(total[col('totalCents')]).toEqual({
      style: 'totalMoney',
      value: 5550,
      formula: 'SUM(I5:I6)',
    });
    expect(total[col('cashDifferenceCents')]).toEqual({
      style: 'totalSignedMoney',
      value: -1500,
      formula: 'SUM(J5:J6)',
    });
    expect(total[col('notes')]).toEqual({ style: 'totalText', value: null });
  });

  it('summary under the table', () => {
    // The value sits in the first money column (E), wide enough for an amount.
    const summary = days!.rows.slice(8).map((row) => [row[0]!.value, row[4]!.value, row[5]?.value]);
    expect(summary).toEqual([
      ['Dias com bazar aberto', 2, undefined],
      ['Média por dia aberto', 2775, undefined],
      ['Melhor dia', 3500, '02/12/2026'],
      ['Total do mês anterior', 4000, undefined],
      ['Comparação com o mês anterior', 0.388, undefined],
    ]);
    expect(days!.rows[12]![4]!.style).toBe('percent');
    expect(days!.merges.slice(2)).toEqual(['A9:D9', 'A10:D10', 'A11:D11', 'A12:D12', 'A13:D13']);
  });

  it('second sheet: each payment method reads the total line of the first sheet', () => {
    expect(payments!.rows[2]!.map((cell) => cell.value)).toEqual([
      'Forma de pagamento',
      'Valor',
      '% do total',
    ]);
    expect(payments!.rows.slice(3, 7).map((row) => [row[0]!.value, row[1], row[2]])).toEqual([
      [
        'Dinheiro',
        { style: 'money', value: 1500, formula: "'Dia a dia'!E7" },
        { style: 'percent', value: 1500 / 5550, formula: 'IF($B$8=0,0,B4/$B$8)' },
      ],
      [
        'Débito',
        { style: 'money', value: 1500, formula: "'Dia a dia'!F7" },
        { style: 'percent', value: 1500 / 5550, formula: 'IF($B$8=0,0,B5/$B$8)' },
      ],
      [
        'Crédito',
        { style: 'money', value: 500, formula: "'Dia a dia'!G7" },
        { style: 'percent', value: 500 / 5550, formula: 'IF($B$8=0,0,B6/$B$8)' },
      ],
      [
        'Pix',
        { style: 'money', value: 2050, formula: "'Dia a dia'!H7" },
        { style: 'percent', value: 2050 / 5550, formula: 'IF($B$8=0,0,B7/$B$8)' },
      ],
    ]);
    expect(payments!.rows[7]).toEqual([
      { style: 'totalText', value: 'Total' },
      { style: 'totalMoney', value: 5550, formula: 'SUM(B4:B7)' },
      { style: 'totalPercent', value: 1, formula: 'SUM(C4:C7)' },
    ]);
  });

  it('a month with no cash day: a plain line and zeros, no formula over text', () => {
    const emptyBook = buildMonthWorkbook(buildMonthReport('2027-01', []), GENERATED);
    const sheet = emptyBook.sheets[0]!;
    expect(sheet.rows[4]![0]!.value).toBe('Nenhum dia de caixa neste mês.');
    expect(sheet.merges).toContain('A5:K5');
    const total = sheet.rows[5]!;
    expect(total[col('totalCents')]).toEqual({ style: 'totalMoney', value: 0 });
    expect(total.some((cell) => cell.formula !== undefined)).toBe(false);
    expect(sheet.rows.slice(7).map((row) => row[4]!.value)).toEqual([0, 0, '—', 'sem dados', '—']);
    // The second sheet still points at the total line, which now holds zeros.
    const second = emptyBook.sheets[1]!;
    expect(second.rows[3]![1]).toEqual({ style: 'money', value: 0, formula: "'Dia a dia'!E6" });
    expect(second.rows[7]![2]).toEqual({
      style: 'totalPercent',
      value: 0,
      formula: 'SUM(C4:C7)',
    });
  });
});
