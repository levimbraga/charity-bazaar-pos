import type { ClosingCheck, DaySummary, DayTotals } from '@charity-bazaar-pos/domain/closing';
import type { ReactNode } from 'react';
import { formatBRL } from '../../lib/format';
import { DifferenceMessage } from './DaySummaryTable';

function CheckBlock({
  title,
  expectedLabel,
  informedLabel,
  check,
  what,
  testId,
  hint,
  notInformed,
  children,
}: {
  title: string;
  expectedLabel: string;
  informedLabel: string;
  check: ClosingCheck;
  what: string;
  testId: string;
  hint: string;
  notInformed: string;
  children?: ReactNode;
}) {
  return (
    <section aria-label={title} className="break-inside-avoid">
      <h3 className="text-lg font-bold print:text-base">{title}</h3>
      <dl className="mb-1 flex flex-wrap gap-x-6 text-lg print:block print:text-sm">
        <div>
          <dt className="inline text-muted">{expectedLabel}: </dt>
          <dd className="money inline font-semibold">{formatBRL(check.expectedCents)}</dd>
        </div>
        <div>
          <dt className="inline text-muted">{informedLabel}: </dt>
          <dd className="money inline font-semibold">
            {check.informedCents === null ? '—' : formatBRL(check.informedCents)}
          </dd>
        </div>
      </dl>
      {children}
      {check.differenceCents === null ? (
        <p
          data-testid={testId}
          className="rounded-lg border-2 border-slate-400 bg-slate-50 px-4 py-2 text-xl font-semibold text-slate-700 print:px-3 print:py-1 print:text-base"
        >
          {notInformed}
        </p>
      ) : (
        <DifferenceMessage
          differenceCents={check.differenceCents}
          what={what}
          testId={testId}
          hint={hint}
        />
      )}
    </section>
  );
}

/** How "Esperado" is made up, so a difference can be traced: "Fundo R$ 100,00 + vendas R$ 15,00 − ...". */
function expectedCashText(summary: DaySummary): string {
  const parts = [
    `Fundo de troco ${formatBRL(summary.openingFloatCents)}`,
    `+ vendas em dinheiro ${formatBRL(summary.byMethod.cash)}`,
  ];
  if (summary.depositsCents > 0) parts.push(`+ reforços ${formatBRL(summary.depositsCents)}`);
  if (summary.withdrawalsCents > 0) parts.push(`− sangrias ${formatBRL(summary.withdrawalsCents)}`);
  return parts.join(' ');
}

/**
 * Expected against informed, for the drawer, the card machine(s) and Pix.
 * Shown only after everything was typed (the count is blind) and on the summary.
 */
export function ChecksPanel({ summary }: { summary: DaySummary }) {
  const machines = summary.cardMachineTotals;
  return (
    <div className="space-y-4 print:grid print:grid-cols-3 print:items-start print:gap-3 print:space-y-0">
      <CheckBlock
        title="Dinheiro na gaveta"
        expectedLabel="Esperado"
        informedLabel="Contado"
        check={summary.cash}
        what="Dinheiro"
        testId="cash-difference"
        hint="Confira a contagem e as vendas em dinheiro."
        notInformed="Dinheiro: não foi contado"
      >
        <p className="mb-1 text-muted print:text-sm">{expectedCashText(summary)}</p>
      </CheckBlock>
      <CheckBlock
        title="Cartão (débito + crédito)"
        expectedLabel="Registrado no sistema"
        informedLabel={machines.length > 1 ? 'Nas maquininhas' : 'Na maquininha'}
        check={summary.card}
        what="Cartão"
        testId="card-difference"
        hint="Confira o relatório da maquininha e se alguma venda foi marcada com a forma errada."
        notInformed="Cartão: não foi conferido"
      >
        {machines.length > 1 && (
          <p className="mb-1 text-muted print:text-sm">
            {machines
              .map((machine) => `${machine.label}: ${formatBRL(machine.totalCents)}`)
              .join(' · ')}
          </p>
        )}
      </CheckBlock>
      <CheckBlock
        title="Pix"
        expectedLabel="Registrado no sistema"
        informedLabel="Conferido no celular ou extrato"
        check={summary.pix}
        what="Pix"
        testId="pix-difference"
        hint="Confira no celular se todos os Pix do dia entraram."
        notInformed="Pix: não foi conferido"
      />
    </div>
  );
}

const count = (value: number) => (value === 0 ? '—' : String(value));
const money = (cents: number) => (cents === 0 ? '—' : formatBRL(cents));

function TotalsCells({ totals }: { totals: DayTotals }) {
  return (
    <>
      <td className="py-1.5 pl-2 text-right whitespace-nowrap print:pl-1.5">{totals.salesCount}</td>
      <td className="py-1.5 pl-2 text-right whitespace-nowrap print:pl-1.5">{totals.itemsCount}</td>
      <td className="money py-1.5 pl-2 text-right whitespace-nowrap print:pl-1.5">
        {money(totals.byMethod.cash)}
      </td>
      <td className="money py-1.5 pl-2 text-right whitespace-nowrap print:pl-1.5">
        {money(totals.byMethod.debit)}
      </td>
      <td className="money py-1.5 pl-2 text-right whitespace-nowrap print:pl-1.5">
        {money(totals.byMethod.credit)}
      </td>
      <td className="money py-1.5 pl-2 text-right whitespace-nowrap print:pl-1.5">
        {money(totals.byMethod.pix)}
      </td>
      <td className="money py-1.5 pl-2 text-right whitespace-nowrap print:pl-1.5 font-semibold">
        {formatBRL(totals.grossCents)}
      </td>
      <td className="py-1.5 pl-2 text-right whitespace-nowrap print:pl-1.5">
        {count(totals.cancelledCount)}
      </td>
      <td className="money py-1.5 pl-2 text-right whitespace-nowrap print:pl-1.5">
        {money(totals.withdrawalsCents)}
      </td>
      <td className="money py-1.5 pl-2 text-right whitespace-nowrap print:pl-1.5">
        {money(totals.depositsCents)}
      </td>
    </>
  );
}

const COLUMNS = [
  'Vendas',
  'Peças',
  'Dinheiro',
  'Débito',
  'Crédito',
  'Pix',
  'Total',
  'Canceladas',
  'Sangrias',
  'Reforços',
];

/** What each computer sold, and everything together in the last line. */
export function TerminalsTable({
  summary,
  nameOf,
}: {
  summary: DaySummary;
  nameOf: (terminalId: string, code: string) => string;
}) {
  return (
    <div className="overflow-x-auto print:overflow-visible">
      <table
        className="w-full border-collapse text-base print:text-[11px]"
        data-testid="by-terminal"
      >
        <caption className="sr-only">Totais por computador</caption>
        <thead className="text-left text-sm text-muted print:text-[10px]">
          <tr className="border-b border-line">
            <th scope="col" className="py-1 font-semibold">
              Computador
            </th>
            {COLUMNS.map((column) => (
              <th
                key={column}
                scope="col"
                className="py-1 pl-2 text-right font-semibold print:pl-1.5"
              >
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {summary.byTerminal.map((terminal) => (
            <tr key={terminal.terminalId} className="border-b border-line">
              <th scope="row" className="py-1.5 text-left font-semibold whitespace-nowrap">
                {nameOf(terminal.terminalId, terminal.terminalCode)} ({terminal.terminalCode})
              </th>
              <TotalsCells totals={terminal} />
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="border-t-2 border-slate-400 font-bold">
            <th scope="row" className="py-1.5 text-left">
              Todos
            </th>
            <TotalsCells totals={summary} />
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
