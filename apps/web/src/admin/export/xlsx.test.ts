import { writeFileSync } from 'node:fs';
import { summarizeDay } from '@charity-bazaar-pos/domain/closing';
import { buildMonthReport, type MonthDayInput } from '@charity-bazaar-pos/domain/monthReport';
import { buildMonthWorkbook, type WorkbookModel } from '@charity-bazaar-pos/domain/monthWorkbook';
import { T0, makeDay, makePayment, makeSale } from '@charity-bazaar-pos/domain/test/factories';
import type { Payment, PaymentMethod, Sale } from '@charity-bazaar-pos/domain/types';
import { strFromU8, unzipSync } from 'fflate';
import { JSDOM } from 'jsdom';
import { describe, expect, it } from 'vitest';
import { centsToDecimal, escapeXml, writeXlsx } from './xlsx';

// ---- Reading the file back (independent of the writer's own helpers) ----------------

interface ReadCell {
  /** 's' shared string, 'str' text result of a formula, '' number. */
  type: string;
  style: number;
  formula: string | null;
  /** The text for strings, the number as written for numbers, null when empty. */
  value: string | null;
}

// The test itself runs in plain Node (as the zip library expects); only the XML parser is borrowed.
const { DOMParser } = new JSDOM('').window;

function parseXml(xml: string): Document {
  const document = new DOMParser().parseFromString(xml, 'application/xml');
  const problem = document.querySelector('parsererror');
  if (problem) throw new Error(`not well-formed XML: ${problem.textContent}`);
  return document;
}

function readXlsx(bytes: Uint8Array) {
  const files = unzipSync(bytes);
  const part = (name: string): Document => {
    const file = files[name];
    if (!file) throw new Error(`missing part ${name}`);
    return parseXml(strFromU8(file));
  };
  const strings = [...part('xl/sharedStrings.xml').querySelectorAll('si')].map(
    (item) => item.textContent ?? '',
  );
  const styles = part('xl/styles.xml');
  const customFormats = new Map(
    [...styles.querySelectorAll('numFmt')].map((format) => [
      format.getAttribute('numFmtId'),
      format.getAttribute('formatCode'),
    ]),
  );
  const fonts = [...styles.querySelectorAll('fonts > font')];
  const xfs = [...styles.querySelectorAll('cellXfs > xf')].map((xf) => ({
    numFmtId: xf.getAttribute('numFmtId'),
    format: customFormats.get(xf.getAttribute('numFmtId')) ?? null,
    bold: fonts[Number(xf.getAttribute('fontId'))]?.querySelector('b') !== null,
  }));
  const workbook = part('xl/workbook.xml');
  const sheets = [...workbook.querySelectorAll('sheet')].map((sheet, index) => {
    const document = part(`xl/worksheets/sheet${index + 1}.xml`);
    const cells = new Map<string, ReadCell>();
    for (const cell of document.querySelectorAll('c')) {
      const type = cell.getAttribute('t') ?? '';
      const raw = cell.querySelector('v')?.textContent ?? null;
      cells.set(cell.getAttribute('r') ?? '', {
        type,
        style: Number(cell.getAttribute('s')),
        formula: cell.querySelector('f')?.textContent ?? null,
        value: type === 's' && raw !== null ? (strings[Number(raw)] ?? null) : raw,
      });
    }
    return { name: sheet.getAttribute('name'), document, cells };
  });
  return { files, workbook, xfs, sheets };
}

// ---- A month to export ----------------------------------------------------------------

let n = 0;
function day(
  dayId: string,
  sales: Partial<Record<PaymentMethod, number>>[],
  notes = '',
): MonthDayInput {
  const cashDay = makeDay({
    id: dayId,
    closedAt: T0,
    openingFloatCents: 0,
    countedCashCents: 0,
    closingNotes: notes,
  });
  const list: Sale[] = [];
  const payments: Payment[] = [];
  for (const spec of sales) {
    const id = `x${++n}`;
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

const report = buildMonthReport(
  '2026-12',
  [
    day('day-2026-12-02', [{ cash: 1000 }, { debit: 1500 }, { credit: 500, cash: 500 }]),
    day('day-2026-12-09', [{ pix: 123_405 }], 'Faltou troco & "moedas" <1>'),
  ],
  4000,
);
const workbook = buildMonthWorkbook(report, '2026-12-31T21:05:00.000Z');

describe('writeXlsx', () => {
  const bytes = writeXlsx(workbook);
  const file = readXlsx(bytes);

  it('is a zip with the parts a spreadsheet app expects, all well-formed XML', () => {
    expect(Object.keys(file.files).sort()).toEqual([
      '[Content_Types].xml',
      '_rels/.rels',
      'xl/_rels/workbook.xml.rels',
      'xl/sharedStrings.xml',
      'xl/styles.xml',
      'xl/workbook.xml',
      'xl/worksheets/sheet1.xml',
      'xl/worksheets/sheet2.xml',
    ]);
    for (const [name, content] of Object.entries(file.files)) {
      expect(() => parseXml(strFromU8(content)), name).not.toThrow();
    }
    // A zip starts with "PK".
    expect([...bytes.slice(0, 2)]).toEqual([0x50, 0x4b]);
    expect(file.sheets.map((sheet) => sheet.name)).toEqual(['Dia a dia', 'Formas de pagamento']);
    expect(file.workbook.querySelector('calcPr')?.getAttribute('fullCalcOnLoad')).toBe('1');
  });

  it('title, headers and texts come back as written', () => {
    const cells = file.sheets[0]!.cells;
    expect(cells.get('A1')?.value).toBe('Bazar Casa Transitória — Relatório de dezembro de 2026');
    expect(cells.get('A4')?.value).toBe('Data');
    expect(cells.get('K4')?.value).toBe('Observações');
    expect(file.xfs[cells.get('A4')!.style]?.bold).toBe(true);
    expect(cells.get('B5')?.value).toBe('quarta-feira');
    // Special characters survive the trip.
    expect(cells.get('K6')?.value).toBe('Faltou troco & "moedas" <1>');
  });

  it('money is a number with a currency format, never text', () => {
    const cells = file.sheets[0]!.cells;
    const total = cells.get('I5')!;
    expect(total.type).toBe('');
    expect(total.value).toBe('35.00');
    expect(file.xfs[total.style]?.format).toBe('"R$"\\ #,##0.00');
    expect(cells.get('H6')?.value).toBe('1234.05');
    // The cash difference may be negative and has its own format.
    const difference = cells.get('J5')!;
    expect(difference.value).toBe('-15.00');
    expect(file.xfs[difference.style]?.format).toContain('[Red]');
    // Counts are whole numbers.
    expect(cells.get('C5')).toMatchObject({ type: '', value: '3' });
    expect(file.xfs[cells.get('C5')!.style]?.numFmtId).toBe('1');
  });

  it('dates are real dates (a day number with the dd/mm/yyyy format)', () => {
    const date = file.sheets[0]!.cells.get('A5')!;
    expect(date.type).toBe('');
    expect(date.value).toBe('46358');
    expect(file.xfs[date.style]?.format).toBe('dd/mm/yyyy');
    // 46358 days after 30/12/1899 is 02/12/2026.
    const asDate = new Date(Date.UTC(1899, 11, 30) + 46358 * 86_400_000);
    expect(asDate.toISOString().slice(0, 10)).toBe('2026-12-02');
  });

  it('the total line holds SUM formulas and their result', () => {
    const cells = file.sheets[0]!.cells;
    expect(cells.get('A7')?.value).toBe('Total do mês');
    expect(cells.get('C7')).toMatchObject({ formula: 'SUM(C5:C6)', value: '4', type: '' });
    expect(cells.get('E7')).toMatchObject({ formula: 'SUM(E5:E6)', value: '15.00' });
    expect(cells.get('I7')).toMatchObject({ formula: 'SUM(I5:I6)', value: '1269.05' });
    expect(cells.get('J7')).toMatchObject({ formula: 'SUM(J5:J6)', value: '-15.00' });
    expect(file.xfs[cells.get('I7')!.style]).toMatchObject({
      bold: true,
      format: '"R$"\\ #,##0.00',
    });
    // The results written in the file add up to what the days say.
    const sum = ['I5', 'I6'].reduce((acc, ref) => acc + Number(cells.get(ref)?.value), 0);
    expect(sum).toBeCloseTo(Number(cells.get('I7')?.value), 2);
  });

  it('second sheet: one line per payment method, read from the first sheet', () => {
    const cells = file.sheets[1]!.cells;
    expect(cells.get('A4')?.value).toBe('Dinheiro');
    expect(cells.get('B4')).toMatchObject({ formula: "'Dia a dia'!E7", value: '15.00' });
    expect(cells.get('B7')).toMatchObject({ formula: "'Dia a dia'!H7", value: '1234.05' });
    expect(cells.get('B8')).toMatchObject({ formula: 'SUM(B4:B7)', value: '1269.05' });
    expect(cells.get('C8')).toMatchObject({ formula: 'SUM(C4:C7)', value: '1' });
    expect(file.xfs[cells.get('C4')!.style]?.format).toBe('0.0%');
  });

  it('header frozen, columns sized, landscape A4 on one page wide', () => {
    const sheet = file.sheets[0]!.document;
    expect(sheet.querySelector('pane')?.getAttribute('ySplit')).toBe('4');
    expect(sheet.querySelector('pane')?.getAttribute('state')).toBe('frozen');
    expect(sheet.querySelectorAll('cols > col')).toHaveLength(11);
    expect(sheet.querySelector('col')?.getAttribute('width')).toBe('12');
    expect(
      [...sheet.querySelectorAll('mergeCell')].map((m) => m.getAttribute('ref')).slice(0, 2),
    ).toEqual(['A1:K1', 'A2:K2']);
    const page = sheet.querySelector('pageSetup');
    expect(page?.getAttribute('orientation')).toBe('landscape');
    expect(page?.getAttribute('paperSize')).toBe('9');
    expect(page?.getAttribute('fitToWidth')).toBe('1');
  });

  it('the same report always gives the same file', () => {
    expect(writeXlsx(workbook)).toEqual(bytes);
  });

  it('a month without days still makes a valid file, with zeros in the total', () => {
    const empty = readXlsx(
      writeXlsx(buildMonthWorkbook(buildMonthReport('2027-01', []), '2027-01-31T12:00:00.000Z')),
    );
    const cells = empty.sheets[0]!.cells;
    expect(cells.get('A5')?.value).toBe('Nenhum dia de caixa neste mês.');
    expect(cells.get('I6')).toMatchObject({ formula: null, value: '0.00' });
  });

  it('refuses a workbook a spreadsheet app would call corrupt', () => {
    const sheet = workbook.sheets[0]!;
    const withName = (name: string): WorkbookModel => ({ sheets: [{ ...sheet, name }] });
    expect(() => writeXlsx({ sheets: [] })).toThrow(/at least one sheet/);
    expect(() => writeXlsx(withName('a/b'))).toThrow(/invalid sheet name/);
    expect(() => writeXlsx(withName('x'.repeat(32)))).toThrow(/invalid sheet name/);
    expect(() => writeXlsx({ sheets: [sheet, { ...sheet, name: 'DIA A DIA' }] })).toThrow(
      /invalid sheet name/,
    );
    expect(() =>
      writeXlsx({ sheets: [{ ...sheet, rows: [[{ style: 'money', value: 10.5 }]] }] }),
    ).toThrow(/integer cents/);
    expect(() =>
      writeXlsx({ sheets: [{ ...sheet, rows: [[{ style: 'integer', value: Number.NaN }]] }] }),
    ).toThrow(/finite/);
    expect(() =>
      writeXlsx({ sheets: [{ ...sheet, rows: [[{ style: 'date', value: 46358 }]] }] }),
    ).toThrow(/day key/);
  });

  // `XLSX_OUT=/path/file.xlsx pnpm vitest run src/admin/export/xlsx.test.ts` saves the file,
  // to open it in a real spreadsheet app while developing.
  it.runIf(process.env.XLSX_OUT)('saves a sample for manual inspection', () => {
    writeFileSync(process.env.XLSX_OUT as string, bytes);
  });
});

describe('escapeXml and centsToDecimal', () => {
  it('escapes markup and drops characters XML does not accept', () => {
    expect(escapeXml(`a & b < c > d "e" 'f'`)).toBe(
      'a &amp; b &lt; c &gt; d &quot;e&quot; &apos;f&apos;',
    );
    expect(escapeXml('ok\u0000\u0008\u000b￾ fim')).toBe('ok fim');
    expect(escapeXml('linha 1\nlinha 2\tfim — ção 😀')).toBe('linha 1\nlinha 2\tfim — ção 😀');
  });

  it('turns integer cents into a decimal number without floating point', () => {
    expect(centsToDecimal(0)).toBe('0.00');
    expect(centsToDecimal(5)).toBe('0.05');
    expect(centsToDecimal(123_405)).toBe('1234.05');
    expect(centsToDecimal(-1500)).toBe('-15.00');
    expect(centsToDecimal(-7)).toBe('-0.07');
    expect(() => centsToDecimal(0.5)).toThrow();
  });
});
