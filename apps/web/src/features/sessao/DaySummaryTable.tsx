import {
  differenceLevel,
  type DaySummary,
  type DifferenceLevel,
} from '@charity-bazaar-pos/domain/closing';
import { PAYMENT_METHODS } from '@charity-bazaar-pos/domain/types';
import { PAYMENT_LABEL, formatBRL } from '../../lib/format';

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <tr className={`border-b border-line ${strong ? 'text-xl font-bold print:text-lg' : ''}`}>
      <th scope="row" className="py-1.5 pr-4 text-left font-semibold print:py-0.5">
        {label}
      </th>
      <td className="money py-1.5 text-right print:py-0.5">{value}</td>
    </tr>
  );
}

const countAndValue = (count: number, cents: number, none = 'Nenhuma') =>
  count === 0 ? none : `${count} (${formatBRL(cents)})`;

/**
 * The numbers of a cash day, all computers together. `showExpected` is off
 * while the drawer is being counted: the count is blind.
 */
export function DaySummaryTable({
  summary,
  showExpected = true,
}: {
  summary: DaySummary;
  showExpected?: boolean;
}) {
  return (
    <table className="w-full border-collapse text-lg print:text-base">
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
          value={countAndValue(summary.cancelledCount, summary.cancelledCents)}
        />
        <Row label="Fundo de troco (abertura)" value={formatBRL(summary.openingFloatCents)} />
        <Row
          label="Reforços de troco"
          value={countAndValue(summary.depositsCount, summary.depositsCents, 'Nenhum')}
        />
        <Row
          label="Sangrias (retiradas)"
          value={countAndValue(summary.withdrawalsCount, summary.withdrawalsCents)}
        />
        {showExpected && (
          <Row
            label="Dinheiro esperado na gaveta"
            value={formatBRL(summary.cash.expectedCents)}
            strong
          />
        )}
      </tbody>
    </table>
  );
}

const DIFFERENCE_STYLE: Record<DifferenceLevel, string> = {
  ok: 'border-success bg-green-50 text-success-strong',
  small: 'border-amber-600 bg-amber-50 text-amber-900',
  large: 'border-danger bg-red-50 text-danger',
};

/** "Confere!" / "Sobrou R$ X" / "Faltou R$ X". Colour is never the only signal. */
export function DifferenceMessage({
  differenceCents,
  what = 'Dinheiro',
  testId = 'cash-difference',
  hint = 'Confira a contagem e as vendas em dinheiro.',
}: {
  differenceCents: number;
  what?: string;
  testId?: string;
  /** What to check when the difference is large. */
  hint?: string;
}) {
  const level = differenceLevel(differenceCents);
  return (
    <div
      role="status"
      className={`rounded-lg border-2 px-4 py-3 print:px-3 print:py-1 ${DIFFERENCE_STYLE[level]}`}
      data-testid={testId}
    >
      <p className="text-2xl font-bold print:text-lg">
        {differenceCents === 0 ? (
          <>
            <span aria-hidden="true">✓ </span>
            {what}: confere!
          </>
        ) : differenceCents > 0 ? (
          <>
            {what}: sobrou <span className="money">{formatBRL(differenceCents)}</span>
          </>
        ) : (
          <>
            {what}: faltou <span className="money">{formatBRL(-differenceCents)}</span>
          </>
        )}
      </p>
      {level === 'large' && <p className="mt-1 text-lg font-semibold print:text-base">{hint}</p>}
    </div>
  );
}
