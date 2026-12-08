import { Button } from '../../components/Button';
import { Modal } from '../../components/Modal';
import type { Payment, Sale, SaleItem } from '@caixa/domain/v1/types';
import { PAYMENT_LABEL, formatBRL, formatTime, pieces } from '../../lib/format';
import { StatusBadge } from './StatusBadge';

export function SaleDetailModal({
  sale,
  items,
  payments,
  canCancel,
  sessionClosed,
  onCancelSale,
  onClose,
}: {
  sale: Sale;
  items: SaleItem[];
  payments: Payment[];
  canCancel: boolean;
  sessionClosed: boolean;
  onCancelSale: () => void;
  onClose: () => void;
}) {
  const change = payments.reduce((sum, payment) => sum + (payment.changeCents ?? 0), 0);
  return (
    <Modal
      title={`Venda ${sale.number} · ${formatTime(sale.createdAt)}`}
      titleExtra={<StatusBadge status={sale.status} />}
      onClose={onClose}
      size="md"
      footer={
        <>
          <Button onClick={onClose} size="lg" data-autofocus>
            Fechar
          </Button>
          {canCancel && (
            <Button variant="danger" size="lg" onClick={onCancelSale}>
              Cancelar venda
            </Button>
          )}
        </>
      }
    >
      <table className="w-full border-collapse text-lg">
        <caption className="sr-only">Peças da venda</caption>
        <thead className="text-left text-base text-muted">
          <tr className="border-b border-line">
            <th scope="col" className="py-1 font-semibold">
              Peça
            </th>
            <th scope="col" className="py-1 text-right font-semibold">
              Qtd
            </th>
            <th scope="col" className="py-1 text-right font-semibold">
              Valor
            </th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => (
            <tr key={item.id} className="border-b border-line">
              <td className="py-1.5">
                {item.label}
                {item.qty > 1 && (
                  <span className="money ml-2 text-base text-muted">
                    {item.qty} × {formatBRL(item.priceCents)}
                  </span>
                )}
              </td>
              <td className="py-1.5 text-right">{item.qty}</td>
              <td className="money py-1.5 text-right font-semibold">
                {formatBRL(item.priceCents * item.qty)}
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="text-xl font-bold">
            <th scope="row" className="py-2 text-left">
              Total
            </th>
            <td className="py-2 text-right font-normal text-muted">{pieces(sale.itemCount)}</td>
            <td className="money py-2 text-right">{formatBRL(sale.totalCents)}</td>
          </tr>
        </tfoot>
      </table>

      <h3 className="mt-3 mb-1 font-semibold">Pagamento</h3>
      <ul className="space-y-1 text-lg">
        {payments.map((payment) => (
          <li key={payment.id} className="flex justify-between gap-4">
            <span>
              {PAYMENT_LABEL[payment.method]}
              {payment.method === 'cash' &&
                payment.receivedCents !== null &&
                payment.receivedCents !== payment.amountCents && (
                  <span className="money text-base text-muted">
                    {' '}
                    (recebido {formatBRL(payment.receivedCents)})
                  </span>
                )}
            </span>
            <span className="money font-semibold">{formatBRL(payment.amountCents)}</span>
          </li>
        ))}
        {change > 0 && (
          <li className="flex justify-between gap-4 border-t border-line pt-1">
            <span>Troco entregue</span>
            <span className="money font-semibold">{formatBRL(change)}</span>
          </li>
        )}
      </ul>

      {sale.status === 'cancelled' && (
        <p className="mt-3 rounded-lg border border-danger bg-red-50 px-3 py-2 text-lg">
          <strong>Cancelada{sale.cancelledAt ? ` às ${formatTime(sale.cancelledAt)}` : ''}.</strong>{' '}
          Motivo: {sale.cancelReason}
        </p>
      )}
      {sale.status === 'completed' && sessionClosed && (
        <p className="mt-3 text-muted">
          Este caixa já foi fechado: a venda não pode mais ser cancelada.
        </p>
      )}
    </Modal>
  );
}
