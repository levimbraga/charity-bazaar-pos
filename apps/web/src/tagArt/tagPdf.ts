// The files for the print shop. Loaded only when someone asks for them (the
// PDF library is big). Everything is vector: the bars are rectangles, the
// letters come from the embedded font, nothing is a picture.
import fontkit from '@pdf-lib/fontkit';
import { formatDateTime } from '@charity-bazaar-pos/domain/dates';
import { DEFAULT_STORE_NAME, DEFAULT_TAG_SIZE } from '@charity-bazaar-pos/domain/sync';
import { TAG_COLORS, type TagArt, type TagColor } from '@charity-bazaar-pos/domain/tagArt';
import { defaultTierLabel } from '@charity-bazaar-pos/domain/tiers';
import type { ISODateTime, PriceTier } from '@charity-bazaar-pos/domain/types';
import {
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFOperator,
  PDFOperatorNames,
  StandardFonts,
  cmyk,
  rgb,
  type Color,
  type PDFFont,
  type PDFPage,
  type PDFRef,
} from 'pdf-lib';
import { roundedRectPath } from './buildTag';
import { ICON_BOX, ICON_PATHS } from './icons';

const PT_PER_MM = 72 / 25.4;
const pt = (mm: number) => mm * PT_PER_MM;

/** Black ink alone: a black made of four inks blurs the edges of the bars. */
const BLACK = cmyk(0, 0, 0, 1);
const hex = (value: string): Color =>
  rgb(
    parseInt(value.slice(1, 3), 16) / 255,
    parseInt(value.slice(3, 5), 16) / 255,
    parseInt(value.slice(5, 7), 16) / 255,
  );
const COLORS: Record<TagColor, Color> = {
  black: BLACK,
  navy: hex(TAG_COLORS.navy),
  sky: hex(TAG_COLORS.sky),
  guide: hex(TAG_COLORS.guide),
};

export interface TierArt {
  tier: Pick<PriceTier, 'code' | 'priceCents'>;
  art: TagArt;
}

interface FileOptions {
  /** The bytes of BebasNeue-Regular.ttf. */
  font: Uint8Array;
  generatedAt: ISODateTime;
  /** The bazaar's name, from the panel; the default name when left out. */
  storeName?: string;
}

/**
 * The last characters of the font are empty and point to the very end of the file, where
 * the PDF library still tries to read their size. A few zeros after the end are ignored
 * by everyone else.
 */
function withRoomAtTheEnd(font: Uint8Array): Uint8Array {
  const longer = new Uint8Array(font.length + 16);
  longer.set(font);
  return longer;
}

async function newDocument(title: string, options: FileOptions) {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  doc.setTitle(title, { showInWindowTitleBar: true });
  doc.setAuthor(options.storeName ?? DEFAULT_STORE_NAME);
  doc.setCreator('Caixa do Bazar');
  doc.setLanguage('pt-BR');
  doc.setCreationDate(new Date(options.generatedAt));
  doc.setModificationDate(new Date(options.generatedAt));
  // The whole font (57 kB): cutting it down saves nothing here and breaks some readers.
  const tagFont = await doc.embedFont(withRoomAtTheEnd(options.font), { subset: false });
  return { doc, tagFont };
}

/** Draws the tag with its top left corner at (`left`, `top`) mm of the page. */
function drawTag(page: PDFPage, art: TagArt, tagFont: PDFFont, left = 0, top = 0): void {
  const pageHeight = page.getHeight();
  const x = (mm: number) => pt(left + mm);
  const y = (mm: number) => pageHeight - pt(top + mm);
  for (const shape of art.shapes) {
    if (shape.kind === 'bar') {
      page.drawRectangle({
        x: x(shape.x),
        y: y(shape.y + shape.height),
        width: pt(shape.width),
        height: pt(shape.height),
        color: BLACK,
      });
    } else if (shape.kind === 'text') {
      page.drawText(shape.text, {
        x: x(shape.x),
        y: y(shape.y),
        size: pt(shape.size),
        font: tagFont,
        color: COLORS[shape.color],
      });
    } else if (shape.kind === 'frame') {
      page.drawSvgPath(roundedRectPath(shape.x, shape.y, shape.width, shape.height, shape.radius), {
        x: x(0),
        y: y(0),
        scale: PT_PER_MM,
        borderColor: COLORS[shape.color],
        borderWidth: shape.line,
      });
    } else {
      page.drawSvgPath(ICON_PATHS[shape.icon], {
        x: x(shape.x),
        y: y(shape.y),
        scale: pt(shape.size) / ICON_BOX,
        color: COLORS[shape.color],
      });
    }
  }
}

/** The hole and the dotted line of the current art. */
function drawGuides(page: PDFPage, art: TagArt, left = 0, top = 0): void {
  const pageHeight = page.getHeight();
  const { hole, safe } = art.guides;
  page.drawCircle({
    x: pt(left + hole.x),
    y: pageHeight - pt(top + hole.y),
    size: pt(hole.radius),
    borderColor: COLORS.guide,
    borderWidth: 0.8,
  });
  page.drawRectangle({
    x: pt(left + safe.x),
    y: pageHeight - pt(top + safe.y + safe.height),
    width: pt(safe.width),
    height: pt(safe.height),
    borderColor: COLORS.guide,
    borderWidth: 0.5,
    borderDashArray: [1, 1.5],
  });
}

const LAYER_NAME = 'Guias (não imprimir)';
const LAYER_KEY = 'Guias';

/** A layer people can switch on and off, shown on the screen and left out of the printing. */
function addGuideLayer(doc: PDFDocument): PDFRef {
  const { context } = doc;
  const layer = context.register(
    context.obj({
      Type: 'OCG',
      Name: PDFHexString.fromText(LAYER_NAME),
      Usage: { Print: { PrintState: 'OFF' }, View: { ViewState: 'ON' } },
    }),
  );
  doc.catalog.set(
    PDFName.of('OCProperties'),
    context.obj({
      OCGs: [layer],
      D: {
        Name: PDFHexString.fromText('Tag'),
        Order: [layer],
        ON: [layer],
        AS: [
          { Event: 'Print', Category: ['Print'], OCGs: [layer] },
          { Event: 'View', Category: ['View'], OCGs: [layer] },
        ],
      },
    }),
  );
  return layer;
}

function inLayer(page: PDFPage, layer: PDFRef, draw: () => void): void {
  const { Resources } = page.node.normalizedEntries();
  Resources.set(PDFName.of('Properties'), page.doc.context.obj({ [LAYER_KEY]: layer }));
  page.pushOperators(
    PDFOperator.of(PDFOperatorNames.BeginMarkedContentSequence, [
      PDFName.of('OC'),
      PDFName.of(LAYER_KEY),
    ]),
  );
  draw();
  page.pushOperators(PDFOperator.of(PDFOperatorNames.EndMarkedContent));
}

/** One page per price, in the real size of the tag: the file the print shop prints. */
export async function buildArtPdf(
  arts: readonly TierArt[],
  options: FileOptions & { guides: boolean },
): Promise<Uint8Array> {
  const { doc, tagFont } = await newDocument(
    `${options.storeName ?? DEFAULT_STORE_NAME} — verso da tag, uma página por valor`,
    options,
  );
  const layer = options.guides ? addGuideLayer(doc) : null;
  for (const { art } of arts) {
    const width = pt(art.widthMm);
    const height = pt(art.heightMm);
    const page = doc.addPage([width, height]);
    page.setTrimBox(0, 0, width, height);
    drawTag(page, art, tagFont);
    if (layer) inLayer(page, layer, () => drawGuides(page, art));
  }
  return doc.save();
}

// ---- Proof and instructions (A4) ---------------------------------------------------

const A4 = { width: 210, height: 297 };
const MARGIN = 15;
const INK = rgb(0.1, 0.13, 0.2);
const GREY = rgb(0.35, 0.4, 0.47);
const mmText = (value: number) => String(Math.round(value * 100) / 100).replace('.', ',');
const isCurrentSize = (art: TagArt) =>
  art.widthMm === DEFAULT_TAG_SIZE.widthMm && art.heightMm === DEFAULT_TAG_SIZE.heightMm;
const priceText = (tier: TierArt['tier']) => defaultTierLabel(tier.priceCents);

interface Writer {
  page: PDFPage;
  regular: PDFFont;
  bold: PDFFont;
}

function write(
  { page, regular, bold }: Writer,
  text: string,
  at: { x: number; y: number; size: number; bold?: boolean; maxWidth?: number; grey?: boolean },
): number {
  const font = at.bold ? bold : regular;
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    const longer = line === '' ? word : `${line} ${word}`;
    if (line !== '' && font.widthOfTextAtSize(longer, at.size) > pt(at.maxWidth ?? 1000)) {
      lines.push(line);
      line = word;
    } else {
      line = longer;
    }
  }
  lines.push(line);
  const step = (at.size * 1.35) / PT_PER_MM;
  lines.forEach((content, index) =>
    page.drawText(content, {
      x: pt(at.x),
      y: page.getHeight() - pt(at.y + index * step),
      size: at.size,
      font,
      color: at.grey ? GREY : INK,
    }),
  );
  return at.y + lines.length * step;
}

const PROOF_TOP = 38;
const PROOF_BOTTOM = 34;
const CAPTION_MM = 7;

function drawProof(
  writer: Writer,
  arts: readonly TierArt[],
  tagFont: PDFFont,
  of: string,
  storeName: string,
): void {
  const { page } = writer;
  write(writer, `Prova das tags — ${storeName}${of}`, {
    x: MARGIN,
    y: 20,
    size: 17,
    bold: true,
  });
  write(
    writer,
    'Para a responsável aprovar antes de mandar fazer. Imprima em tamanho real (escala 100%) e leia cada código com o leitor do caixa.',
    { x: MARGIN, y: 27, size: 10.5, maxWidth: A4.width - 2 * MARGIN, grey: true },
  );
  const { widthMm, heightMm } = arts[0]!.art;
  arts.forEach(({ tier, art }, index) => {
    const { left, top } = proofSpot(index, art);
    page.drawRectangle({
      x: pt(left),
      y: page.getHeight() - pt(top + heightMm),
      width: pt(widthMm),
      height: pt(heightMm),
      borderColor: GREY,
      borderWidth: 0.4,
    });
    drawTag(page, art, tagFont, left, top);
    drawGuides(page, art, left, top);
    write(writer, `${priceText(tier)} · código ${tier.code}`, {
      x: left,
      y: top + heightMm + 4,
      size: 9.5,
      bold: true,
    });
  });
  const bottom = A4.height - PROOF_BOTTOM + 8;
  write(
    writer,
    '[   ] Valores certos      [   ] Contatos certos      [   ] O leitor leu todos os códigos',
    { x: MARGIN, y: bottom, size: 11 },
  );
  write(
    writer,
    'Aprovado por: ______________________________________      Data: ____ / ____ / ________',
    { x: MARGIN, y: bottom + 11, size: 11 },
  );
}

/** How many tags in real size fit on one A4 proof. */
export function proofGrid(widthMm: number, heightMm: number): { columns: number; rows: number } {
  return {
    columns: Math.max(1, Math.floor((A4.width - 2 * MARGIN + 2) / (widthMm + 2))),
    rows: Math.max(1, Math.floor((A4.height - PROOF_TOP - PROOF_BOTTOM) / (heightMm + CAPTION_MM))),
  };
}

/** Where the tag number `index` of a proof page starts, in mm from the top left corner. */
export function proofSpot(
  index: number,
  { widthMm, heightMm }: Pick<TagArt, 'widthMm' | 'heightMm'>,
): { left: number; top: number } {
  const { columns } = proofGrid(widthMm, heightMm);
  const gap = columns > 1 ? (A4.width - 2 * MARGIN - columns * widthMm) / (columns - 1) : 0;
  return {
    left: MARGIN + (index % columns) * (widthMm + Math.min(gap, 12)),
    top: PROOF_TOP + Math.floor(index / columns) * (heightMm + CAPTION_MM),
  };
}

function drawInstructions(
  writer: Writer,
  arts: readonly TierArt[],
  generatedAt: ISODateTime,
  storeName: string,
): void {
  const { page } = writer;
  const { art } = arts[0]!;
  const width = A4.width - 2 * MARGIN;
  let y = write(writer, 'Instruções para a gráfica', { x: MARGIN, y: 20, size: 17, bold: true });
  y = write(
    writer,
    `Tag do ${storeName}: muda só o VERSO, que agora tem o valor e o código de barras. A frente continua a mesma arte que a gráfica já tem.`,
    { x: MARGIN, y: y + 1, size: 11, maxWidth: width },
  );
  const rules: [string, string][] = [
    [
      'Medida da página',
      `${mmText(art.widthMm)} × ${mmText(art.heightMm)} mm${isCurrentSize(art) ? ', igual à da arte atual' : ''}. Cada página do arquivo é um valor diferente.`,
    ],
    [
      'Não redimensionar',
      'Imprimir em 100%. Se precisar mudar o tamanho, peça outro arquivo: esticar ou encolher estraga o código de barras.',
    ],
    [
      'Código de barras',
      `Code 128, preto 100% (só tinta preta, K) sobre fundo branco. Barra mais fina: ${mmText(art.barcode.moduleMm)} mm. Altura das barras: ${mmText(art.barcode.height)} mm.`,
    ],
    [
      'Branco em volta',
      `Deixar livres os ${mmText(art.barcode.quietMm)} mm brancos de cada lado das barras. Não pôr fundo colorido, textura ou verniz brilhante em cima.`,
    ],
    [
      'Não converter em imagem',
      'O arquivo é vetorial. Não transformar em foto (JPG ou PNG) nem redesenhar o código.',
    ],
    [
      'Guias em vermelho',
      'Se o arquivo tiver o círculo (furo) e a linha pontilhada em vermelho, eles estão em uma camada separada, “Guias (não imprimir)”. Desligar a camada antes de imprimir.',
    ],
    [
      'Testar antes do lote',
      'Imprimir UMA tag de cada valor e ler o código com um leitor antes de rodar a quantidade toda. O leitor tem de mostrar o mesmo código escrito embaixo das barras.',
    ],
    ['Separar por valor', 'Entregar cada valor em um pacote, com o valor escrito por fora.'],
  ];
  y += 3;
  rules.forEach(([name, text], index) => {
    write(writer, `${index + 1}.`, { x: MARGIN, y: y + 3, size: 11, bold: true });
    write(writer, name, { x: MARGIN + 7, y: y + 3, size: 11, bold: true });
    y = write(writer, text, { x: MARGIN + 7, y: y + 8, size: 10.5, maxWidth: width - 7 }) + 0.5;
  });

  y = write(writer, 'Pedido', { x: MARGIN, y: y + 7, size: 13, bold: true }) + 1;
  // Two columns when there are many prices, so that the order stays on this page.
  const perColumn = Math.ceil(arts.length / (arts.length > 8 ? 2 : 1));
  arts.forEach(({ tier }, index) => {
    const column = Math.floor(index / perColumn);
    const top = y + (index % perColumn) * 6.5;
    write(writer, `Página ${index + 1}:  ${priceText(tier)}  (${tier.code})  —  ________ tags`, {
      x: MARGIN + column * (width / 2),
      y: top + 2,
      size: 11,
    });
  });
  write(writer, `Arquivo gerado em ${formatDateTime(generatedAt)}.`, {
    x: MARGIN,
    y: page.getHeight() / PT_PER_MM - 10,
    size: 9,
    grey: true,
  });
}

/** A4 pages for people: the proof to approve and what the print shop must know. */
export async function buildProofPdf(
  arts: readonly TierArt[],
  options: FileOptions,
): Promise<Uint8Array> {
  const storeName = options.storeName ?? DEFAULT_STORE_NAME;
  const { doc, tagFont } = await newDocument(
    `${storeName} — prova das tags e instruções para a gráfica`,
    options,
  );
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const newPage = (): Writer => ({
    page: doc.addPage([pt(A4.width), pt(A4.height)]),
    regular,
    bold,
  });
  const first = arts[0];
  if (!first) throw new RangeError('No price chosen');
  const { columns, rows } = proofGrid(first.art.widthMm, first.art.heightMm);
  const perPage = columns * rows;
  const pages = Math.ceil(arts.length / perPage);
  for (let index = 0; index < pages; index += 1) {
    drawProof(
      newPage(),
      arts.slice(index * perPage, (index + 1) * perPage),
      tagFont,
      pages > 1 ? ` (${index + 1} de ${pages})` : '',
      storeName,
    );
  }
  drawInstructions(newPage(), arts, options.generatedAt, storeName);
  return doc.save();
}

// ---- Sheet to cut (A4) ---------------------------------------------------------------

/** Where the tag number `index` of the sheet to cut starts, in mm from the top left corner. */
export function cutSpot(
  index: number,
  { widthMm, heightMm }: Pick<TagArt, 'widthMm' | 'heightMm'>,
  columns: number,
): { left: number; top: number } {
  return {
    left: (A4.height - columns * widthMm) / 2 + (index % columns) * widthMm,
    top: CUT_TOP + Math.floor(index / columns) * heightMm,
  };
}
const CUT_TOP = 22;
/** Below the tags: the ruler. */
const CUT_BOTTOM = 14;

/**
 * Every price side by side, repeated in rows on one A4 lying down, in real size: to print
 * on paper, cut and try with the scanner before the print shop delivers. One cut serves
 * two tags. The ruler tells whether the printer kept the size.
 */
export async function buildCutSheetPdf(
  arts: readonly TierArt[],
  options: FileOptions,
): Promise<Uint8Array> {
  const first = arts[0];
  if (!first) throw new RangeError('No price chosen');
  const { widthMm, heightMm } = first.art;
  const rows = Math.floor((A4.width - CUT_TOP - CUT_BOTTOM) / heightMm);
  if (rows < 1 || arts.length * widthMm > A4.height - 2 * 8) {
    throw new RangeError('The tags do not fit on one sheet');
  }
  const { doc, tagFont } = await newDocument(
    `${options.storeName ?? DEFAULT_STORE_NAME} — tags para recortar e testar`,
    options,
  );
  const page = doc.addPage([pt(A4.height), pt(A4.width)]);
  const writer: Writer = {
    page,
    regular: await doc.embedFont(StandardFonts.Helvetica),
    bold: await doc.embedFont(StandardFonts.HelveticaBold),
  };
  const { left } = cutSpot(0, first.art, arts.length);
  write(writer, 'Tags para recortar e testar a leitura', { x: left, y: 11, size: 15, bold: true });
  write(
    writer,
    'Imprima em escala 100% (sem “ajustar à página”). Recorte nas linhas e leia cada tag com o leitor, na tela Vender.',
    { x: left, y: 17, size: 10, grey: true },
  );
  const y = (mm: number) => page.getHeight() - pt(mm);
  const line = (x1: number, y1: number, x2: number, y2: number, dash?: number[]) =>
    page.drawLine({
      start: { x: pt(x1), y: y(y1) },
      end: { x: pt(x2), y: y(y2) },
      thickness: 0.4,
      color: GREY,
      ...(dash ? { dashArray: dash } : {}),
    });
  for (let index = 0; index < rows * arts.length; index += 1) {
    const spot = cutSpot(index, first.art, arts.length);
    drawTag(page, arts[index % arts.length]!.art, tagFont, spot.left, spot.top);
  }
  const right = left + arts.length * widthMm;
  const bottom = CUT_TOP + rows * heightMm;
  for (let column = 0; column <= arts.length; column += 1) {
    const x = left + column * widthMm;
    line(x, CUT_TOP, x, bottom, [3, 2]);
  }
  for (let row = 0; row <= rows; row += 1) {
    line(left, CUT_TOP + row * heightMm, right, CUT_TOP + row * heightMm, [3, 2]);
  }
  const ruler = bottom + 8;
  line(left, ruler, left + 100, ruler);
  for (let mm = 0; mm <= 100; mm += 10) line(left + mm, ruler - 2, left + mm, ruler);
  write(writer, 'Esta linha tem que medir 10 cm na régua. Se medir menos, a impressão encolheu.', {
    x: left + 104,
    y: ruler,
    size: 10,
  });
  return doc.save();
}
