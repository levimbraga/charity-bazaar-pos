import { differenceLevel, type DifferenceLevel, type SessionSummary } from '@caixa/domain/v1/closing';
import { PAYMENT_METHODS } from '@caixa/domain/v1/types';
import { PAYMENT_LABEL, formatBRL } from '../../lib/format';

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <tr className={`border-b border-line ${strong ? 'text-xl font-bold' : ''}`}>
      <th scope="row" className="py-1.5 pr-4 text-left font-semibold">
        {label}
      </th>
      <td className="money py-1.5 text-right">{value}</td>
    </tr>
  );
}

/** The numbers of a cash session, used on "Fechar caixa" and on the printed summary. */
export function SessionSummaryTable({ summary }: { summary: SessionSummary }) {
  return (
    <table className="w-full border-collapse text-lg">
      <tbody>
        <Row label="Vendas concluídas" value={String(summary.salesCount)} />
        <Row label="Peças vendidas" value={String(summary.itemsCount)} />
        <Row label="Total vendido" value={formatBRL(summary.grossCents)} strong />
        {PAYMENT_METHODS.map((method) => (
          <Row
            key={method}
            label={`Em ${method === 'pix' ? 'Pix' : PAYMENT_LABEL[method].toLowerCase()}`}
            value={formatBRL(summary.byMethod[method])}
          />
        ))}
        <Row
          label="Vendas canceladas"
          value={
            summary.cancelledCount === 0
              ? 'Nenhuma'
              : `${summary.cancelledCount} (${formatBRL(summary.cancelledCents)})`
          }
        />
        <Row label="Fundo de troco (abertura)" value={formatBRL(summary.openingFloatCents)} />
        <Row
          label="Dinheiro esperado na gaveta"
          value={formatBRL(summary.expectedCashCents)}
          strong
        />
      </tbody>
    </table>
  );
}

const DIFFERENCE_STYLE: Record<DifferenceLevel, string> = {
  ok: 'border-success bg-green-50 text-success-strong',
  small: 'border-amber-600 bg-amber-50 text-amber-900',
  large: 'border-danger bg-red-50 text-danger',
};

/** "Confere!" / "Sobrou R$ X" / "Faltou R$ X" (spec 11.5). Colour is never the only signal. */
export function DifferenceMessage({ differenceCents }: { differenceCents: number }) {
  const level = differenceLevel(differenceCents);
  return (
    <div
      role="status"
      className={`rounded-lg border-2 px-4 py-3 ${DIFFERENCE_STYLE[level]}`}
      data-testid="cash-difference"
    >
      <p className="text-3xl font-bold">
        {differenceCents === 0 ? (
          <>
            <span aria-hidden="true">✓ </span>Confere!
          </>
        ) : differenceCents > 0 ? (
          <>
            Sobrou <span className="money">{formatBRL(differenceCents)}</span>
          </>
        ) : (
          <>
            Faltou <span className="money">{formatBRL(-differenceCents)}</span>
          </>
        )}
      </p>
      {level === 'large' && (
        <p className="mt-1 text-lg font-semibold">Confira a contagem e as vendas em dinheiro.</p>
      )}
    </div>
  );
}
