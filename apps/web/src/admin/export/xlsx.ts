// Writes a small .xlsx file in the browser from a workbook model
// (packages/domain/src/monthWorkbook.ts). An .xlsx is a zip of XML files; this
// writes only what the monthly report needs: text, numbers, dates, formulas
// (with the result already calculated, so previews on a phone show the totals),
// number formats, bold, column widths, merged cells and a frozen header.
import {
  columnName,
  spreadsheetDate,
  type CellStyle,
  type SheetCell,
  type SheetModel,
  type WorkbookModel,
} from '@charity-bazaar-pos/domain/monthWorkbook';
import { strToU8, zipSync } from 'fflate';

export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

const MAIN_NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PACKAGE_REL_NS = 'http://schemas.openxmlformats.org/package/2006/relationships';
const XML_HEADER = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

// ---- Styles -------------------------------------------------------------------------

/** Custom number formats start at 164; below that the ids are built into the spreadsheet apps. */
const NUMBER_FORMATS = {
  general: { id: 0, code: '' },
  integer: { id: 1, code: '' },
  money: { id: 164, code: '"R$"\\ #,##0.00' },
  signedMoney: { id: 165, code: '"R$"\\ #,##0.00;[Red]\\-"R$"\\ #,##0.00' },
  date: { id: 166, code: 'dd/mm/yyyy' },
  percent: { id: 167, code: '0.0%' },
} as const;
type NumberFormat = keyof typeof NUMBER_FORMATS;

const FONTS = ['normal', 'bold', 'title', 'small'] as const;
const FILLS = ['none', 'gray125', 'header'] as const;
const BORDERS = ['none', 'bottom', 'top'] as const;

interface StyleSpec {
  format: NumberFormat;
  font: (typeof FONTS)[number];
  fill: (typeof FILLS)[number];
  border: (typeof BORDERS)[number];
  align?: 'right';
  /** A little space before the text, so it does not touch the number on its left. */
  indent?: boolean;
  wrap?: boolean;
}

const plain = { font: 'normal', fill: 'none', border: 'none' } as const;
const total = { font: 'bold', fill: 'none', border: 'top' } as const;

/** The order is the style number written in each cell (0 is the spreadsheet's default). */
const STYLES: readonly (readonly [CellStyle | 'default', StyleSpec])[] = [
  ['default', { format: 'general', ...plain }],
  ['title', { format: 'general', font: 'title', fill: 'none', border: 'none' }],
  ['subtitle', { format: 'general', font: 'small', fill: 'none', border: 'none' }],
  ['header', { format: 'general', font: 'bold', fill: 'header', border: 'bottom', indent: true }],
  [
    'headerRight',
    { format: 'general', font: 'bold', fill: 'header', border: 'bottom', align: 'right' },
  ],
  ['text', { format: 'general', ...plain }],
  ['wrapText', { format: 'general', ...plain, wrap: true, indent: true }],
  ['date', { format: 'date', ...plain }],
  ['integer', { format: 'integer', ...plain }],
  ['money', { format: 'money', ...plain }],
  ['signedMoney', { format: 'signedMoney', ...plain }],
  ['percent', { format: 'percent', ...plain }],
  ['label', { format: 'general', font: 'bold', fill: 'none', border: 'none' }],
  ['totalText', { format: 'general', ...total }],
  ['totalInteger', { format: 'integer', ...total }],
  ['totalMoney', { format: 'money', ...total }],
  ['totalSignedMoney', { format: 'signedMoney', ...total }],
  ['totalPercent', { format: 'percent', ...total }],
];

const STYLE_INDEX = new Map<string, number>(STYLES.map(([key], index) => [key, index]));
const FORMAT_OF = new Map<string, NumberFormat>(STYLES.map(([key, spec]) => [key, spec.format]));

function stylesXml(): string {
  const formats = Object.values(NUMBER_FORMATS).filter((format) => format.code !== '');
  const face = '<name val="Calibri"/><family val="2"/>';
  const xfs = STYLES.map(([, spec]) => {
    const parts = [
      spec.align ? ` horizontal="${spec.align}"` : '',
      spec.indent ? ' horizontal="left" indent="1"' : '',
      spec.wrap ? ' wrapText="1" vertical="top"' : '',
    ].join('');
    const alignment = parts ? `<alignment${parts}/>` : '';
    const attributes =
      `numFmtId="${NUMBER_FORMATS[spec.format].id}" fontId="${FONTS.indexOf(spec.font)}" ` +
      `fillId="${FILLS.indexOf(spec.fill)}" borderId="${BORDERS.indexOf(spec.border)}" xfId="0" ` +
      'applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"' +
      (alignment ? ' applyAlignment="1"' : '');
    return alignment ? `<xf ${attributes}>${alignment}</xf>` : `<xf ${attributes}/>`;
  });
  return (
    XML_HEADER +
    `<styleSheet xmlns="${MAIN_NS}">` +
    `<numFmts count="${formats.length}">` +
    formats
      .map((format) => `<numFmt numFmtId="${format.id}" formatCode="${escapeXml(format.code)}"/>`)
      .join('') +
    '</numFmts>' +
    `<fonts count="${FONTS.length}">` +
    `<font><sz val="11"/>${face}</font>` +
    `<font><b/><sz val="11"/>${face}</font>` +
    `<font><b/><sz val="14"/>${face}</font>` +
    `<font><sz val="9"/><color rgb="FF475569"/>${face}</font>` +
    '</fonts>' +
    `<fills count="${FILLS.length}">` +
    '<fill><patternFill patternType="none"/></fill>' +
    '<fill><patternFill patternType="gray125"/></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FFE2E8F0"/><bgColor indexed="64"/></patternFill></fill>' +
    '</fills>' +
    `<borders count="${BORDERS.length}">` +
    '<border><left/><right/><top/><bottom/><diagonal/></border>' +
    '<border><left/><right/><top/><bottom style="thin"><color rgb="FF64748B"/></bottom><diagonal/></border>' +
    '<border><left/><right/><top style="thin"><color rgb="FF0F172A"/></top><bottom/><diagonal/></border>' +
    '</borders>' +
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    `<cellXfs count="${xfs.length}">${xfs.join('')}</cellXfs>` +
    '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
    '</styleSheet>'
  );
}

// ---- Values -------------------------------------------------------------------------

/** Text for XML: the five entities, and no character XML 1.0 forbids. */
export function escapeXml(value: string): string {
  return value
    .replace(/[^\t\n\r -퟿-�\u{10000}-\u{10FFFF}]/gu, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/** `-1234.05` from -123405 cents, with integer arithmetic only. */
export function centsToDecimal(cents: number): string {
  if (!Number.isSafeInteger(cents)) throw new Error(`xlsx: money must be integer cents: ${cents}`);
  const abs = Math.abs(cents);
  return `${cents < 0 ? '-' : ''}${Math.trunc(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

function numberText(cell: SheetCell, format: NumberFormat): string | null {
  const { value } = cell;
  if (value === null) return null;
  if (format === 'date') {
    if (typeof value !== 'string') throw new Error('xlsx: a date cell needs a day key');
    return String(spreadsheetDate(value));
  }
  if (typeof value !== 'number') return null;
  if (!Number.isFinite(value)) throw new Error('xlsx: a number cell needs a finite number');
  return format === 'money' || format === 'signedMoney' ? centsToDecimal(value) : String(value);
}

class SharedStrings {
  private readonly index = new Map<string, number>();
  private uses = 0;

  add(value: string): number {
    this.uses += 1;
    const known = this.index.get(value);
    if (known !== undefined) return known;
    const position = this.index.size;
    this.index.set(value, position);
    return position;
  }

  xml(): string {
    const items = [...this.index.keys()]
      .map((value) => `<si><t xml:space="preserve">${escapeXml(value)}</t></si>`)
      .join('');
    return (
      XML_HEADER +
      `<sst xmlns="${MAIN_NS}" count="${this.uses}" uniqueCount="${this.index.size}">${items}</sst>`
    );
  }
}

// ---- Sheets -------------------------------------------------------------------------

function cellXml(cell: SheetCell, reference: string, strings: SharedStrings): string {
  const style = STYLE_INDEX.get(cell.style);
  const format = FORMAT_OF.get(cell.style);
  if (style === undefined || format === undefined) {
    throw new Error(`xlsx: unknown cell style ${cell.style}`);
  }
  const open = `<c r="${reference}" s="${style}"`;
  const formula = cell.formula === undefined ? '' : `<f>${escapeXml(cell.formula)}</f>`;
  const number = numberText(cell, format);
  if (number !== null) return `${open}>${formula}<v>${number}</v></c>`;
  if (typeof cell.value === 'string') {
    // A formula whose result is text keeps the text itself as the calculated value.
    if (formula) return `${open} t="str">${formula}<v>${escapeXml(cell.value)}</v></c>`;
    return `${open} t="s"><v>${strings.add(cell.value)}</v></c>`;
  }
  return formula ? `${open}>${formula}</c>` : `${open}/>`;
}

function sheetXml(sheet: SheetModel, first: boolean, strings: SharedStrings): string {
  const columns = Math.max(1, sheet.columnWidths.length, ...sheet.rows.map((row) => row.length));
  const rows = sheet.rows
    .map((row, rowIndex) => {
      const number = rowIndex + 1;
      const cells = row
        .map((cell, columnIndex) => cellXml(cell, `${columnName(columnIndex)}${number}`, strings))
        .join('');
      return cells === '' ? `<row r="${number}"/>` : `<row r="${number}">${cells}</row>`;
    })
    .join('');
  const pane =
    sheet.frozenRows > 0
      ? `<pane ySplit="${sheet.frozenRows}" topLeftCell="A${sheet.frozenRows + 1}" activePane="bottomLeft" state="frozen"/>`
      : '';
  const view = `<sheetView workbookViewId="0"${first ? ' tabSelected="1"' : ''}`;
  return (
    XML_HEADER +
    `<worksheet xmlns="${MAIN_NS}">` +
    '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>' +
    `<dimension ref="A1:${columnName(columns - 1)}${Math.max(1, sheet.rows.length)}"/>` +
    `<sheetViews>${pane ? `${view}>${pane}</sheetView>` : `${view}/>`}</sheetViews>` +
    '<sheetFormatPr defaultRowHeight="15"/>' +
    (sheet.columnWidths.length > 0
      ? `<cols>${sheet.columnWidths
          .map(
            (width, index) =>
              `<col min="${index + 1}" max="${index + 1}" width="${width}" customWidth="1"/>`,
          )
          .join('')}</cols>`
      : '') +
    `<sheetData>${rows}</sheetData>` +
    (sheet.merges.length > 0
      ? `<mergeCells count="${sheet.merges.length}">${sheet.merges
          .map((reference) => `<mergeCell ref="${reference}"/>`)
          .join('')}</mergeCells>`
      : '') +
    '<pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/>' +
    // Paper 9 is A4. As wide as one page, as many pages down as needed.
    `<pageSetup paperSize="9" orientation="${sheet.landscape ? 'landscape' : 'portrait'}" fitToWidth="1" fitToHeight="0"/>` +
    '</worksheet>'
  );
}

const FORBIDDEN_IN_SHEET_NAME = /[\\/?*[\]:]/;

function assertSheetNames(sheets: readonly SheetModel[]): void {
  const seen = new Set<string>();
  for (const { name } of sheets) {
    const key = name.toLowerCase();
    if (name === '' || name.length > 31 || FORBIDDEN_IN_SHEET_NAME.test(name) || seen.has(key)) {
      throw new Error(`xlsx: invalid sheet name "${name}"`);
    }
    seen.add(key);
  }
}

/** The bytes of the .xlsx file. */
export function writeXlsx(workbook: WorkbookModel): Uint8Array {
  if (workbook.sheets.length === 0) throw new Error('xlsx: a workbook needs at least one sheet');
  assertSheetNames(workbook.sheets);
  const strings = new SharedStrings();
  const sheets = workbook.sheets.map((sheet, index) => sheetXml(sheet, index === 0, strings));
  const count = sheets.length;

  const contentTypes =
    XML_HEADER +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
    sheets
      .map(
        (_, index) =>
          `<Override PartName="/xl/worksheets/sheet${index + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
      )
      .join('') +
    '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
    '<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>' +
    '</Types>';

  const rootRels =
    XML_HEADER +
    `<Relationships xmlns="${PACKAGE_REL_NS}">` +
    `<Relationship Id="rId1" Type="${REL_NS}/officeDocument" Target="xl/workbook.xml"/>` +
    '</Relationships>';

  const workbookXml =
    XML_HEADER +
    `<workbook xmlns="${MAIN_NS}" xmlns:r="${REL_NS}">` +
    '<bookViews><workbookView/></bookViews>' +
    '<sheets>' +
    workbook.sheets
      .map(
        (sheet, index) =>
          `<sheet name="${escapeXml(sheet.name)}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`,
      )
      .join('') +
    '</sheets>' +
    // The totals are written already calculated, and recalculated when the file is opened.
    '<calcPr calcId="191029" fullCalcOnLoad="1"/>' +
    '</workbook>';

  const workbookRels =
    XML_HEADER +
    `<Relationships xmlns="${PACKAGE_REL_NS}">` +
    sheets
      .map(
        (_, index) =>
          `<Relationship Id="rId${index + 1}" Type="${REL_NS}/worksheet" Target="worksheets/sheet${index + 1}.xml"/>`,
      )
      .join('') +
    `<Relationship Id="rId${count + 1}" Type="${REL_NS}/styles" Target="styles.xml"/>` +
    `<Relationship Id="rId${count + 2}" Type="${REL_NS}/sharedStrings" Target="sharedStrings.xml"/>` +
    '</Relationships>';

  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8(contentTypes),
    '_rels/.rels': strToU8(rootRels),
    'xl/workbook.xml': strToU8(workbookXml),
    'xl/_rels/workbook.xml.rels': strToU8(workbookRels),
    'xl/styles.xml': strToU8(stylesXml()),
    'xl/sharedStrings.xml': strToU8(strings.xml()),
  };
  sheets.forEach((xml, index) => {
    files[`xl/worksheets/sheet${index + 1}.xml`] = strToU8(xml);
  });
  // A fixed date inside the zip: the same report always gives the same bytes.
  return zipSync(files, { level: 6, mtime: new Date(2026, 0, 1) });
}
