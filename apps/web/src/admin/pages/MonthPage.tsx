import { isMonthKey, localDayKey, monthOfDay } from '@charity-bazaar-pos/domain/dates';
import {
  buildMonthCsv,
  type MonthDayRow,
  type MonthReport,
} from '@charity-bazaar-pos/domain/monthReport';
import {
  MONTH_REPORT_COLUMNS,
  MONTH_REPORT_LAYOUT,
  monthReportCell,
  type ReportColumn,
} from '@charity-bazaar-pos/domain/reportLayout';
import type { ISODateTime } from '@charity-bazaar-pos/domain/types';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Button } from '../../components/Button';
import { useToast } from '../../components/toastContext';
import { CSV_MIME, downloadTextFile } from '../../lib/download';
import { formatBRL, formatDateTime, nowIso } from '../../lib/format';
import { adminApi } from '../adminApi';
import { changeText, differenceText } from '../adminText';
import { MonthSwitcher } from '../parts';
import { Figure, Notice, PageTitle, QueryView } from '../ui';
import { useAdminData } from '../useAdminData';

const numeric = (column: ReportColumn) =>
  column.kind === 'integer' || column.kind === 'money' || column.kind === 'signedMoney';

function cellText(row: MonthDayRow, column: ReportColumn): string {
  const value = monthReportCell(row, column.key);
  if (column.kind === 'signedMoney') return differenceText(value as number | null);
  if (value === null) return '';
  if (column.kind === 'money') return formatBRL(value as number);
  return String(value);
}

function totalText(report: MonthReport, column: ReportColumn): string {
  if (column.total === 'label') return MONTH_REPORT_LAYOUT.totalLabel;
  if (column.total === 'none') return '';
  const value = (report.totals as unknown as Record<string, number>)[column.key] ?? 0;
  if (column.kind === 'signedMoney') return value === 0 ? formatBRL(0) : differenceText(value);
  return column.kind === 'money' ? formatBRL(value) : String(value);
}

/** The day-by-day table, with the columns of the layout file. Tablet, computer and paper. */
function MonthTable({ report }: { report: MonthReport }) {
  return (
    <div className="hidden overflow-x-auto rounded-lg border border-line bg-white md:block print:block print:overflow-visible print:border-0">
      <table className="w-full border-collapse text-base print:text-xs" data-testid="month-table">
        <caption className="sr-only">{report.title}</caption>
        <thead className="bg-slate-100 text-left text-sm text-muted print:text-[10px]">
          <tr>
            {MONTH_REPORT_COLUMNS.map((column) => (
              <th
                key={column.key}
                scope="col"
                title={column.header}
                className={`px-2 py-2 font-semibold whitespace-nowrap ${numeric(column) ? 'text-right' : ''}`}
              >
                {column.shortHeader}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {report.rows.map((row) => (
            <tr key={row.dayId} className="border-t border-line align-top">
              {MONTH_REPORT_COLUMNS.map((column) => (
                <td
                  key={column.key}
                  className={`px-2 py-1.5 ${numeric(column) ? 'money text-right whitespace-nowrap' : ''} ${
                    column.key === 'notes'
                      ? 'min-w-28 text-sm text-slate-700 print:text-[10px]'
                      : ''
                  } ${column.key === 'totalCents' ? 'font-semibold' : ''}`}
                >
                  {column.key === 'date' ? (
                    <Link
                      to={`/dias/${row.dayId}`}
                      className="font-semibold text-primary underline print:text-ink print:no-underline"
                    >
                      {row.date}
                    </Link>
                  ) : column.key === 'weekday' ? (
                    // "quarta" on the screen, where every column counts; in full on paper.
                    <>
                      <span className="print:hidden">{row.weekday.replace('-feira', '')}</span>
                      <span className="hidden print:inline">{row.weekday}</span>
                    </>
                  ) : (
                    cellText(row, column)
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="border-t-2 border-slate-500 font-bold">
            {MONTH_REPORT_COLUMNS.map((column) => (
              <td
                key={column.key}
                className={`px-2 py-2 whitespace-nowrap ${numeric(column) ? 'money text-right' : ''}`}
              >
                {totalText(report, column)}
              </td>
            ))}
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

/** The same days as cards, for a phone: one under the other, the total in evidence. */
function MonthCards({ report }: { report: MonthReport }) {
  return (
    <ul className="space-y-2 md:hidden print:hidden" data-testid="month-cards">
      {report.rows.map((row) => {
        const methods = [
          row.cashCents > 0 && `Dinheiro ${formatBRL(row.cashCents)}`,
          row.debitCents > 0 && `Débito ${formatBRL(row.debitCents)}`,
          row.creditCents > 0 && `Crédito ${formatBRL(row.creditCents)}`,
          row.pixCents > 0 && `Pix ${formatBRL(row.pixCents)}`,
        ].filter(Boolean);
        return (
          <li key={row.dayId}>
            <Link
              to={`/dias/${row.dayId}`}
              className="block rounded-lg border border-line bg-white px-3 py-2"
            >
              <p className="flex items-baseline justify-between gap-3">
                <strong className="text-lg">
                  {row.date.slice(0, 5)} · {row.weekday}
                </strong>
                <span className="money text-lg font-bold">{formatBRL(row.totalCents)}</span>
              </p>
              <p className="text-slate-700">
                {row.salesCount} {row.salesCount === 1 ? 'venda' : 'vendas'} · {row.itemsCount}{' '}
                {row.itemsCount === 1 ? 'peça' : 'peças'}
              </p>
              {methods.length > 0 && <p className="text-slate-700">{methods.join(' · ')}</p>}
              {row.closed && (
                <p className="text-slate-700">
                  Diferença de caixa: {differenceText(row.cashDifferenceCents)}
                </p>
              )}
              {row.notes && <p className="text-sm text-muted">{row.notes}</p>}
            </Link>
          </li>
        );
      })}
      <li className="rounded-lg border-2 border-slate-500 bg-white px-3 py-2">
        <p className="flex items-baseline justify-between gap-3">
          <strong className="text-lg">{MONTH_REPORT_LAYOUT.totalLabel}</strong>
          <span className="money text-lg font-bold">{formatBRL(report.totals.totalCents)}</span>
        </p>
        <p className="text-slate-700">
          {report.totals.salesCount} {report.totals.salesCount === 1 ? 'venda' : 'vendas'} ·{' '}
          {report.totals.itemsCount} {report.totals.itemsCount === 1 ? 'peça' : 'peças'}
        </p>
        <p className="text-slate-700">
          Dinheiro {formatBRL(report.totals.cashCents)} · Débito{' '}
          {formatBRL(report.totals.debitCents)} · Crédito {formatBRL(report.totals.creditCents)} ·
          Pix {formatBRL(report.totals.pixCents)}
        </p>
      </li>
    </ul>
  );
}

function ExportButtons({ report, serverTime }: { report: MonthReport; serverTime: ISODateTime }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);

  async function excel() {
    setBusy(true);
    try {
      const { downloadMonthXlsx } = await import('../export/monthXlsx');
      downloadMonthXlsx(report, serverTime);
      toast.show({ kind: 'success', message: 'Planilha do Excel baixada. Veja em Downloads.' });
    } catch (error) {
      console.error('Could not build the spreadsheet', error);
      toast.show({
        kind: 'error',
        message: 'Não deu para montar a planilha. Tente de novo ou baixe o CSV.',
      });
    } finally {
      setBusy(false);
    }
  }

  function csv() {
    downloadTextFile(
      `${MONTH_REPORT_LAYOUT.fileBase(report.month)}.csv`,
      buildMonthCsv(report),
      CSV_MIME,
    );
    toast.show({ kind: 'success', message: 'Arquivo CSV baixado. Veja em Downloads.' });
  }

  return (
    <div className="no-print mb-3 grid gap-2 sm:grid-cols-3">
      <Button variant="primary" size="lg" disabled={busy} onClick={() => void excel()}>
        Baixar Excel (.xlsx)
      </Button>
      <Button size="lg" onClick={csv}>
        Baixar CSV
      </Button>
      <Button size="lg" onClick={() => window.print()}>
        Imprimir ou salvar em PDF
      </Button>
    </div>
  );
}

/** The month, day by day: what goes to the board. */
export default function MonthPage() {
  const [params, setParams] = useSearchParams();
  const requested = params.get('m');
  const month = isMonthKey(requested) ? requested : monthOfDay(localDayKey(nowIso()));
  const query = useAdminData(`month:${month}`, () => adminApi.month(month));
  const now = query.result.state === 'ready' ? query.result.data.serverTime : nowIso();

  return (
    <div className="report-print">
      <div className="no-print">
        <PageTitle title="Mês">
          <p className="no-print">Relatório dia a dia, para conferir e mandar para a diretoria.</p>
        </PageTitle>
      </div>
      <MonthSwitcher month={month} now={now} onChange={(next) => setParams({ m: next })} />
      <QueryView query={query}>
        {({ report, serverTime }) => {
          const best = report.bestDay;
          const openDays = report.rows.filter((row) => !row.closed);
          return (
            <>
              <h2 className="mb-1 hidden text-xl font-bold print:block">{report.title}</h2>
              <p className="mb-3 hidden text-sm print:block">
                Gerado em {formatDateTime(serverTime)}
              </p>
              <div className="mb-3 grid grid-cols-2 gap-2 md:grid-cols-4">
                <Figure
                  label="Total do mês"
                  value={
                    <span data-testid="month-total">{formatBRL(report.totals.totalCents)}</span>
                  }
                  detail={`${report.totals.salesCount} ${report.totals.salesCount === 1 ? 'venda' : 'vendas'} · ${report.totals.itemsCount} ${report.totals.itemsCount === 1 ? 'peça' : 'peças'}`}
                />
                <Figure
                  label="Média por dia aberto"
                  value={formatBRL(report.averagePerDayCents)}
                  detail={`${report.daysOpen} ${report.daysOpen === 1 ? 'dia' : 'dias'} de bazar`}
                />
                <Figure
                  label="Melhor dia"
                  value={best ? formatBRL(best.totalCents) : '—'}
                  detail={best ? best.date : 'sem vendas'}
                />
                <Figure
                  label="Mês anterior"
                  value={
                    report.previousMonthTotalCents === null
                      ? '—'
                      : formatBRL(report.previousMonthTotalCents)
                  }
                  detail={changeText(report.changeFromPreviousPct)}
                />
              </div>
              {openDays.length > 0 && (
                <div className="no-print mb-3">
                  <Notice>
                    <p data-testid="month-open-days">
                      <strong>
                        {openDays.length === 1
                          ? `O dia ${openDays[0]?.date ?? ''} ainda não foi fechado.`
                          : `${openDays.length} dias ainda não foram fechados: ${openDays.map((row) => row.date.slice(0, 5)).join(', ')}.`}
                      </strong>{' '}
                      Feche antes de mandar o relatório: os valores ainda podem mudar.
                    </p>
                  </Notice>
                </div>
              )}
              <ExportButtons report={report} serverTime={serverTime} />
              {report.rows.length === 0 ? (
                <p className="rounded-lg border border-line bg-white px-4 py-6 text-center text-lg text-slate-700">
                  Nenhum dia de caixa neste mês.
                </p>
              ) : (
                <>
                  <MonthTable report={report} />
                  <MonthCards report={report} />
                </>
              )}
            </>
          );
        }}
      </QueryView>
    </div>
  );
}
