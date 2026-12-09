// Pieces used by more than one screen of the panel.
import type { DaySummary } from '@charity-bazaar-pos/domain/closing';
import {
  dayKeyOfCashDay,
  formatDayKey,
  formatMonth,
  localDayKey,
  monthOfDay,
  nextMonth,
  previousMonth,
  weekdayName,
  type MonthKey,
} from '@charity-bazaar-pos/domain/dates';
import type { TerminalStatus } from '@charity-bazaar-pos/domain/sync';
import type { ISODateTime } from '@charity-bazaar-pos/domain/types';
import { Link } from 'react-router';
import { describeTerminal } from '../features/sessao/closingText';
import { TerminalsTable } from '../features/sessao/DayChecks';
import { PAYMENT_LABEL, formatBRL } from '../lib/format';
import type { DayWithSummary } from './adminApi';
import { salesAndPieces } from './adminText';
import { Notice } from './ui';

const arrowClass =
  'inline-flex size-12 items-center justify-center rounded-lg border border-slate-400 bg-white text-2xl font-bold hover:bg-slate-100 disabled:border-slate-300 disabled:bg-slate-200 disabled:text-slate-500';

/** "‹ dezembro de 2026 ›". Never goes past the current month. */
export function MonthSwitcher({
  month,
  now,
  onChange,
}: {
  month: MonthKey;
  now: ISODateTime;
  onChange: (month: MonthKey) => void;
}) {
  const current = monthOfDay(localDayKey(now));
  return (
    <div className="no-print mb-3 flex items-center gap-2">
      <button
        type="button"
        aria-label="Mês anterior"
        className={arrowClass}
        onClick={() => onChange(previousMonth(month))}
      >
        <span aria-hidden="true">‹</span>
      </button>
      <p
        aria-live="polite"
        className="min-w-0 flex-1 text-center text-xl font-bold first-letter:uppercase"
      >
        {formatMonth(month)}
      </p>
      <button
        type="button"
        aria-label="Próximo mês"
        className={arrowClass}
        disabled={month >= current}
        onClick={() => onChange(nextMonth(month))}
      >
        <span aria-hidden="true">›</span>
      </button>
    </div>
  );
}

/** Days before today that nobody closed: they need a decision. */
export function ForgottenDays({ days }: { days: readonly DayWithSummary[] }) {
  if (days.length === 0) return null;
  return (
    <div className="mb-3 space-y-2">
      {days.map(({ day, summary }) => {
        const key = dayKeyOfCashDay(day.id);
        return (
          <Notice key={day.id}>
            <p className="text-lg">
              <strong>
                O dia {formatDayKey(key)} ({weekdayName(key)}) ficou aberto.
              </strong>{' '}
              {salesAndPieces(summary)}, {formatBRL(summary.grossCents)}.
            </p>
            <Link
              to={`/dias/${day.id}`}
              className="inline-flex min-h-11 items-center font-semibold text-primary underline"
            >
              Ver e fechar esse dia
            </Link>
          </Notice>
        );
      })}
    </div>
  );
}

/** How each computer stands with the server: "✓ Caixa 1 (A): em dia · agora". */
export function TerminalStatusList({
  terminals,
  now,
}: {
  terminals: readonly TerminalStatus[];
  now: ISODateTime;
}) {
  if (terminals.length === 0) {
    return <p className="text-muted">Nenhum computador ligado ao bazar ainda.</p>;
  }
  return (
    <ul className="space-y-1" data-testid="terminal-status">
      {terminals.map((status) => {
        const line = describeTerminal(status, now);
        return (
          <li key={status.terminalId} className="flex gap-2 text-lg">
            <span aria-hidden="true" className={line.ok ? 'text-success-strong' : 'text-amber-700'}>
              {line.ok ? '✓' : '⚠'}
            </span>
            <span>
              <strong>
                {status.name} ({status.shortCode}):
              </strong>{' '}
              {line.text}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

const METHODS = ['cash', 'debit', 'credit', 'pix'] as const;

/**
 * What each computer sold. A wide table does not fit a phone, so there it is
 * one card per computer; from a tablet up, the same table of the day summary.
 */
export function TerminalsBreakdown({
  summary,
  nameOf,
}: {
  summary: DaySummary;
  nameOf: (terminalId: string, code: string) => string;
}) {
  if (summary.byTerminal.length === 0) {
    return <p className="text-muted">Nenhum computador vendeu neste dia.</p>;
  }
  return (
    <>
      <ul className="space-y-2 md:hidden print:hidden" data-testid="by-terminal-cards">
        {summary.byTerminal.map((terminal) => {
          const used = METHODS.filter((method) => terminal.byMethod[method] > 0);
          return (
            <li key={terminal.terminalId} className="rounded-lg border border-line px-3 py-2">
              <p className="flex items-baseline justify-between gap-3">
                <strong className="text-lg">
                  {nameOf(terminal.terminalId, terminal.terminalCode)} ({terminal.terminalCode})
                </strong>
                <span className="money text-lg font-bold">{formatBRL(terminal.grossCents)}</span>
              </p>
              <p className="text-slate-700">{salesAndPieces(terminal)}</p>
              {used.length > 0 && (
                <p className="text-slate-700">
                  {used
                    .map(
                      (method) =>
                        `${PAYMENT_LABEL[method]} ${formatBRL(terminal.byMethod[method])}`,
                    )
                    .join(' · ')}
                </p>
              )}
              {(terminal.cancelledCount > 0 ||
                terminal.withdrawalsCents > 0 ||
                terminal.depositsCents > 0) && (
                <p className="text-slate-700">
                  {[
                    terminal.cancelledCount > 0 &&
                      `${terminal.cancelledCount} ${terminal.cancelledCount === 1 ? 'cancelada' : 'canceladas'}`,
                    terminal.withdrawalsCents > 0 &&
                      `Sangrias ${formatBRL(terminal.withdrawalsCents)}`,
                    terminal.depositsCents > 0 && `Reforços ${formatBRL(terminal.depositsCents)}`,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              )}
            </li>
          );
        })}
      </ul>
      <div className="hidden md:block print:block">
        <TerminalsTable summary={summary} nameOf={nameOf} />
      </div>
    </>
  );
}
