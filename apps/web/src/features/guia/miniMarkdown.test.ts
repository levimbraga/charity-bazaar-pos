import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseInline, parseMiniMarkdown, toSections } from './miniMarkdown';

describe('parseMiniMarkdown', () => {
  it('reads headings, lists, paragraphs and bold', () => {
    const blocks = parseMiniMarkdown(
      [
        '# Guia',
        '',
        'Texto de',
        'duas linhas.',
        '',
        '## Vender',
        '',
        '1. Leia a **etiqueta**.',
        '2. Pague.',
        '',
        '- Aviso',
      ].join('\n'),
    );
    expect(blocks).toEqual([
      { kind: 'title', inline: [{ text: 'Guia', bold: false }] },
      { kind: 'paragraph', inline: [{ text: 'Texto de duas linhas.', bold: false }] },
      { kind: 'heading', inline: [{ text: 'Vender', bold: false }] },
      {
        kind: 'ordered',
        items: [
          [
            { text: 'Leia a ', bold: false },
            { text: 'etiqueta', bold: true },
            { text: '.', bold: false },
          ],
          [{ text: 'Pague.', bold: false }],
        ],
      },
      { kind: 'bullets', items: [[{ text: 'Aviso', bold: false }]] },
    ]);
  });

  it('keeps text without markers as it is', () => {
    expect(parseInline('2 * 3 = 6')).toEqual([{ text: '2 * 3 = 6', bold: false }]);
  });
});

describe('docs/guia-do-operador.md', () => {
  const source = readFileSync('../../docs/guia-do-operador.md', 'utf8');
  const sections = toSections(parseMiniMarkdown(source));
  const headings = sections.map((section) => section.heading?.map((part) => part.text).join(''));

  it('covers the seven situations the specification asks for, in order', () => {
    expect(headings).toEqual([
      undefined,
      '1. Abrir o caixa',
      '2. Vender',
      '3. A etiqueta não lê',
      '4. Parte no Pix e parte em dinheiro',
      '5. Errei a venda',
      '6. Fechar o caixa',
      '7. Fazer o backup',
      'Se algo der errado',
    ]);
  });

  it('uses only the Markdown the app can show and stays short', () => {
    expect(source).not.toMatch(/[`_#]{3,}|\[.*\]\(|^>|\|/m);
    const steps = sections.flatMap((section) =>
      section.blocks.flatMap((block) => ('items' in block ? block.items : [])),
    );
    expect(steps.length).toBeLessThanOrEqual(40);
    for (const step of steps) {
      expect(step.map((part) => part.text).join('').length).toBeLessThanOrEqual(90);
    }
  });
});
