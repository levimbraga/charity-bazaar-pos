import { InvalidTemplateError } from '@charity-bazaar-pos/domain/errors';
import { designLabel, templateProblems } from '@charity-bazaar-pos/domain/labels';
import type { LabelTemplate } from '@charity-bazaar-pos/domain/types';

export type NumericField = Exclude<keyof LabelTemplate, 'id' | 'name' | 'isDefault'>;

export const TEMPLATE_FIELDS: { key: NumericField; label: string; unit: 'mm' | '' }[] = [
  { key: 'pageWidthMm', label: 'Largura da folha', unit: 'mm' },
  { key: 'pageHeightMm', label: 'Altura da folha', unit: 'mm' },
  { key: 'columns', label: 'Colunas', unit: '' },
  { key: 'rows', label: 'Linhas', unit: '' },
  { key: 'labelWidthMm', label: 'Largura da etiqueta', unit: 'mm' },
  { key: 'labelHeightMm', label: 'Altura da etiqueta', unit: 'mm' },
  { key: 'marginLeftMm', label: 'Margem da esquerda', unit: 'mm' },
  { key: 'marginTopMm', label: 'Margem de cima', unit: 'mm' },
  { key: 'gapXMm', label: 'Espaço horizontal entre etiquetas', unit: 'mm' },
  { key: 'gapYMm', label: 'Espaço vertical entre etiquetas', unit: 'mm' },
  { key: 'offsetXMm', label: 'Ajuste fino horizontal (+ direita)', unit: 'mm' },
  { key: 'offsetYMm', label: 'Ajuste fino vertical (+ para baixo)', unit: 'mm' },
];

export type TemplateFormValues = Record<NumericField, string> & {
  name: string;
  isDefault: boolean;
};

/** "63,5" for the form (pt-BR decimal comma, no grouping). */
export function formatMm(value: number): string {
  return String(Math.round(value * 100) / 100).replace('.', ',');
}

/** Accepts "63,5", "63.5" and "-1,25". NaN when it is not a number. */
export function parseMm(text: string): number {
  const clean = text.trim().replace(',', '.');
  return /^-?\d+(\.\d+)?$/.test(clean) ? Number(clean) : Number.NaN;
}

export function toFormValues(template: LabelTemplate): TemplateFormValues {
  const values = { name: template.name, isDefault: template.isDefault } as TemplateFormValues;
  for (const { key } of TEMPLATE_FIELDS) values[key] = formatMm(template[key]);
  return values;
}

export function fromFormValues(values: TemplateFormValues, id: string): LabelTemplate {
  const template = { id, name: values.name, isDefault: values.isDefault } as LabelTemplate;
  for (const { key } of TEMPLATE_FIELDS) template[key] = parseMm(values[key]);
  return template;
}

/** Everything that stops this template from being saved/printed, as sentences. */
export function allTemplateProblems(template: LabelTemplate, barcodeModules: number): string[] {
  const problems = templateProblems(template);
  if (problems.length > 0) return problems;
  try {
    // The stricter case (store name shown) must fit, so the option can be toggled freely.
    designLabel(template, barcodeModules, { showStoreName: true });
    return [];
  } catch (error) {
    if (error instanceof InvalidTemplateError) return error.problems;
    throw error;
  }
}
