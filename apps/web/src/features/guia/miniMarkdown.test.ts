import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { TROUBLE_STEPS } from '@charity-bazaar-pos/domain/support';
import { parseInline, parseMiniMarkdown, plainText, toSections } from './miniMarkdown';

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

describe('docs/pt-BR/guia-do-operador.md', () => {
  const source = readFileSync('../../docs/pt-BR/guia-do-operador.md', 'utf8');
  const sections = toSections(parseMiniMarkdown(source));
  const headings = sections.map((section) => section.heading?.map((part) => part.text).join(''));

  it('covers the situations of a day with three computers, in order', () => {
    expect(headings).toEqual([
      undefined,
      'Atenção',
      '1. Começar o dia',
      '2. Vender',
      '3. A etiqueta não lê',
      '4. Parte no Pix e parte em dinheiro',
      '5. Errei a venda',
      '6. Trocar operador',
      '7. Movimentar gaveta',
      '8. Fechar o dia',
      'Algo deu errado?',
      'Outras dúvidas',
    ]);
  });

  it('starts with the one thing nobody may do', () => {
    expect(source).toContain('**Nunca limpe os dados do navegador deste computador.**');
  });

  it('uses only the Markdown the app can show and stays short', () => {
    expect(source).not.toMatch(/[`_#]{3,}|\[.*\]\(|^>|\|/m);
    const lists = sections.flatMap((section) =>
      section.blocks.flatMap((block) => ('items' in block ? [block] : [])),
    );
    expect(lists.flatMap((list) => list.items).length).toBeLessThanOrEqual(45);
    for (const list of lists) {
      // A step is read while doing it; the notes at the end may explain a little more.
      const longest = list.kind === 'ordered' ? 145 : 175;
      for (const item of list.items) {
        expect(item.map((part) => part.text).join('').length).toBeLessThanOrEqual(longest);
      }
    }
  });

  it('has the same plan B as the "?" screen, ending with where the contact is', () => {
    const section = sections.find(
      (candidate) => candidate.heading && plainText(candidate.heading) === 'Algo deu errado?',
    );
    const list = section?.blocks.find((block) => block.kind === 'ordered');
    const items = list && 'items' in list ? list.items.map(plainText) : [];
    expect(items.slice(0, TROUBLE_STEPS.length)).toEqual(
      TROUBLE_STEPS.map((step) => `${step.problem} ${step.action}`),
    );
    expect(items.at(-1)).toMatch(/^Não resolveu\?.*tela \?/);
    // No real phone number in the repository: the contact is only typed in the panel.
    expect(source).not.toMatch(/\d{4,5}-\d{4}/);
  });
});
