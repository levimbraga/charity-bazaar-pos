import { MOVEMENT_LABEL, formatSaleNumber } from '@caixa/domain/cashDay';
import {
  cashDayIdFor,
  dayKeyOfCashDay,
  formatDayKey,
  isCashDayId,
  weekdayName,
} from '@caixa/domain/dates';
import { Link, useParams } from 'react-router';
import { ChecksPanel } from '../../features/sessao/DayChecks';
import { DaySummaryTable } from '../../features/sessao/DaySummaryTable';
import { LateBadge, StatusBadge } from '../../features/vendas/StatusBadge';
import { PAYMENT_LABEL, formatBRL, formatDateTime, formatTime } from '../../lib/format';
import { adminApi, type DayDetailResponse } from '../adminApi';
import { dayState } from '../adminText';
import { TerminalStatusList, TerminalsBreakdown } from '../parts';
import { Card, DayStateBadge, Notice, PageTitle, QueryView } from '../ui';
import { useAdminData } from '../useAdminData';
import { CloseDayForm } from './CloseDayForm';

function Sales({ data }: { data: DayDetailResponse }) {
  if (data.sales.length === 0) return <p className="text-muted">Nenhuma venda neste dia.</p>;
  return (
    <ul className="divide-y divide-line" data-testid="day-sales">
      {data.sales.map(({ sale, items, payments }) => (
        <li key={sale.id} className="py-2">
          <p className="flex flex-wrap items-baseline justify-between gap-x-3">
            <strong className="text-lg">
              {formatSaleNumber(sale)} · {formatTime(sale.createdAt)} · {sale.operatorName}
            </strong>
            <span
              className={`money text-lg font-bold ${sale.status === 'cancelled' ? 'line-through' : ''}`}
            >
              {formatBRL(sale.totalCents)}
            </span>
          </p>
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-slate-700">
            {sale.status === 'cancelled' && <StatusBadge status="cancelled" />}
            {sale.lateAfterClose && <LateBadge />}
            <span>
              {payments
                .map(
                  (payment) => `${PAYMENT_LABEL[payment.method]} ${formatBRL(payment.amountCents)}`,
                )
                .join(' + ')}
            </span>
          </p>
          <p className="text-sm text-muted">
            {items
              .map((item) => (item.qty > 1 ? `${item.qty} × ${item.label}` : item.label))
              .join(', ')}
          </p>
          {sale.status === 'cancelled' && (
            <p className="text-sm text-slate-700">
              Cancelada{sale.cancelledByOperator ? ` por ${sale.cancelledByOperator}` : ''}
              {sale.cancelledAt ? ` às ${formatTime(sale.cancelledAt)}` : ''}: {sale.cancelReason}
            </p>
          )}
        </li>
      ))}
    </ul>
  );
}

function Movements({ data }: { data: DayDetailResponse }) {
  if (data.movements.length === 0) {
    return <p className="text-muted">Nenhuma sangria ou reforço neste dia.</p>;
  }
  return (
    <ul className="divide-y divide-line" data-testid="day-movements">
      {data.movements.map((movement) => (
        <li key={movement.id} className="py-2">
          <p className="flex flex-wrap items-baseline justify-between gap-x-3">
            <strong className="text-lg">
              {MOVEMENT_LABEL[movement.type]} · {formatTime(movement.createdAt)} ·{' '}
              {movement.operatorName}
            </strong>
            <span className="money text-lg font-bold">{formatBRL(movement.amountCents)}</span>
          </p>
          <p className="flex flex-wrap items-center gap-x-2 text-slate-700">
            {movement.lateAfterClose && <LateBadge />}
            <span>Motivo: {movement.reason}</span>
          </p>
        </li>
      ))}
    </ul>
  );
}

function DayDetail({ data, onChanged }: { data: DayDetailResponse; onChanged: () => void }) {
  const { day, summary } = data;
  const key = dayKeyOfCashDay(day.id);
  const open = day.closedAt === null;
  const forgotten = open && day.id < cashDayIdFor(data.serverTime);
  const late = summary.late.salesCount + summary.late.cancelledCount + summary.late.movementsCount;
  const nameOf = (terminalId: string, code: string) =>
    data.terminals.find((terminal) => terminal.terminalId === terminalId)?.name ?? `Caixa ${code}`;

  return (
    <div className="space-y-3">
      <PageTitle title={`Dia ${formatDayKey(key)}`}>
        <p className="flex flex-wrap items-center gap-2">
          <span className="inline-block first-letter:uppercase">{weekdayName(key)}</span>
          <DayStateBadge state={dayState(day)} />
        </p>
      </PageTitle>
      <p className="text-lg">
        Aberto em {formatDateTime(day.openedAt)}, por {day.openedBy}.
        {day.closedAt !== null && (
          <>
            {' '}
            Fechado em {formatDateTime(day.closedAt)}
            {day.closedBy ? `, por ${day.closedBy}` : ''}
            {day.closedByTerminalId === null ? ' (pelo painel)' : ''}.
          </>
        )}
      </p>

      {(day.forcedClose || late > 0) && (
        <Notice>
          {day.forcedClose && <strong>Fechado com computador pendente. </strong>}
          {late > 0
            ? `Chegaram depois do fechamento: ${[
                summary.late.salesCount > 0 &&
                  `${summary.late.salesCount} ${summary.late.salesCount === 1 ? 'venda' : 'vendas'} (${formatBRL(summary.late.grossCents)})`,
                summary.late.cancelledCount > 0 &&
                  `${summary.late.cancelledCount} ${summary.late.cancelledCount === 1 ? 'cancelamento' : 'cancelamentos'}`,
                summary.late.movementsCount > 0 &&
                  `${summary.late.movementsCount} ${summary.late.movementsCount === 1 ? 'movimento de gaveta' : 'movimentos de gaveta'}`,
              ]
                .filter(Boolean)
                .join(', ')}. Já estão nos totais abaixo.`
            : 'Se esse computador enviar vendas depois, elas entram neste dia, destacadas.'}
        </Notice>
      )}
      {day.openingConflicts.length > 0 && (
        <Notice>
          <strong>Abertura em mais de um computador:</strong> valeu o fundo de troco de{' '}
          {formatBRL(day.openingFloatCents)} ({day.openedBy}).{' '}
          {day.openingConflicts
            .map(
              (conflict) =>
                `${nameOf(conflict.terminalId, conflict.terminalCode)} informou ${formatBRL(conflict.openingFloatCents)} (${conflict.openedBy}).`,
            )
            .join(' ')}
        </Notice>
      )}

      <Card title="Totais do dia">
        <DaySummaryTable summary={summary} showExpected={open} />
      </Card>

      {open ? (
        <>
          <Card title="Computadores do caixa">
            <TerminalStatusList terminals={data.terminals} now={data.serverTime} />
          </Card>
          {forgotten ? (
            <CloseDayForm
              day={day}
              terminals={data.terminals}
              serverTime={data.serverTime}
              onClosed={onChanged}
            />
          ) : (
            <Notice tone="info">
              O dia de hoje ainda está aberto. O fechamento é feito no caixa, em “Fechar o dia”, por
              quem conta o dinheiro da gaveta.
            </Notice>
          )}
        </>
      ) : (
        <Card title="Conferência do fechamento">
          <ChecksPanel summary={summary} />
          {day.recounts > 0 && (
            <p className="mt-2 text-slate-700">
              O dinheiro foi contado de novo{' '}
              {day.recounts === 1 ? '1 vez' : `${day.recounts} vezes`} depois de a diferença
              aparecer.
            </p>
          )}
          {day.closingNotes && (
            <p className="mt-2 text-lg whitespace-pre-wrap">
              <strong>Observações:</strong> {day.closingNotes}
            </p>
          )}
        </Card>
      )}

      <Card title="Por computador">
        <TerminalsBreakdown summary={summary} nameOf={nameOf} />
      </Card>
      <Card title={`Vendas (${data.sales.length})`}>
        <Sales data={data} />
      </Card>
      <Card title={`Sangrias e reforços (${data.movements.length})`}>
        <Movements data={data} />
      </Card>
    </div>
  );
}

/** One cash day, whole: the same summary of the closing, plus every sale and movement. */
export default function DayPage() {
  const { dayId } = useParams();
  const valid = isCashDayId(dayId);
  const query = useAdminData(`day:${dayId ?? ''}`, () => {
    if (!isCashDayId(dayId)) return Promise.reject(new Error('invalid day'));
    return adminApi.day(dayId);
  });

  return (
    <>
      <Link
        to="/dias"
        className="no-print mb-1 inline-flex min-h-11 items-center font-semibold text-primary underline"
      >
        ‹ Todos os dias
      </Link>
      {valid ? (
        <QueryView query={query}>
          {(data) => <DayDetail data={data} onChanged={() => void query.reload()} />}
        </QueryView>
      ) : (
        <p className="rounded-lg border border-line bg-white px-4 py-6 text-center text-lg">
          Dia não encontrado.
        </p>
      )}
    </>
  );
}
