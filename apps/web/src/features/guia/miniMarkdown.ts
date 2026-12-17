// Tiny reader for the subset of Markdown used by docs/pt-BR/guia-do-operador.md:
// headings (#, ##), numbered lists, bullet lists, paragraphs and **bold**.
// The guide has one source (the .md file) for both the repository and the app.

export type Inline = { text: string; bold: boolean };

export type Block =
  | { kind: 'title'; inline: Inline[] }
  | { kind: 'heading'; inline: Inline[] }
  | { kind: 'paragraph'; inline: Inline[] }
  | { kind: 'ordered' | 'bullets'; items: Inline[][] };

export interface GuideSection {
  heading: Inline[] | null;
  blocks: Block[];
}

export function parseInline(text: string): Inline[] {
  return text
    .split(/(\*\*[^*]+\*\*)/)
    .filter((part) => part !== '')
    .map((part) =>
      part.startsWith('**') && part.endsWith('**')
        ? { text: part.slice(2, -2), bold: true }
        : { text: part, bold: false },
    );
}

export function parseMiniMarkdown(source: string): Block[] {
  const blocks: Block[] = [];
  let paragraph: string[] = [];
  const flush = () => {
    if (paragraph.length > 0) {
      blocks.push({ kind: 'paragraph', inline: parseInline(paragraph.join(' ')) });
      paragraph = [];
    }
  };
  const addItem = (kind: 'ordered' | 'bullets', text: string) => {
    flush();
    const last = blocks.at(-1);
    if (last && last.kind === kind) last.items.push(parseInline(text));
    else blocks.push({ kind, items: [parseInline(text)] });
  };

  for (const raw of source.split(/\r?\n/)) {
    const line = raw.trim();
    const ordered = /^\d+\.\s+(.*)$/.exec(line);
    const bullet = /^[-*]\s+(.*)$/.exec(line);
    if (line === '') flush();
    else if (line.startsWith('## ')) {
      flush();
      blocks.push({ kind: 'heading', inline: parseInline(line.slice(3)) });
    } else if (line.startsWith('# ')) {
      flush();
      blocks.push({ kind: 'title', inline: parseInline(line.slice(2)) });
    } else if (ordered) addItem('ordered', ordered[1]!);
    else if (bullet) addItem('bullets', bullet[1]!);
    else paragraph.push(line);
  }
  flush();
  return blocks;
}

/** Groups the blocks under their "##" headings so a section never splits across columns. */
export function toSections(blocks: readonly Block[]): GuideSection[] {
  const sections: GuideSection[] = [{ heading: null, blocks: [] }];
  for (const block of blocks) {
    if (block.kind === 'heading') sections.push({ heading: block.inline, blocks: [] });
    else sections.at(-1)!.blocks.push(block);
  }
  return sections.filter((section) => section.heading !== null || section.blocks.length > 0);
}

/** The text without the bold marks. */
export function plainText(inline: readonly Inline[]): string {
  return inline.map((part) => part.text).join('');
}
