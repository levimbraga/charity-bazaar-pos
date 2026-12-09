import { describe, expect, it } from 'vitest';
import { defaultTemplates } from '@charity-bazaar-pos/domain/labels';
import {
  allTemplateProblems,
  formatMm,
  fromFormValues,
  parseMm,
  toFormValues,
} from './templateForm';

const [a4With21] = defaultTemplates();
const MODULES = 90;

describe('template form values', () => {
  it('formats millimetres with a decimal comma', () => {
    expect(formatMm(63.5)).toBe('63,5');
    expect(formatMm(15.15)).toBe('15,15');
    expect(formatMm(0)).toBe('0');
    expect(formatMm(-1.5)).toBe('-1,5');
  });

  it('parses comma or dot, and rejects anything else', () => {
    expect(parseMm('63,5')).toBe(63.5);
    expect(parseMm(' 63.5 ')).toBe(63.5);
    expect(parseMm('-1,25')).toBe(-1.25);
    expect(parseMm('')).toBeNaN();
    expect(parseMm('1,2,3')).toBeNaN();
    expect(parseMm('abc')).toBeNaN();
  });

  it('round-trips a template through the form', () => {
    expect(fromFormValues(toFormValues(a4With21!), a4With21!.id)).toEqual(a4With21);
  });
});

describe('allTemplateProblems', () => {
  it('accepts both default templates', () => {
    for (const template of defaultTemplates()) {
      expect(allTemplateProblems(template, MODULES)).toEqual([]);
    }
  });

  it('explains an empty numeric field', () => {
    const values = { ...toFormValues(a4With21!), labelWidthMm: '' };
    const problems = allTemplateProblems(fromFormValues(values, 'x'), MODULES);
    expect(problems).toEqual(['Largura da etiqueta: informe um número.']);
  });

  it('explains when the labels do not fit the sheet', () => {
    const values = { ...toFormValues(a4With21!), columns: '4' };
    const problems = allTemplateProblems(fromFormValues(values, 'x'), MODULES);
    expect(problems.join(' ')).toContain('não cabem na largura da folha');
  });

  it('explains when the barcode does not fit the label', () => {
    const values = {
      ...toFormValues(a4With21!),
      labelWidthMm: '30',
      labelHeightMm: '20',
      columns: '6',
      rows: '13',
      gapXMm: '0',
    };
    const problems = allTemplateProblems(fromFormValues(values, 'x'), MODULES);
    expect(problems).toHaveLength(2);
    expect(problems[0]).toContain('estreita demais para o código de barras');
    expect(problems[1]).toContain('baixa demais para o código de barras');
  });
});
