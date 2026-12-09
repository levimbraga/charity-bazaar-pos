import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { Button } from '../../components/Button';
import { EmptyState } from '../../components/EmptyState';
import { useToast } from '../../components/toastContext';
import { MOVEMENT_LABEL, formatSaleNumber, isDayOpen } from '@charity-bazaar-pos/domain/cashDay';
import {
  dayKeyOfCashDay,
  formatDayKey,
  isCashDayId,
  weekdayName,
} from '@charity-bazaar-pos/domain/dates';
import { useDayView, useTerminals } from '../../hooks/useRegister';
import { useStoreName } from '../../hooks/useTagSettings';
import { errorMessage } from '../../lib/errorMessages';
import { formatBRL, formatDate, formatDateTime, formatTime } from '../../lib/format';
import { downloadDayCsv } from '../backup/exportActions';
import { ChecksPanel, TerminalsTable } from './DayChecks';
import { DaySummaryTable } from './DaySummaryTable';

/** Printable summary of a closed cash day, all computers together. */
export default function ResumoPage() {
  const { dayId } = useParams();
  const view = useDayView(isCashDayId(dayId) ? dayId : null);
  const terminals = useTerminals();
  const storeName = useStoreName();
  const toast = useToast();
  const [busy, setBusy] = useState(false);

  if (view === undefined || terminals === undefined) return null;
  if (view === null) {
    return (
      <EmptyState title="Resumo não encontrado">
        <Link to="/vendas" className="text-link">
          Ir para Vendas
        </Link>
      </EmptyState>
    );
  }

  const { day, summary } = view;
  if (isDayOpen(day)) {
    return (
      <EmptyState title="Este dia ainda está aberto">
        <p>O resumo fica pronto depois de fechar o dia.</p>
        <Link to={`/fechar/${day.id}`} className="text-link">
          Fechar o dia
        </Link>
      </EmptyState>
    );
  }

  const dayKey = dayKeyOfCashDay(day.id);
  const nameOf = (terminalId: string, code: string) =>
    terminals.find((terminal) => terminal.id === terminalId)?.name ?? `Caixa ${code}`;
  const late = summary.late;
  const lateSales = view.data.sales.filter((sale) => sale.lateAfterClose);
  const lateMovements = view.data.movements.filter((movement) => movement.lateAfterClose);
  const lateCount = late.salesCount + late.cancelledCount + late.movementsCount;

  async function downloadCsv() {
    setBusy(true);
    try {
      const files = await downloadDayCsv(day.id);
      toast.show({
        kind: 'success',
        message:
          files === 3
            ? 'Três arquivos baixados: vendas, itens e movimentos. Veja na pasta Downloads.'
            : 'Dois arquivos baixados: vendas e itens. Veja na pasta Downloads.',
      });
    } catch (error) {
      console.error('Export failed', error);
      toast.show({ kind: 'error', message: errorMessage(error) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mx-auto grid w-full max-w-5xl items-start gap-4 p-4 lg:grid-cols-[minmax(0,1fr)_17rem] print:block print:max-w-none print:p-0">
      <div className="rounded-lg border border-line bg-white p-5 print:border-0 print:p-0">
        <p className="text-sm font-semibold tracking-wide text-muted uppercase">
          {storeName} — Fechamento do dia
        </p>
        <h1 className="text-3xl font-bold print:text-2xl">
          Resumo do dia {formatDayKey(dayKey)} ({weekdayName(dayKey)})
        </h1>
        <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-1 text-lg print:mt-1 print:text-base">
          <div>
            <dt className="inline font-semibold">Aberto: </dt>
            <dd className="inline">
              {formatDateTime(day.openedAt)}, por {day.openedBy}
            </dd>
          </div>
          <div>
            <dt className="inline font-semibold">Fechado: </dt>
            <dd className="inline">
              {day.closedAt === null
                ? ''
                : formatDate(day.closedAt) === formatDate(day.openedAt)
                  ? `às ${formatTime(day.closedAt)}`
                  : formatDateTime(day.closedAt)}
              {day.closedBy ? `, por ${day.closedBy}` : ''}
            </dd>
          </div>
        </dl>

        {(day.forcedClose || lateCount > 0) && (
          <p className="mt-3 rounded-lg border-2 border-amber-600 bg-amber-50 px-3 py-2 text-lg text-amber-950">
            {day.forcedClose && (
              <>
                <strong>Fechado com computador pendente.</strong>{' '}
              </>
            )}
            {lateCount > 0 ? (
              <>
                Chegaram depois do fechamento:{' '}
                {[
                  late.salesCount > 0 &&
                    `${late.salesCount} ${late.salesCount === 1 ? 'venda' : 'vendas'} (${formatBRL(late.grossCents)})`,
                  late.cancelledCount > 0 &&
                    `${late.cancelledCount} ${late.cancelledCount === 1 ? 'cancelamento' : 'cancelamentos'}`,
                  late.movementsCount > 0 &&
                    `${late.movementsCount} ${late.movementsCount === 1 ? 'movimento de gaveta' : 'movimentos de gaveta'}`,
                ]
                  .filter(Boolean)
                  .join(', ')}
                . Já estão nos totais abaixo.
              </>
            ) : (
              'Se esse computador enviar vendas depois, elas entram neste dia, destacadas.'
            )}
          </p>
        )}

        <div className="mt-4 print:mt-2">
          <DaySummaryTable summary={summary} showExpected={false} />
        </div>

        <h2 className="mt-5 mb-2 text-xl font-bold print:mt-3 print:mb-1 print:text-lg">
          Conferência
        </h2>
        <ChecksPanel summary={summary} />
        {day.recounts > 0 && (
          <p className="mt-2 text-lg text-slate-700">
            O dinheiro foi contado de novo {day.recounts === 1 ? '1 vez' : `${day.recounts} vezes`}{' '}
            depois de a diferença aparecer.
          </p>
        )}
        {day.openingConflicts.length > 0 && (
          <p className="mt-2 rounded-lg border-2 border-amber-600 bg-amber-50 px-3 py-2 text-lg text-amber-950">
            <strong>Abertura em mais de um computador:</strong> valeu o fundo de troco de{' '}
            {formatBRL(day.openingFloatCents)} ({day.openedBy}).{' '}
            {day.openingConflicts
              .map(
                (conflict) =>
                  `${nameOf(conflict.terminalId, conflict.terminalCode)} informou ${formatBRL(conflict.openingFloatCents)} (${conflict.openedBy}).`,
              )
              .join(' ')}
          </p>
        )}

        {lateSales.length + lateMovements.length > 0 && (
          <section aria-labelledby="late-title" className="mt-5 break-inside-avoid">
            <h2 id="late-title" className="mb-1 text-xl font-bold">
              Chegou depois do fechamento
            </h2>
            <table
              className="w-full border-collapse text-lg print:text-base"
              data-testid="late-records"
            >
              <thead className="text-left text-base text-muted">
                <tr className="border-b border-line">
                  <th scope="col" className="py-1 font-semibold">
                    O quê
                  </th>
                  <th scope="col" className="py-1 font-semibold">
                    Hora
                  </th>
                  <th scope="col" className="py-1 font-semibold">
                    Quem
                  </th>
                  <th scope="col" className="py-1 text-right font-semibold">
                    Valor
                  </th>
                </tr>
              </thead>
              <tbody>
                {lateSales.map((sale) => (
                  <tr key={sale.id} className="border-b border-line bg-amber-50">
                    <th scope="row" className="py-1.5 pl-1 text-left font-semibold">
                      Venda {formatSaleNumber(sale)}
                      {sale.status === 'cancelled' && ' (cancelada)'}
                    </th>
                    <td className="py-1.5">{formatTime(sale.createdAt)}</td>
                    <td className="py-1.5">{sale.operatorName}</td>
                    <td className="money py-1.5 pr-1 text-right">{formatBRL(sale.totalCents)}</td>
                  </tr>
                ))}
                {lateMovements.map((movement) => (
                  <tr key={movement.id} className="border-b border-line bg-amber-50">
                    <th scope="row" className="py-1.5 pl-1 text-left font-semibold">
                      {MOVEMENT_LABEL[movement.type]}: {movement.reason}
                    </th>
                    <td className="py-1.5">{formatTime(movement.createdAt)}</td>
                    <td className="py-1.5">{movement.operatorName}</td>
                    <td className="money py-1.5 pr-1 text-right">
                      {formatBRL(movement.amountCents)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}

        <h2 className="mt-5 mb-1 text-xl font-bold print:mt-3 print:text-lg">Por computador</h2>
        <TerminalsTable summary={summary} nameOf={nameOf} />

        {day.closingNotes && (
          <p className="mt-3 text-lg whitespace-pre-wrap">
            <strong>Observações:</strong> {day.closingNotes}
          </p>
        )}

        <p className="mt-8 hidden text-lg print:block">
          Conferido por: ______________________________________
        </p>
      </div>

      <div className="no-print space-y-3">
        <Button variant="primary" size="lg" className="w-full" onClick={() => window.print()}>
          Imprimir resumo
        </Button>
        <Button size="lg" className="w-full" disabled={busy} onClick={() => void downloadCsv()}>
          Baixar vendas (CSV)
        </Button>
        <p className="rounded-lg border border-line bg-white px-3 py-2 text-slate-700">
          As vendas ficam guardadas na nuvem do bazar. A responsável vê o mês inteiro no painel.
        </p>
        <p className="flex flex-col gap-2 pt-1">
          <Link to="/" className="text-link">
            Voltar para o caixa
          </Link>
          <Link to="/vendas" className="text-link">
            Ver as vendas
          </Link>
        </p>
      </div>
    </section>
  );
}
