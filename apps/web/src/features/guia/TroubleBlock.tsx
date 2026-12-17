import {
  SUPPORT_FALLBACK,
  TROUBLE_STEPS,
  callLink,
  hasSupport,
  whatsappLink,
  type SupportContact,
} from '@charity-bazaar-pos/domain/support';

const LINK_BUTTON =
  'inline-flex min-h-12 items-center justify-center gap-2 rounded-lg border px-4 font-semibold';

/**
 * "Algo deu errado?": the plan B in the order to try it, then who to call. The same
 * block is on the "?" screen and on the printed guide; the contact comes from the panel.
 */
export function TroubleBlock({
  contact,
  terminalName,
  headingLevel = 3,
  compact = false,
}: {
  contact: SupportContact;
  /** Written at the start of the WhatsApp message, so the support knows which register. */
  terminalName: string;
  headingLevel?: 2 | 3;
  /** The printed guide: smaller, inside a column. */
  compact?: boolean;
}) {
  const Heading = headingLevel === 2 ? 'h2' : 'h3';
  const whatsapp = whatsappLink(contact, terminalName);
  const call = callLink(contact);
  const known = hasSupport(contact);
  return (
    <section aria-labelledby="algo-deu-errado" data-testid="trouble-block">
      <Heading
        id="algo-deu-errado"
        className={
          compact
            ? 'mb-1 break-after-avoid border-b-2 border-slate-400 text-xl font-bold print:text-[12.5pt]'
            : 'mb-2 text-lg font-bold'
        }
      >
        Algo deu errado?
      </Heading>
      <ol className={`list-decimal pl-6 ${compact ? 'space-y-0.5' : 'space-y-1'}`}>
        {TROUBLE_STEPS.map((step) => (
          <li key={step.problem} className="break-inside-avoid">
            <strong>{step.problem}</strong> {step.action}
          </li>
        ))}
        <li className="break-inside-avoid" data-testid="support-contact">
          <strong>Não resolveu?</strong>{' '}
          {known ? (
            <>
              Chame {contact.name.trim() || 'o suporte'}
              {contact.whatsapp.trim() && (
                <>
                  {' '}
                  no WhatsApp <span className="whitespace-nowrap">{contact.whatsapp.trim()}</span>
                </>
              )}
              .{contact.hours.trim() && <> Horário: {contact.hours.trim()}.</>}
            </>
          ) : (
            SUPPORT_FALLBACK
          )}
        </li>
      </ol>
      {(whatsapp || call) && (
        <div className="no-print mt-3 flex flex-wrap items-center gap-3">
          {whatsapp && (
            <a
              href={whatsapp}
              target="_blank"
              rel="noopener noreferrer"
              className={`${LINK_BUTTON} border-success bg-success text-lg text-white hover:bg-success-strong`}
            >
              Chamar no WhatsApp
            </a>
          )}
          {call && (
            <a
              href={call}
              className={`${LINK_BUTTON} border-slate-400 bg-white text-ink hover:bg-slate-100`}
            >
              Ligar
            </a>
          )}
        </div>
      )}
    </section>
  );
}
