import type { SaleStatus } from '@caixa/domain/v1/types';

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
