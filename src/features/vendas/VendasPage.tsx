import { useId, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { Button } from '../../components/Button';
import { EmptyState } from '../../components/EmptyState';
import type { CashSession, Payment, Sale, SaleItem, UUID } from '../../domain/types';
import { useSessions, useSessionView } from '../../hooks/useSessions';
import { PAYMENT_LABEL, formatBRL, formatDate, formatTime } from '../../lib/format';
import { CancelSaleModal } from './CancelSaleModal';
import { SaleDetailModal } from './SaleDetailModal';
import { StatusBadge } from './StatusBadge';

/** Rows drawn at once; more are added on demand (spec 11.4: only matters above 500 sales). */
const BATCH_SIZE = 500;

function sessionLabel(session: CashSession): string {
  const who = `${session.registerName} · ${session.operatorName}`;
  return session.closedAt === null
    ? `Caixa aberto agora — ${who} (desde ${formatTime(session.openedAt)})`
    : `${formatDate(session.openedAt)} às ${formatTime(session.openedAt)} — ${who} (fechado)`;
}

function Card({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-line bg-white px-3 py-2">
      <dt className="text-sm font-semibold text-muted">{label}</dt>
      <dd className="money text-xl font-bold xl:text-2xl">{value}</dd>
    </div>
  );
}

function groupBySale<T extends { saleId: UUID }>(rows: readonly T[]): Map<UUID, T[]> {
  const map = new Map<UUID, T[]>();
  for (const row of rows) {
    const list = map.get(row.saleId);
    if (list) list.push(row);
    else map.set(row.saleId, [row]);
  }
  return map;
}

function paymentSummary(payments: readonly Payment[]): string {
  return [...new Set(payments.map((payment) => PAYMENT_LABEL[payment.method]))].join(' + ');
}

export default function VendasPage() {
  const sessions = useSessions();
  const selectId = useId();
  const [chosenId, setChosenId] = useState<UUID | null>(null);
  const [limit, setLimit] = useState(BATCH_SIZE);
  const [openSaleId, setOpenSaleId] = useState<UUID | null>(null);
  const [cancelling, setCancelling] = useState(false);

  // Default: the open session; with the register closed, the most recent one.
  const selectedId =
    (chosenId && sessions?.some((session) => session.id === chosenId) ? chosenId : null) ??
    sessions?.find((session) => session.closedAt === null)?.id ??
    sessions?.[0]?.id ??
    null;
  const view = useSessionView(selectedId);

  const { newestFirst, itemsBySale, paymentsBySale } = useMemo(() => {
    const data = view?.data;
    return {
      newestFirst: data ? [...data.sales].reverse() : ([] as Sale[]),
      itemsBySale: groupBySale<SaleItem>(data?.items ?? []),
      paymentsBySale: groupBySale<Payment>(data?.payments ?? []),
    };
  }, [view]);

  if (sessions === undefined) return null;

  if (sessions.length === 0) {
    return (
      <section className="flex flex-1 flex-col p-4">
        <h1 className="text-2xl font-bold">Vendas</h1>
        <EmptyState title="Nenhum caixa foi aberto ainda">
          <p>As vendas aparecem aqui depois que o caixa for aberto.</p>
          <Link to="/abrir" className="mt-3 inline-block font-semibold text-primary underline">
            Abrir caixa
          </Link>
        </EmptyState>
      </section>
    );
  }

  const session = view?.session;
  const summary = view?.summary;
  const sessionOpen = session?.closedAt === null;
  const openSale = openSaleId ? newestFirst.find((sale) => sale.id === openSaleId) : undefined;

  return (
    <section className="flex min-h-0 flex-1 flex-col gap-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Vendas</h1>
        <div className="flex min-w-0 items-center gap-2">
          <label htmlFor={selectId} className="font-semibold whitespace-nowrap">
            Caixa:
          </label>
          <select
            id={selectId}
            value={selectedId ?? ''}
            onChange={(event) => {
              setChosenId(event.target.value);
              setLimit(BATCH_SIZE);
            }}
            className="min-h-12 max-w-[34rem] min-w-0 rounded-lg border-2 border-slate-400 px-2 text-lg"
          >
            {sessions.map((item) => (
              <option key={item.id} value={item.id}>
                {sessionLabel(item)}
              </option>
            ))}
          </select>
        </div>
      </div>

      {session && summary && (
        <>
          <dl className="grid grid-cols-4 gap-2 lg:grid-cols-7">
            <Card label="Vendas" value={String(summary.salesCount)} />
            <Card label="Peças" value={String(summary.itemsCount)} />
            <Card label="Total" value={formatBRL(summary.grossCents)} />
            <Card label="Dinheiro" value={formatBRL(summary.byMethod.cash)} />
            <Card label="Débito" value={formatBRL(summary.byMethod.debit)} />
            <Card label="Crédito" value={formatBRL(summary.byMethod.credit)} />
            <Card label="Pix" value={formatBRL(summary.byMethod.pix)} />
          </dl>

          <p className="text-muted">
            {sessionOpen
              ? 'Toque numa venda para ver os detalhes ou cancelar.'
              : 'Caixa fechado: as vendas só podem ser consultadas.'}
            {summary.cancelledCount > 0 && (
              <span>
                {' '}
                · {summary.cancelledCount}{' '}
                {summary.cancelledCount === 1 ? 'cancelada' : 'canceladas'} (
                <span className="money">{formatBRL(summary.cancelledCents)}</span>), fora dos
                totais.
              </span>
            )}
            {!sessionOpen && (
              <>
                {' '}
                <Link to={`/resumo/${session.id}`} className="font-semibold text-primary underline">
                  Ver resumo do fechamento
                </Link>
              </>
            )}
          </p>

          {newestFirst.length === 0 ? (
            <EmptyState title="Nenhuma venda neste caixa ainda">
              <p>As vendas aparecem aqui assim que forem finalizadas.</p>
            </EmptyState>
          ) : (
            <div className="min-h-0 flex-1 overflow-y-auto rounded-lg border border-line bg-white">
              <table className="w-full border-collapse text-lg">
                <thead className="sticky top-0 z-10 bg-slate-100 text-left text-base text-muted">
                  <tr>
                    <th scope="col" className="px-3 py-2 font-semibold">
                      Venda
                    </th>
                    <th scope="col" className="px-3 py-2 font-semibold">
                      Hora
                    </th>
                    <th scope="col" className="px-3 py-2 text-right font-semibold">
                      Peças
                    </th>
                    <th scope="col" className="px-3 py-2 text-right font-semibold">
                      Total
                    </th>
                    <th scope="col" className="px-3 py-2 font-semibold">
                      Pagamento
                    </th>
                    <th scope="col" className="px-3 py-2 font-semibold">
                      Situação
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {newestFirst.slice(0, limit).map((sale) => {
                    const cancelled = sale.status === 'cancelled';
                    const struck = cancelled ? 'text-muted line-through' : '';
                    return (
                      <tr
                        key={sale.id}
                        onClick={() => setOpenSaleId(sale.id)}
                        className="cursor-pointer border-t border-line hover:bg-blue-50"
                      >
                        <td className="px-3 py-1">
                          <button
                            type="button"
                            aria-label={`Ver venda ${sale.number}`}
                            className="inline-flex min-h-12 min-w-12 items-center rounded-lg px-2 font-bold text-primary underline"
                          >
                            <span className={struck}>{sale.number}</span>
                          </button>
                        </td>
                        <td className={`px-3 py-1 ${struck}`}>{formatTime(sale.createdAt)}</td>
                        <td className={`px-3 py-1 text-right ${struck}`}>{sale.itemCount}</td>
                        <td className={`money px-3 py-1 text-right font-semibold ${struck}`}>
                          {formatBRL(sale.totalCents)}
                        </td>
                        <td className={`px-3 py-1 ${struck}`}>
                          {paymentSummary(paymentsBySale.get(sale.id) ?? [])}
                        </td>
                        <td className="px-3 py-1">
                          <StatusBadge status={sale.status} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {newestFirst.length > limit && (
                <div className="p-3 text-center">
                  <Button onClick={() => setLimit((current) => current + BATCH_SIZE)}>
                    Mostrar mais vendas ({newestFirst.length - limit} restantes)
                  </Button>
                </div>
              )}
            </div>
          )}
        </>
      )}

      {openSale && !cancelling && (
        <SaleDetailModal
          sale={openSale}
          items={itemsBySale.get(openSale.id) ?? []}
          payments={paymentsBySale.get(openSale.id) ?? []}
          canCancel={sessionOpen && openSale.status === 'completed'}
          sessionClosed={!sessionOpen}
          onCancelSale={() => setCancelling(true)}
          onClose={() => setOpenSaleId(null)}
        />
      )}
      {openSale && cancelling && (
        <CancelSaleModal
          sale={openSale}
          onClose={() => setCancelling(false)}
          onCancelled={() => {
            setCancelling(false);
            setOpenSaleId(null);
          }}
        />
      )}
    </section>
  );
}
