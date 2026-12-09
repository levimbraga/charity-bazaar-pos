import { useId, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { Button } from '../../components/Button';
import { EmptyState } from '../../components/EmptyState';
import { MOVEMENT_LABEL, formatSaleNumber, isDayOpen } from '@charity-bazaar-pos/domain/cashDay';
import type { DayTotals } from '@charity-bazaar-pos/domain/closing';
import {
  cashDayIdFor,
  dayKeyOfCashDay,
  formatDayKey,
  weekdayName,
} from '@charity-bazaar-pos/domain/dates';
import type { ServerCashDay } from '@charity-bazaar-pos/domain/sync';
import type {
  CashDayId,
  Payment,
  Sale,
  SaleItem,
  Terminal,
  UUID,
} from '@charity-bazaar-pos/domain/types';
import { useDayView, useDays, useRegister, useTerminals } from '../../hooks/useRegister';
import { PAYMENT_LABEL, formatBRL, formatTime, nowIso } from '../../lib/format';
import { CancelSaleModal } from './CancelSaleModal';
import { SaleDetailModal } from './SaleDetailModal';
import { LateBadge, StatusBadge } from './StatusBadge';

/** Rows drawn at once; more are added on demand (it only matters above 500 sales). */
const BATCH_SIZE = 500;
const ALL = 'all';
type Tab = 'sales' | 'movements';

function dayLabel(day: ServerCashDay, todayId: CashDayId): string {
  const key = dayKeyOfCashDay(day.id);
  const when = day.id === todayId ? 'Hoje' : `${formatDayKey(key)} (${weekdayName(key)})`;
  return isDayOpen(day)
    ? `${when} — aberto às ${formatTime(day.openedAt)}`
    : `${when} — fechado${day.closedAt ? ` às ${formatTime(day.closedAt)}` : ''}`;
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

const TH = 'px-3 py-2 font-semibold';

/** The sales and drawer movements of one cash day, from every computer. */
export default function VendasPage() {
  const days = useDays();
  const register = useRegister();
  const terminals = useTerminals();
  const daySelectId = useId();
  const terminalSelectId = useId();
  const [chosenId, setChosenId] = useState<CashDayId | null>(null);
  const [terminalFilter, setTerminalFilter] = useState<string>(ALL);
  const [tab, setTab] = useState<Tab>('sales');
  const [limit, setLimit] = useState(BATCH_SIZE);
  const [openSaleId, setOpenSaleId] = useState<UUID | null>(null);
  const [cancelling, setCancelling] = useState(false);

  const todayId = cashDayIdFor(nowIso());
  // Default: the day this computer is selling on; otherwise today, otherwise the most recent one.
  const sellingDayId = register?.state.kind === 'selling' ? register.state.day.id : null;
  const selectedId =
    (chosenId && days?.some((day) => day.id === chosenId) ? chosenId : null) ??
    sellingDayId ??
    days?.find((day) => day.id === todayId)?.id ??
    days?.[0]?.id ??
    null;
  const view = useDayView(selectedId);

  const names = useMemo(
    () => new Map((terminals ?? []).map((terminal: Terminal) => [terminal.id, terminal.name])),
    [terminals],
  );
  const nameOf = (terminalId: UUID, code: string) => names.get(terminalId) ?? `Caixa ${code}`;

  const { sales, movements, itemsBySale, paymentsBySale } = useMemo(() => {
    const data = view?.data;
    const mine = <T extends { terminalId: UUID }>(row: T) =>
      terminalFilter === ALL || row.terminalId === terminalFilter;
    return {
      sales: data ? data.sales.filter(mine).reverse() : ([] as Sale[]),
      movements: data ? data.movements.filter(mine).reverse() : [],
      itemsBySale: groupBySale<SaleItem>(data?.items ?? []),
      paymentsBySale: groupBySale<Payment>(data?.payments ?? []),
    };
  }, [view, terminalFilter]);

  if (days === undefined || register === undefined) return null;

  if (days.length === 0) {
    return (
      <section className="flex flex-1 flex-col p-4">
        <h1 className="text-2xl font-bold">Vendas</h1>
        <EmptyState title="Nenhum caixa foi aberto ainda">
          <p>As vendas aparecem aqui depois que o caixa for aberto.</p>
          <Link to="/abrir" className="text-link">
            Abrir caixa
          </Link>
        </EmptyState>
      </section>
    );
  }

  const day = view?.day;
  const summary = view?.summary;
  const dayOpen = day ? isDayOpen(day) : false;
  // Same rule as the repository: after the closing, only what was sold after it.
  const selling = register.state.kind === 'selling' ? register.state : null;
  const sellingLateHere = selling !== null && !dayOpen && day?.id === selling.day.id;
  const canChange = (sale: Sale) =>
    selling !== null && (dayOpen || (sellingLateHere && sale.lateAfterClose));
  const terminalsOfDay = summary?.byTerminal ?? [];
  const filterValid =
    terminalFilter === ALL || terminalsOfDay.some((t) => t.terminalId === terminalFilter);
  const totals: DayTotals | undefined =
    terminalFilter === ALL || !filterValid
      ? summary
      : terminalsOfDay.find((t) => t.terminalId === terminalFilter);
  const openSale = openSaleId ? sales.find((sale) => sale.id === openSaleId) : undefined;
  const lateCount = summary ? summary.late.salesCount + summary.late.movementsCount : 0;

  const tabClass = (active: boolean) =>
    `min-h-12 rounded-t-lg border-2 border-b-0 px-4 text-lg font-semibold ${
      active ? 'border-slate-400 bg-white' : 'border-transparent text-primary underline'
    }`;

  return (
    <section className="flex min-h-0 flex-1 flex-col gap-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Vendas</h1>
        <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2">
          <div className="flex min-w-0 items-center gap-2">
            <label htmlFor={daySelectId} className="font-semibold whitespace-nowrap">
              Dia:
            </label>
            <select
              id={daySelectId}
              value={selectedId ?? ''}
              onChange={(event) => {
                setChosenId(event.target.value);
                setTerminalFilter(ALL);
                setLimit(BATCH_SIZE);
              }}
              className="min-h-12 max-w-[24rem] min-w-0 rounded-lg border-2 border-slate-400 px-2 text-lg"
            >
              {days.map((item) => (
                <option key={item.id} value={item.id}>
                  {dayLabel(item, todayId)}
                </option>
              ))}
            </select>
          </div>
          <div className="flex min-w-0 items-center gap-2">
            <label htmlFor={terminalSelectId} className="font-semibold whitespace-nowrap">
              Computador:
            </label>
            <select
              id={terminalSelectId}
              value={filterValid ? terminalFilter : ALL}
              onChange={(event) => {
                setTerminalFilter(event.target.value);
                setLimit(BATCH_SIZE);
              }}
              className="min-h-12 max-w-[16rem] min-w-0 rounded-lg border-2 border-slate-400 px-2 text-lg"
            >
              <option value={ALL}>Todos</option>
              {terminalsOfDay.map((item) => (
                <option key={item.terminalId} value={item.terminalId}>
                  {nameOf(item.terminalId, item.terminalCode)} ({item.terminalCode})
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {day && summary && totals && (
        <>
          <dl className="grid grid-cols-4 gap-2 lg:grid-cols-7">
            <Card label="Vendas" value={String(totals.salesCount)} />
            <Card label="Peças" value={String(totals.itemsCount)} />
            <Card label="Total" value={formatBRL(totals.grossCents)} />
            <Card label="Dinheiro" value={formatBRL(totals.byMethod.cash)} />
            <Card label="Débito" value={formatBRL(totals.byMethod.debit)} />
            <Card label="Crédito" value={formatBRL(totals.byMethod.credit)} />
            <Card label="Pix" value={formatBRL(totals.byMethod.pix)} />
          </dl>

          <p className="text-muted">
            {dayOpen && selling
              ? 'Toque numa venda para ver os detalhes ou cancelar. Dá para cancelar venda feita em outro computador.'
              : sellingLateHere
                ? 'Dia fechado: só dá para cancelar as vendas feitas depois do fechamento.'
                : dayOpen
                  ? 'Para cancelar uma venda, entre no caixa primeiro.'
                  : 'Dia fechado: as vendas só podem ser consultadas.'}
            {totals.cancelledCount > 0 && (
              <span>
                {' '}
                · {totals.cancelledCount} {totals.cancelledCount === 1 ? 'cancelada' : 'canceladas'}{' '}
                (<span className="money">{formatBRL(totals.cancelledCents)}</span>), fora dos
                totais.
              </span>
            )}
            {lateCount > 0 && (
              <span className="font-semibold text-amber-900">
                {' '}
                · {lateCount}{' '}
                {lateCount === 1 ? 'venda ou anotação chegou' : 'vendas ou anotações chegaram'}{' '}
                depois do fechamento.
              </span>
            )}
            {!dayOpen && (
              <>
                {' '}
                <Link to={`/resumo/${day.id}`} className="text-link">
                  Ver resumo do dia
                </Link>
              </>
            )}
          </p>

          <div className="flex min-h-0 flex-1 flex-col">
            <div role="tablist" aria-label="O que mostrar" className="flex gap-1">
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'sales'}
                onClick={() => setTab('sales')}
                className={tabClass(tab === 'sales')}
              >
                Vendas ({sales.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'movements'}
                onClick={() => setTab('movements')}
                className={tabClass(tab === 'movements')}
              >
                Movimentos da gaveta ({movements.length})
              </button>
            </div>

            {tab === 'sales' &&
              (sales.length === 0 ? (
                <EmptyState title="Nenhuma venda aqui ainda">
                  <p>As vendas aparecem assim que forem finalizadas, de todos os computadores.</p>
                </EmptyState>
              ) : (
                <div className="min-h-0 flex-1 overflow-y-auto rounded-lg rounded-tl-none border-2 border-slate-400 bg-white">
                  <table className="w-full border-collapse text-lg">
                    <thead className="sticky top-0 z-10 bg-slate-100 text-left text-base text-muted">
                      <tr>
                        <th scope="col" className={TH}>
                          Venda
                        </th>
                        <th scope="col" className={TH}>
                          Hora
                        </th>
                        <th scope="col" className={TH}>
                          Operador
                        </th>
                        <th scope="col" className={`${TH} text-right`}>
                          Peças
                        </th>
                        <th scope="col" className={`${TH} text-right`}>
                          Total
                        </th>
                        <th scope="col" className={TH}>
                          Pagamento
                        </th>
                        <th scope="col" className={TH}>
                          Situação
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {sales.slice(0, limit).map((sale) => {
                        const struck = sale.status === 'cancelled' ? 'text-muted line-through' : '';
                        const label = formatSaleNumber(sale);
                        return (
                          <tr
                            key={sale.id}
                            onClick={() => setOpenSaleId(sale.id)}
                            className="cursor-pointer border-t border-line hover:bg-blue-50"
                          >
                            <td className="px-3 py-1">
                              <button
                                type="button"
                                aria-label={`Ver venda ${label}`}
                                className="inline-flex min-h-12 min-w-12 items-center rounded-lg px-2 font-bold whitespace-nowrap text-primary underline"
                              >
                                <span className={struck}>{label}</span>
                              </button>
                            </td>
                            <td className={`px-3 py-1 ${struck}`}>{formatTime(sale.createdAt)}</td>
                            <td className={`max-w-40 truncate px-3 py-1 ${struck}`}>
                              {sale.operatorName}
                            </td>
                            <td className={`px-3 py-1 text-right ${struck}`}>{sale.itemCount}</td>
                            <td className={`money px-3 py-1 text-right font-semibold ${struck}`}>
                              {formatBRL(sale.totalCents)}
                            </td>
                            <td className={`px-3 py-1 ${struck}`}>
                              {paymentSummary(paymentsBySale.get(sale.id) ?? [])}
                            </td>
                            <td className="px-3 py-1">
                              <span className="flex flex-wrap items-center gap-1">
                                <StatusBadge status={sale.status} />
                                {sale.lateAfterClose && <LateBadge />}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  {sales.length > limit && (
                    <div className="p-3 text-center">
                      <Button onClick={() => setLimit((current) => current + BATCH_SIZE)}>
                        Mostrar mais vendas ({sales.length - limit} restantes)
                      </Button>
                    </div>
                  )}
                </div>
              ))}

            {tab === 'movements' &&
              (movements.length === 0 ? (
                <EmptyState title="Nenhum movimento de gaveta">
                  <p>
                    Sangrias e reforços de troco aparecem aqui. Para anotar um, use “Movimentar
                    gaveta” na tela Vender.
                  </p>
                </EmptyState>
              ) : (
                <div className="min-h-0 flex-1 overflow-y-auto rounded-lg border-2 border-slate-400 bg-white">
                  <table className="w-full border-collapse text-lg">
                    <thead className="sticky top-0 z-10 bg-slate-100 text-left text-base text-muted">
                      <tr>
                        <th scope="col" className={TH}>
                          Hora
                        </th>
                        <th scope="col" className={TH}>
                          Tipo
                        </th>
                        <th scope="col" className={`${TH} text-right`}>
                          Valor
                        </th>
                        <th scope="col" className={TH}>
                          Motivo
                        </th>
                        <th scope="col" className={TH}>
                          Quem
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {movements.map((movement) => (
                        <tr key={movement.id} className="border-t border-line">
                          <td className="px-3 py-2">{formatTime(movement.createdAt)}</td>
                          <td className="px-3 py-2 font-semibold">
                            {MOVEMENT_LABEL[movement.type]}
                            {movement.lateAfterClose && (
                              <>
                                {' '}
                                <LateBadge />
                              </>
                            )}
                          </td>
                          <td className="money px-3 py-2 text-right font-semibold">
                            {movement.type === 'withdrawal' ? '− ' : '+ '}
                            {formatBRL(movement.amountCents)}
                          </td>
                          <td className="px-3 py-2">{movement.reason}</td>
                          <td className="px-3 py-2">
                            {movement.operatorName} ·{' '}
                            {nameOf(movement.terminalId, movement.terminalCode)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))}
          </div>
        </>
      )}

      {openSale && !cancelling && (
        <SaleDetailModal
          sale={openSale}
          terminalName={nameOf(openSale.terminalId, openSale.terminalCode)}
          items={itemsBySale.get(openSale.id) ?? []}
          payments={paymentsBySale.get(openSale.id) ?? []}
          canCancel={canChange(openSale) && openSale.status === 'completed'}
          whyNot={
            openSale.status !== 'completed' || canChange(openSale)
              ? null
              : dayOpen
                ? 'Para cancelar esta venda, entre no caixa primeiro.'
                : 'Este dia já foi fechado: a venda não pode mais ser cancelada.'
          }
          onCancelSale={() => setCancelling(true)}
          onClose={() => setOpenSaleId(null)}
        />
      )}
      {openSale && cancelling && (
        <CancelSaleModal
          sale={openSale}
          payments={paymentsBySale.get(openSale.id) ?? []}
          terminalName={
            selling && openSale.terminalId !== register.identity?.terminal.id
              ? `${nameOf(openSale.terminalId, openSale.terminalCode)} (${openSale.terminalCode})`
              : null
          }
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
