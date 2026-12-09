import type { SaleStatus } from '@charity-bazaar-pos/domain/types';

export function StatusBadge({ status }: { status: SaleStatus }) {
  return status === 'cancelled' ? (
    <span className="rounded border border-danger bg-red-50 px-2 py-0.5 text-sm font-bold text-danger">
      Cancelada
    </span>
  ) : (
    <span className="rounded border border-success bg-green-50 px-2 py-0.5 text-sm font-bold text-success-strong">
      Concluída
    </span>
  );
}

/** The record reached the server after its day had been closed. It counts, and it is highlighted. */
export function LateBadge() {
  return (
    <span className="rounded border border-amber-700 bg-amber-100 px-2 py-0.5 text-sm font-bold whitespace-nowrap text-amber-950">
      Após o fechamento
    </span>
  );
}
