import { InvalidTemplateError } from './errors';
import type { LabelTemplate, UUID } from './types';

// ---------------------------------------------------------------------------
// Sheet geometry (everything in millimetres)
// ---------------------------------------------------------------------------

export const MAX_GRID = 20;
const EPSILON = 0.001;

export interface LabelPosition {
  /** 1-based, left to right, top to bottom. */
  number: number;
  row: number;
  column: number;
  xMm: number;
  yMm: number;
  widthMm: number;
  heightMm: number;
}

const round = (value: number) => Math.round(value * 1000) / 1000;

const fmt = (value: number) =>
  new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 }).format(value);

/** Problems of a template, as sentences ready for the editor. Empty = valid. */
export function templateProblems(t: LabelTemplate): string[] {
  const problems: string[] = [];
  const numeric: [keyof LabelTemplate, string][] = [
    ['pageWidthMm', 'Largura da folha'],
    ['pageHeightMm', 'Altura da folha'],
    ['marginTopMm', 'Margem de cima'],
    ['marginLeftMm', 'Margem da esquerda'],
    ['labelWidthMm', 'Largura da etiqueta'],
    ['labelHeightMm', 'Altura da etiqueta'],
    ['gapXMm', 'Espaço horizontal'],
    ['gapYMm', 'Espaço vertical'],
    ['columns', 'Colunas'],
    ['rows', 'Linhas'],
    ['offsetXMm', 'Ajuste horizontal'],
    ['offsetYMm', 'Ajuste vertical'],
  ];
  for (const [field, label] of numeric) {
    if (typeof t[field] !== 'number' || !Number.isFinite(t[field])) {
      problems.push(`${label}: informe um número.`);
    }
  }
  if (problems.length > 0) return problems;

  if (t.name.trim() === '') problems.push('Dê um nome ao modelo.');
  if (t.pageWidthMm <= 0 || t.pageHeightMm <= 0) {
    problems.push('O tamanho da folha precisa ser maior que zero.');
  }
  if (t.labelWidthMm <= 0 || t.labelHeightMm <= 0) {
    problems.push('O tamanho da etiqueta precisa ser maior que zero.');
  }
  for (const [value, label] of [
    [t.columns, 'colunas'],
    [t.rows, 'linhas'],
  ] as const) {
    if (!Number.isInteger(value) || value < 1 || value > MAX_GRID) {
      problems.push(`O número de ${label} precisa ser inteiro, de 1 a ${MAX_GRID}.`);
    }
  }
  if (t.marginTopMm < 0 || t.marginLeftMm < 0 || t.gapXMm < 0 || t.gapYMm < 0) {
    problems.push('Margens e espaços não podem ser negativos.');
  }
  if (problems.length > 0) return problems;

  const left = t.marginLeftMm + t.offsetXMm;
  const top = t.marginTopMm + t.offsetYMm;
  const right = left + t.columns * t.labelWidthMm + (t.columns - 1) * t.gapXMm;
  const bottom = top + t.rows * t.labelHeightMm + (t.rows - 1) * t.gapYMm;
  if (left < -EPSILON || right > t.pageWidthMm + EPSILON) {
    problems.push(
      `As etiquetas não cabem na largura da folha (ocupam de ${fmt(left)} a ${fmt(right)} mm; a folha tem ${fmt(t.pageWidthMm)} mm).`,
    );
  }
  if (top < -EPSILON || bottom > t.pageHeightMm + EPSILON) {
    problems.push(
      `As etiquetas não cabem na altura da folha (ocupam de ${fmt(top)} a ${fmt(bottom)} mm; a folha tem ${fmt(t.pageHeightMm)} mm).`,
    );
  }
  return problems;
}

export function validateTemplate(template: LabelTemplate): void {
  const problems = templateProblems(template);
  if (problems.length > 0) throw new InvalidTemplateError(problems);
}

export function labelsPerSheet(template: LabelTemplate): number {
  return template.columns * template.rows;
}

/** Position of every label on the sheet, in mm from the top-left corner. */
export function layoutLabels(template: LabelTemplate): LabelPosition[] {
  validateTemplate(template);
  const positions: LabelPosition[] = [];
  for (let row = 0; row < template.rows; row++) {
    for (let column = 0; column < template.columns; column++) {
      positions.push({
        number: row * template.columns + column + 1,
        row,
        column,
        xMm: round(
          template.marginLeftMm +
            template.offsetXMm +
            column * (template.labelWidthMm + template.gapXMm),
        ),
        yMm: round(
          template.marginTopMm +
            template.offsetYMm +
            row * (template.labelHeightMm + template.gapYMm),
        ),
        widthMm: template.labelWidthMm,
        heightMm: template.labelHeightMm,
      });
    }
  }
  return positions;
}

// ---------------------------------------------------------------------------
// Default templates
// ---------------------------------------------------------------------------

export const TEMPLATE_A4_21_ID = 'a4-21';
export const TEMPLATE_A4_24_ID = 'a4-24-recortar';

/**
 * Starting points only: the operator must check the measures printed on the
 * package of the label sheet (e.g. Pimaco) and adjust in the editor.
 */
export function defaultTemplates(): LabelTemplate[] {
  return [
    {
      // 3 x 63.5 + 2 x 2.5 = 195.5 -> side margin 7.25; 7 x 38.1 = 266.7 -> top margin 15.15
      id: TEMPLATE_A4_21_ID,
      name: 'A4 — 21 etiquetas (63,5 × 38,1 mm)',
      pageWidthMm: 210,
      pageHeightMm: 297,
      marginTopMm: 15.15,
      marginLeftMm: 7.25,
      labelWidthMm: 63.5,
      labelHeightMm: 38.1,
      gapXMm: 2.5,
      gapYMm: 0,
      columns: 3,
      rows: 7,
      offsetXMm: 0,
      offsetYMm: 0,
      isDefault: true,
    },
    {
      // Plain paper to cut out. 6 / 6.5 mm keep the content inside the area
      // that ordinary printers can actually print.
      id: TEMPLATE_A4_24_ID,
      name: 'Papel comum A4 — 24 etiquetas para recortar',
      pageWidthMm: 210,
      pageHeightMm: 297,
      marginTopMm: 6.5,
      marginLeftMm: 6,
      labelWidthMm: 66,
      labelHeightMm: 35.5,
      gapXMm: 0,
      gapYMm: 0,
      columns: 3,
      rows: 8,
      offsetXMm: 0,
      offsetYMm: 0,
      isDefault: false,
    },
  ];
}

// ---------------------------------------------------------------------------
// Label content: price + Code 128 barcode with physical (mm) dimensions
// ---------------------------------------------------------------------------

/** Minimum bar module ("X dimension") that cheap scanners read reliably. */
export const MIN_MODULE_MM = 0.33;
/** We do not go wider than this even when the label has room. */
export const MAX_MODULE_MM = 0.4;
export const MIN_BAR_HEIGHT_MM = 12;
export const MAX_BAR_HEIGHT_MM = 16;
/** White margin on each side of the bars, in modules. */
export const QUIET_ZONE_MODULES = 10;
/** Share of the label height taken by the price line. */
export const PRICE_HEIGHT_RATIO = 0.35;

const PADDING_MM = 1.5;
const BAND_MM = 3;
const STORE_NAME_MM = 3.2;
const CODE_TEXT_MM = 3;
const ROW_GAP_MM = 0.6;

/** Modules in a Code 128 symbol: start + data symbols + checksum (11 each) + stop (13). */
export function code128ModuleCount(symbolCount: number): number {
  return 11 * (symbolCount + 2) + 13;
}

export interface LabelDesign {
  paddingMm: number;
  /** Coloured side band (left edge). */
  bandMm: number;
  /** Height of the "Bazar Casa Transitória" line; 0 when hidden. */
  storeNameMm: number;
  /** Height of the price line (~35% of the label). */
  priceMm: number;
  codeTextMm: number;
  rowGapMm: number;
  barcode: {
    moduleMm: number;
    /** Number of modules of the bars alone. */
    modules: number;
    quietMm: number;
    /** Bars + both quiet zones. */
    widthMm: number;
    heightMm: number;
  };
}

/**
 * Sizes of the parts of one label for a barcode with `modules` modules.
 * Throws InvalidTemplateError when the barcode cannot be printed within spec
 * (module >= 0.33 mm, bars >= 12 mm, quiet zone >= 10 modules).
 */
export function designLabel(
  template: Pick<LabelTemplate, 'labelWidthMm' | 'labelHeightMm'>,
  modules: number,
  options: { showStoreName: boolean } = { showStoreName: true },
): LabelDesign {
  const problems: string[] = [];
  const totalModules = modules + 2 * QUIET_ZONE_MODULES;
  const availableWidth = template.labelWidthMm - BAND_MM - 2 * PADDING_MM;
  const moduleMm = Math.min(MAX_MODULE_MM, Math.floor((availableWidth / totalModules) * 100) / 100);
  if (moduleMm < MIN_MODULE_MM) {
    const needed = totalModules * MIN_MODULE_MM + BAND_MM + 2 * PADDING_MM;
    problems.push(
      `A etiqueta é estreita demais para o código de barras: precisa de pelo menos ${fmt(Math.ceil(needed * 10) / 10)} mm de largura.`,
    );
  }

  const storeNameMm = options.showStoreName ? STORE_NAME_MM : 0;
  const priceMm = round(template.labelHeightMm * PRICE_HEIGHT_RATIO);
  const gaps = (options.showStoreName ? 3 : 2) * ROW_GAP_MM;
  const fixedHeight = 2 * PADDING_MM + storeNameMm + priceMm + CODE_TEXT_MM + gaps;
  const barHeight = Math.min(MAX_BAR_HEIGHT_MM, round(template.labelHeightMm - fixedHeight));
  if (barHeight < MIN_BAR_HEIGHT_MM) {
    // Solve H - (fixed without price) - 0.35 H >= 12 for H.
    const needed = (MIN_BAR_HEIGHT_MM + fixedHeight - priceMm) / (1 - PRICE_HEIGHT_RATIO);
    problems.push(
      `A etiqueta é baixa demais para o código de barras: precisa de pelo menos ${fmt(Math.ceil(needed * 10) / 10)} mm de altura.`,
    );
  }
  if (problems.length > 0) throw new InvalidTemplateError(problems);

  return {
    paddingMm: PADDING_MM,
    bandMm: BAND_MM,
    storeNameMm,
    priceMm,
    codeTextMm: CODE_TEXT_MM,
    rowGapMm: ROW_GAP_MM,
    barcode: {
      moduleMm,
      modules,
      quietMm: round(QUIET_ZONE_MODULES * moduleMm),
      widthMm: round(totalModules * moduleMm),
      heightMm: barHeight,
    },
  };
}

// ---------------------------------------------------------------------------
// Print queue -> pages
// ---------------------------------------------------------------------------

export interface LabelJob {
  tierId: UUID;
  count: number;
}

export const MAX_LOOSE_LABELS = 500;
export const MAX_FULL_SHEETS = 20;

/** Labels needed to fill `sheets` sheets when the first one starts at `startAt`. */
export function fullSheetsLabelCount(sheets: number, perSheet: number, startAt = 1): number {
  return Math.max(0, sheets * perSheet - (startAt - 1));
}

/**
 * Distributes the queue over sheets. `startAt` (1-based) leaves the first
 * positions of the first sheet blank, to reuse a partly used sheet.
 * Each page has exactly `perSheet` slots; `null` = blank position.
 */
export function paginateLabels(
  jobs: readonly LabelJob[],
  perSheet: number,
  startAt = 1,
): (UUID | null)[][] {
  if (!Number.isInteger(perSheet) || perSheet < 1) {
    throw new InvalidTemplateError(['O modelo precisa ter pelo menos uma etiqueta por folha.']);
  }
  const first = Math.min(Math.max(1, Math.trunc(startAt)), perSheet);
  const slots: (UUID | null)[] = Array.from({ length: first - 1 }, () => null);
  for (const job of jobs) {
    const count = Math.max(0, Math.trunc(job.count));
    for (let i = 0; i < count; i++) slots.push(job.tierId);
  }
  if (slots.every((slot) => slot === null)) return [];
  const pages: (UUID | null)[][] = [];
  for (let offset = 0; offset < slots.length; offset += perSheet) {
    const page = slots.slice(offset, offset + perSheet);
    while (page.length < perSheet) page.push(null);
    pages.push(page);
  }
  return pages;
}
