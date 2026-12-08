import { describe, expect, it } from 'vitest';
import { summarizeDay } from './closing';
import { CSV_BOM } from './csv';
import { buildMonthCsv, buildMonthReport, dayNotes, type MonthDayInput } from './monthReport';
import { MONTH_REPORT_COLUMNS, MONTH_REPORT_LAYOUT, monthReportCell } from './reportLayout';
import { T0, makeDay, makeItem, makeMovement, makePayment, makeSale } from './test/factories';
import type { CashDay, CashMovement, Payment, Sale } from './types';

let n = 0;
function entry(
  dayId: string,
  spec: { cash?: number; debit?: number; credit?: number; pix?: number; qty?: number }[],
  dayOverrides: Partial<CashDay> = {},
  movements: CashMovement[] = [],
  saleOverrides: Partial<Sale> = {},
): MonthDayInput {
  const day = makeDay({ id: dayId, closedAt: T0, countedCashCents: null, ...dayOverrides });
  const sales: Sale[] = [];
  const payments: Payment[] = [];
  const items = [];
  for (const s of spec) {
    const id = `s${++n}`;
    const total = (s.cash ?? 0) + (s.debit ?? 0) + (s.credit ?? 0) + (s.pix ?? 0);
    sales.push(
      makeSale({
        id,
        cashDayId: dayId,
        totalCents: total,
        itemCount: s.qty ?? 1,
        ...saleOverrides,
      }),
    );
    items.push(makeItem({ saleId: id, priceCents: total, qty: s.qty ?? 1 }));
    if (s.cash)
      payments.push(makePayment(id, 'cash', s.cash, { receivedCents: s.cash, changeCents: 0 }));
    if (s.debit) payments.push(makePayment(id, 'debit', s.debit));
    if (s.credit) payments.push(makePayment(id, 'credit', s.credit));
    if (s.pix) payments.push(makePayment(id, 'pix', s.pix));
  }
  return { day, summary: summarizeDay(day, sales, items, payments, movements) };
}

describe('buildMonthReport', () => {
  it('one line per day, in order, with the totals of the month', () => {
    const report = buildMonthReport('2026-12', [
      entry('day-2026-12-09', [{ pix: 2000, qty: 2 }], { countedCashCents: 0 }),
      entry(
        'day-2026-12-02',
        [{ cash: 1000 }, { debit: 1500, qty: 3 }, { credit: 500, cash: 500 }],
        { openingFloatCents: 5000, countedCashCents: 6400 },
      ),
    ]);
    expect(report.title).toBe('Bazar Casa Transitória — Relatório de dezembro de 2026');
    expect(report.rows.map((row) => row.date)).toEqual(['02/12/2026', '09/12/2026']);
    expect(report.rows[0]).toMatchObject({
      dayId: 'day-2026-12-02',
      weekday: 'quarta-feira',
      closed: true,
      salesCount: 3,
      itemsCount: 5,
      cashCents: 1500,
      debitCents: 1500,
      creditCents: 500,
      pixCents: 0,
      totalCents: 3500,
      cashDifferenceCents: -100,
    });
    expect(report.totals).toEqual({
      salesCount: 4,
      itemsCount: 7,
      cashCents: 1500,
      debitCents: 1500,
      creditCents: 500,
      pixCents: 2000,
      totalCents: 5500,
      cashDifferenceCents: -100,
    });
    expect(report.daysOpen).toBe(2);
    expect(report.averagePerDayCents).toBe(2750);
    expect(report.bestDay).toEqual({ date: '02/12/2026', dayKey: '2026-12-02', totalCents: 3500 });
    // in every row and in the total, the four methods add up to the total
    for (const row of [...report.rows, report.totals]) {
      expect(row.cashCents + row.debitCents + row.creditCents + row.pixCents).toBe(row.totalCents);
    }
  });

  it('a month without sales is an empty report, not an error', () => {
    const report = buildMonthReport('2026-11', []);
    expect(report.rows).toEqual([]);
    expect(report.totals.totalCents).toBe(0);
    expect(report.daysOpen).toBe(0);
    expect(report.averagePerDayCents).toBe(0);
    expect(report.bestDay).toBeNull();
    expect(report.changeFromPreviousPct).toBeNull();
  });

  it('a day that opened but sold nothing is listed with zeros and is not the best day', () => {
    const report = buildMonthReport('2026-12', [
      entry('day-2026-12-05', [], { countedCashCents: 0 }),
    ]);
    expect(report.rows).toHaveLength(1);
    expect(report.rows[0]).toMatchObject({ salesCount: 0, totalCents: 0, cashDifferenceCents: 0 });
    expect(report.bestDay).toBeNull();
  });

  it('a day that was never closed has no cash difference and says so', () => {
    const report = buildMonthReport('2026-12', [
      entry('day-2026-12-03', [{ cash: 1000 }], { closedAt: null }),
    ]);
    expect(report.rows[0]).toMatchObject({
      closed: false,
      cashDifferenceCents: null,
      totalCents: 1000,
      notes: 'Dia ainda não fechado',
    });
    expect(report.totals.cashDifferenceCents).toBe(0);
  });

  it('change of month: a day belongs to the month of its id, not to the clock of the sale', () => {
    // sold at 23:50 of 30/11 in São Paulo = 02:50 UTC of 01/12
    const lateNight = entry('day-2026-11-30', [{ cash: 700 }], {}, [], {
      createdAt: '2026-12-01T02:50:00.000Z',
    });
    const first = entry('day-2026-12-01', [{ cash: 900 }]);
    const january = entry('day-2027-01-02', [{ cash: 100 }]);
    const december = buildMonthReport('2026-12', [lateNight, first, january]);
    expect(december.rows.map((row) => row.dayId)).toEqual(['day-2026-12-01']);
    expect(december.totals.totalCents).toBe(900);
    expect(buildMonthReport('2026-11', [lateNight, first]).totals.totalCents).toBe(700);
    expect(buildMonthReport('2027-01', [lateNight, first, january]).totals.totalCents).toBe(100);
  });

  it('compares with the previous month', () => {
    const days = [entry('day-2026-12-01', [{ cash: 11000 }])];
    expect(buildMonthReport('2026-12', days, 10000).changeFromPreviousPct).toBe(10);
    expect(buildMonthReport('2026-12', days, 22000).changeFromPreviousPct).toBe(-50);
    expect(buildMonthReport('2026-12', days, 30000).changeFromPreviousPct).toBe(-63.3);
    expect(buildMonthReport('2026-12', days, 0).changeFromPreviousPct).toBeNull();
    expect(buildMonthReport('2026-12', days, null).previousMonthTotalCents).toBeNull();
  });
});

describe('dayNotes', () => {
  it('highlights what arrived after the closing, forced closings and drawer movements', () => {
    const late = entry(
      'day-2026-12-04',
      [{ cash: 3000 }],
      { forcedClose: true, countedCashCents: 0, closingNotes: ' Faltou energia ' },
      [
        makeMovement({ cashDayId: 'day-2026-12-04', type: 'withdrawal', amountCents: 10000 }),
        makeMovement({
          cashDayId: 'day-2026-12-04',
          type: 'deposit',
          amountCents: 2000,
          lateAfterClose: true,
        }),
      ],
      { lateAfterClose: true },
    );
    expect(dayNotes(late.day, late.summary)).toBe(
      '1 venda após o fechamento (R$ 30,00). 1 movimento de gaveta após o fechamento. ' +
        'Fechado com caixa ainda sem enviar. Sangria R$ 100,00. Reforço R$ 20,00. Faltou energia',
    );
    expect(buildMonthReport('2026-12', [late]).rows[0]?.lateSalesCount).toBe(1);
  });

  it('a forgotten day closed without counting says the drawer was not counted', () => {
    const forgotten = entry('day-2026-12-06', [{ pix: 100 }]);
    expect(dayNotes(forgotten.day, forgotten.summary)).toBe('Gaveta não contada');
    expect(buildMonthReport('2026-12', [forgotten]).rows[0]?.cashDifferenceCents).toBeNull();
  });

  it('nothing to say on a normal day', () => {
    const normal = entry('day-2026-12-07', [{ cash: 100 }], { countedCashCents: 100 });
    expect(dayNotes(normal.day, normal.summary)).toBe('');
  });
});

describe('report layout', () => {
  it('has the columns the board asked for, in order', () => {
    expect(MONTH_REPORT_COLUMNS.map((column) => column.header)).toEqual([
      'Data',
      'Dia da semana',
      'Vendas',
      'Peças',
      'Dinheiro',
      'Débito',
      'Crédito',
      'Pix',
      'Total',
      'Diferença de caixa',
      'Observações',
    ]);
    expect(MONTH_REPORT_LAYOUT.fileBase('2026-12')).toBe('relatorio-bazar-2026-12');
  });

  it('every column reads a field that exists in the row', () => {
    const [row] = buildMonthReport('2026-12', [entry('day-2026-12-01', [{ cash: 100 }])]).rows;
    for (const column of MONTH_REPORT_COLUMNS) {
      expect(row && monthReportCell(row, column.key)).not.toBeUndefined();
    }
  });
});

describe('buildMonthCsv', () => {
  it('writes one line per day and the total line, in Excel pt-BR format', () => {
    const report = buildMonthReport('2026-12', [
      entry('day-2026-12-02', [{ cash: 1000 }, { pix: 250 }], {
        openingFloatCents: 0,
        countedCashCents: 900,
        closingNotes: '=SOMA(A1)',
      }),
      entry('day-2026-12-03', [{ debit: 5000 }], { closedAt: null }),
    ]);
    const lines = buildMonthCsv(report).replace(CSV_BOM, '').split('\r\n');
    expect(lines[0]).toBe(
      'Data;Dia da semana;Vendas;Peças;Dinheiro;Débito;Crédito;Pix;Total;Diferença de caixa;Observações',
    );
    expect(lines[1]).toBe(
      "02/12/2026;quarta-feira;2;2;10,00;0,00;0,00;2,50;12,50;-1,00;'=SOMA(A1)",
    );
    expect(lines[2]).toBe(
      '03/12/2026;quinta-feira;1;1;0,00;50,00;0,00;0,00;50,00;;Dia ainda não fechado',
    );
    expect(lines[3]).toBe('Total do mês;;3;3;10,00;50,00;0,00;2,50;62,50;-1,00;');
    expect(lines[4]).toBe('');
  });
});
