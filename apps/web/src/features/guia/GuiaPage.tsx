import { Fragment } from 'react';
import { Link } from 'react-router';
import guideSource from '../../../../../docs/pt-BR/guia-do-operador.md?raw';
import { Button } from '../../components/Button';
import { useRegister } from '../../hooks/useRegister';
import { useSupport } from '../../hooks/useTagSettings';
import { parseMiniMarkdown, plainText, toSections, type Block, type Inline } from './miniMarkdown';
import { TroubleBlock } from './TroubleBlock';

const SECTIONS = toSections(parseMiniMarkdown(guideSource));
/** This section of the .md is drawn by TroubleBlock, with the contact chosen in the panel. */
export const TROUBLE_HEADING = 'Algo deu errado?';

function Text({ inline }: { inline: Inline[] }) {
  return (
    <>
      {inline.map((part, index) =>
        part.bold ? (
          <strong key={index}>{part.text}</strong>
        ) : (
          <Fragment key={index}>{part.text}</Fragment>
        ),
      )}
    </>
  );
}

function BlockView({ block }: { block: Block }) {
  switch (block.kind) {
    case 'title':
      return (
        <h1 className="text-3xl font-bold print:text-[18pt]">
          <Text inline={block.inline} />
        </h1>
      );
    case 'heading':
      return null; // rendered by the section
    case 'paragraph':
      return (
        <p className="text-muted print:text-black">
          <Text inline={block.inline} />
        </p>
      );
    case 'ordered':
      return (
        <ol className="list-decimal space-y-0.5 pl-6">
          {block.items.map((item, index) => (
            <li key={index} className="break-inside-avoid">
              <Text inline={item} />
            </li>
          ))}
        </ol>
      );
    case 'bullets':
      return (
        <ul className="mt-1 list-disc space-y-0.5 pl-6">
          {block.items.map((item, index) => (
            <li key={index} className="break-inside-avoid">
              <Text inline={item} />
            </li>
          ))}
        </ul>
      );
  }
}

/** The operator guide (docs/pt-BR/guia-do-operador.md), readable on screen and printable on one A4 page. */
export default function GuiaPage() {
  const [intro, ...sections] = SECTIONS;
  const support = useSupport();
  const terminalName = useRegister()?.identity?.terminal.name ?? 'caixa';
  return (
    <article className="guide mx-auto w-full max-w-5xl p-4 print:max-w-none print:p-0">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          {intro?.blocks.map((block, index) => (
            <BlockView key={index} block={block} />
          ))}
        </div>
        <div className="no-print flex flex-wrap items-center gap-3">
          <Link to="/" className="text-link">
            Voltar para o caixa
          </Link>
          <Button variant="primary" size="lg" onClick={() => window.print()}>
            Imprimir o guia
          </Button>
        </div>
      </div>
      <div className="mt-3 columns-2 gap-8 text-lg print:gap-[8mm] print:text-[10pt] print:leading-snug">
        {sections.map((section, index) =>
          section.heading && plainText(section.heading) === TROUBLE_HEADING ? (
            <div key={index} className="mb-4 break-inside-avoid print:mb-[3mm]">
              <TroubleBlock
                contact={support}
                terminalName={terminalName}
                headingLevel={2}
                compact
              />
            </div>
          ) : (
            <section key={index} className="mb-4 break-inside-avoid print:mb-[3mm]">
              <h2 className="mb-1 break-after-avoid border-b-2 border-slate-400 text-xl font-bold print:text-[12.5pt]">
                {section.heading && <Text inline={section.heading} />}
              </h2>
              {section.blocks.map((block, blockIndex) => (
                <BlockView key={blockIndex} block={block} />
              ))}
            </section>
          ),
        )}
      </div>
    </article>
  );
}
