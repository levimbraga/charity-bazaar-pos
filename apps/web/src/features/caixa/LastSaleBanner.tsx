import { Button } from '../../components/Button';
import type { Cents } from '@charity-bazaar-pos/domain/types';
import { formatBRL } from '../../lib/format';

export interface LastSale {
  saleId: string;
  /** As the operator sees it: "B-17". */
  label: string;
  changeCents: Cents;
  /** Whether cash was part of the payment (then "sem troco" is worth saying). */
  paidWithCash: boolean;
}

/**
 * Green confirmation after a sale. The change stays big on screen because the
 * operator still has to hand it over after pressing Enter.
 */
export function LastSaleBanner({
  sale,
  canUndo,
  busy,
  onUndo,
}: {
  sale: LastSale;
  canUndo: boolean;
  busy: boolean;
  onUndo: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-4 rounded-lg border-2 border-success bg-green-50 px-4 py-2 text-success-strong">
      <p role="status" className="flex flex-wrap items-baseline gap-x-4 text-xl font-semibold">
        <span>
          <span aria-hidden="true">✓ </span>Venda {sale.label} registrada
        </span>
        {sale.changeCents > 0 ? (
          <span>
            · Troco{' '}
            <strong className="money text-4xl font-bold">{formatBRL(sale.changeCents)}</strong>
          </span>
        ) : (
          sale.paidWithCash && <span>· Sem troco</span>
        )}
      </p>
      {canUndo && (
        <Button onClick={onUndo} disabled={busy}>
          Desfazer
        </Button>
      )}
    </div>
  );
}
