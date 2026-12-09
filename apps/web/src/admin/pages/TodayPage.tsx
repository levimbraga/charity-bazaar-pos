import { formatDayKey, localDayKey, weekdayName } from '@charity-bazaar-pos/domain/dates';
import { PAYMENT_METHODS } from '@charity-bazaar-pos/domain/types';
import { Link } from 'react-router';
import { PAYMENT_LABEL, formatBRL, formatTime } from '../../lib/format';
import { adminApi, type DayWithSummary, type TodayResponse } from '../adminApi';
import { differenceText, salesAndPieces } from '../adminText';
import { ForgottenDays, TerminalStatusList, TerminalsBreakdown } from '../parts';
import { Card, Figure, Notice, PageTitle, QueryView } from '../ui';
import { useAdminData } from '../useAdminData';

export const TODAY_REFRESH_MS = 30_000;

function DayNow({ entry, data }: { entry: DayWithSummary; data: TodayResponse }) {
  const { day, summary } = entry;
  const closed = day.closedAt !== null;
  const nameOf = (terminalId: string, code: string) =>
    data.terminals.find((terminal) => terminal.terminalId === terminalId)?.name ?? `Caixa ${code}`;
  const extras = [
    summary.cancelledCount > 0 &&
      `${summary.cancelledCount} ${summary.cancelledCount === 1 ? 'venda cancelada' : 'vendas canceladas'} (${formatBRL(summary.cancelledCents)})`,
    summary.withdrawalsCents > 0 && `Sangrias: ${formatBRL(summary.withdrawalsCents)}`,
    summary.depositsCents > 0 && `Reforços de troco: ${formatBRL(summary.depositsCents)}`,
    `Fundo de troco: ${formatBRL(summary.openingFloatCents)}`,
  ].filter(Boolean);
  const late = summary.late.salesCount + summary.late.cancelledCount + summary.late.movementsCount;

  return (
    <div className="space-y-3">
      <p className="text-lg" data-testid="today-state">
        {closed ? (
          <>
            <strong>Dia fechado</strong> às {formatTime(day.closedAt as string)}
            {day.closedBy ? `, por ${day.closedBy}` : ''}. Aberto por {day.openedBy} às{' '}
            {formatTime(day.openedAt)}.
          </>
        ) : (
          <>
            <strong>Dia aberto</strong> por {day.openedBy} às {formatTime(day.openedAt)}.
          </>
        )}
      </p>
      {(day.forcedClose || late > 0) && (
        <Notice>
          {day.forcedClose && <strong>Fechado com computador pendente. </strong>}
          {late > 0
            ? 'Chegaram vendas ou anotações depois do fechamento; já estão nos totais. Veja no dia.'
            : 'Se esse computador enviar vendas depois, elas entram neste dia, destacadas.'}
        </Notice>
      )}

      <Figure
        strong
        label={closed ? 'Total do dia' : 'Total até agora'}
        value={<span data-testid="today-total">{formatBRL(summary.grossCents)}</span>}
        detail={salesAndPieces(summary)}
      />
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        {PAYMENT_METHODS.map((method) => (
          <Figure
            key={method}
            label={PAYMENT_LABEL[method]}
            value={formatBRL(summary.byMethod[method])}
          />
        ))}
      </div>
      {closed && (
        <p className="text-lg" data-testid="today-cash-difference">
          Dinheiro da gaveta:{' '}
          <strong>
            {summary.cash.differenceCents === null
              ? 'não foi contado'
              : differenceText(summary.cash.differenceCents)}
          </strong>
        </p>
      )}
      <p className="text-slate-700">{extras.join(' · ')}</p>

      <Card title="Por computador">
        <TerminalsBreakdown summary={summary} nameOf={nameOf} />
      </Card>
      <Link
        to={`/dias/${day.id}`}
        className="inline-flex min-h-11 items-center font-semibold text-primary underline"
      >
        Ver o dia inteiro (vendas, movimentos e conferência)
      </Link>
    </div>
  );
}

/** How the bazaar is doing right now. Refreshes by itself. */
export default function TodayPage() {
  const query = useAdminData('today', adminApi.today, TODAY_REFRESH_MS);
  return (
    <QueryView query={query}>
      {(data) => {
        const today = localDayKey(data.serverTime);
        const active = data.terminals.filter((terminal) => terminal.active);
        return (
          <>
            <PageTitle title="Hoje">
              <p>
                {weekdayName(today)}, {formatDayKey(today)} · atualizado às{' '}
                {formatTime(data.serverTime)} (atualiza sozinho)
              </p>
            </PageTitle>
            <ForgottenDays days={data.forgotten} />
            {data.today ? (
              <DayNow entry={data.today} data={data} />
            ) : (
              <Card>
                <p className="text-xl font-semibold" data-testid="today-state">
                  O caixa ainda não abriu hoje.
                </p>
                <p className="mt-1 text-slate-700">
                  Quando alguém abrir o caixa em um dos computadores, as vendas aparecem aqui.
                </p>
              </Card>
            )}
            <Card title="Computadores do caixa" className="mt-3">
              <TerminalStatusList terminals={active} now={data.serverTime} />
            </Card>
          </>
        );
      }}
    </QueryView>
  );
}
