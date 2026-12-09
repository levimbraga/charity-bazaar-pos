import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Link, useBlocker, useNavigate, useParams } from 'react-router';
import { useCart } from '../../app/cartContext';
import { Button } from '../../components/Button';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { EmptyState } from '../../components/EmptyState';
import { LockIcon } from '../../components/icons';
import { MoneyInput } from '../../components/MoneyInput';
import { closeDay, fetchDayStatus, previewDay } from '../../db/repo/closingRepo';
import { releaseHeld } from '../../db/repo/outboxRepo';
import {
  CLOSING_NOTES_MAX,
  MAX_CARD_MACHINES,
  isDayOpen,
} from '@charity-bazaar-pos/domain/cashDay';
import type { DaySummary } from '@charity-bazaar-pos/domain/closing';
import {
  cashDayIdFor,
  dayKeyOfCashDay,
  formatDayKey,
  isCashDayId,
} from '@charity-bazaar-pos/domain/dates';
import { MAX_DRAWER_CENTS, parseBRLDetailed } from '@charity-bazaar-pos/domain/money';
import { OPERATOR_NAME_MAX, OPERATOR_NAME_MIN } from '@charity-bazaar-pos/domain/sales';
import {
  closeBlockers,
  terminalReadiness,
  type ServerCashDay,
  type TerminalStatus,
} from '@charity-bazaar-pos/domain/sync';
import type { CashDayId, Cents, ISODateTime } from '@charity-bazaar-pos/domain/types';
import { useDayIntegrity, useDays, useRegister, useTerminals } from '../../hooks/useRegister';
import { formatBRL, formatTime, nowIso } from '../../lib/format';
import { ApiError, NetworkError } from '../../sync/api';
import { syncEngine } from '../../sync/engine';
import {
  TOTALS_CHANGED,
  describeTerminal,
  joinNames,
  parseMachines,
  parseOptionalAmount,
  seenTotals,
} from './closingText';
import { ChecksPanel, TerminalsTable } from './DayChecks';
import { DaySummaryTable } from './DaySummaryTable';

/** While the screen is open, the picture of the other computers is refreshed this often. */
const STATUS_REFRESH_MS = 5000;

const STEPS = [
  { key: 'terminals', label: 'Computadores' },
  { key: 'cash', label: 'Dinheiro' },
  { key: 'card', label: 'Maquininha e Pix' },
  { key: 'review', label: 'Conferir e fechar' },
] as const;
type Step = (typeof STEPS)[number]['key'];

type Load<T> =
  { state: 'loading' } | { state: 'offline' } | { state: 'failed' } | ({ state: 'ready' } & T);
type StatusLoad = Load<{ terminals: TerminalStatus[]; serverTime: ISODateTime }>;
type PreviewLoad = Load<{ summary: DaySummary }>;

function NothingToClose({ lastClosed }: { lastClosed: ServerCashDay | undefined }) {
  return (
    <EmptyState icon={<LockIcon />} title="Não há caixa aberto para fechar">
      <p className="flex flex-wrap justify-center gap-x-6 gap-y-2">
        <Link to="/" className="text-link">
          Voltar para o caixa
        </Link>
        {lastClosed && (
          <Link to={`/resumo/${lastClosed.id}`} className="text-link">
            Ver o resumo do último dia fechado
          </Link>
        )}
      </p>
    </EmptyState>
  );
}

/** "1 Computadores › 2 Dinheiro › ..." with the current step marked in words, not only colour. */
function StepList({ current }: { current: Step }) {
  const index = STEPS.findIndex((step) => step.key === current);
  return (
    <ol aria-label="Passos do fechamento" className="mb-3 flex flex-wrap gap-x-2 gap-y-1 text-base">
      {STEPS.map((step, position) => {
        const state = position < index ? 'done' : position === index ? 'current' : 'next';
        return (
          <li
            key={step.key}
            aria-current={state === 'current' ? 'step' : undefined}
            className={`flex items-center gap-1.5 rounded-full border px-3 py-1 font-semibold ${
              state === 'current'
                ? 'border-primary bg-primary text-white'
                : state === 'done'
                  ? 'border-success bg-green-50 text-success-strong'
                  : 'border-slate-300 bg-white text-muted'
            }`}
          >
            <span aria-hidden="true">{state === 'done' ? '✓' : position + 1}</span>
            {step.label}
            {state === 'done' && <span className="sr-only"> (feito)</span>}
          </li>
        );
      })}
    </ol>
  );
}

function StepCard({
  title,
  children,
  back,
  next,
}: {
  title: string;
  children: ReactNode;
  back?: ReactNode;
  next: ReactNode;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  // Each step starts at its title, so a keyboard or screen reader user knows the screen changed.
  useEffect(() => {
    if (!document.activeElement || document.activeElement === document.body) {
      heading.current?.focus();
    }
  }, []);
  return (
    <div className="rounded-lg border border-line bg-white p-4">
      <h2 ref={heading} tabIndex={-1} className="mb-2 text-2xl font-bold outline-none">
        {title}
      </h2>
      <div className="space-y-4">{children}</div>
      <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
        <div>{back}</div>
        <div>{next}</div>
      </div>
    </div>
  );
}

function ServerUnreachable({ offline, onRetry }: { offline: boolean; onRetry: () => void }) {
  return (
    <div role="alert" className="rounded-lg border-2 border-amber-600 bg-amber-50 p-3">
      <p className="text-lg font-semibold text-amber-950">
        {offline
          ? 'Sem internet. Fechar o dia precisa de internet, para juntar as vendas de todos os computadores.'
          : 'Não foi possível falar com o servidor agora.'}
      </p>
      <p className="mt-1 text-amber-950">
        As vendas continuam guardadas. Dá para continuar vendendo e fechar depois.
      </p>
      <Button className="mt-2" onClick={onRetry}>
        Tentar de novo
      </Button>
    </div>
  );
}

function CloseWizard({ day, defaultName }: { day: ServerCashDay; defaultName: string }) {
  const navigate = useNavigate();
  const nameId = useId();
  const notesId = useId();
  const acceptId = useId();
  const unusedId = useId();
  const knownTerminals = useTerminals();
  const issues = useDayIntegrity(day.id);

  const [step, setStep] = useState<Step>('terminals');
  const [load, setLoad] = useState<StatusLoad>({ state: 'loading' });
  /** The computers that were behind when the person ticked "fechar mesmo assim". */
  const [acceptedBehind, setAcceptedBehind] = useState<string | null>(null);
  /** The computers without contact on this day that the person said were not used. */
  const [confirmedUnused, setConfirmedUnused] = useState<string | null>(null);

  const [closedBy, setClosedBy] = useState(defaultName);
  const [nameError, setNameError] = useState<string | null>(null);
  const [countedText, setCountedText] = useState('');
  const [countError, setCountError] = useState<string | null>(null);
  const [notCounted, setNotCounted] = useState(false);
  const [recounts, setRecounts] = useState(0);
  /** The count that was already compared with the expected amount, on the last step. */
  const [comparedCount, setComparedCount] = useState<{ cents: Cents | null } | null>(null);

  const [machines, setMachines] = useState<string[]>(['']);
  const [machineError, setMachineError] = useState<{ index: number; message: string } | null>(null);
  const [pixText, setPixText] = useState('');
  const [pixError, setPixError] = useState<string | null>(null);

  const [preview, setPreview] = useState<PreviewLoad>({ state: 'loading' });
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const closed = useRef(false);

  const forgotten = day.id < cashDayIdFor(nowIso());
  const counted = parseBRLDetailed(countedText, MAX_DRAWER_CENTS);

  const refresh = useCallback(async () => {
    try {
      // What this computer still holds goes first, so the server's picture includes it.
      await syncEngine.request();
      const status = await fetchDayStatus(day.id);
      setLoad({ state: 'ready', terminals: status.terminals, serverTime: status.serverTime });
    } catch (error) {
      if (!(error instanceof NetworkError)) console.error('Could not read the day status', error);
      setLoad((current) =>
        current.state === 'ready'
          ? current
          : { state: error instanceof NetworkError ? 'offline' : 'failed' },
      );
    }
  }, [day.id]);

  useEffect(() => {
    // The person left the sale screen: "Desfazer" is gone, so nothing needs to be held back.
    void releaseHeld().then(refresh);
    const id = setInterval(() => void refresh(), STATUS_REFRESH_MS);
    return () => clearInterval(id);
  }, [refresh]);

  const terminals = load.state === 'ready' ? load.terminals : [];
  const now = load.state === 'ready' ? load.serverTime : nowIso();
  const behind = closeBlockers(terminals, now);
  const behindNames = joinNames(behind.map((status) => status.name));
  const behindKey = behind.map((status) => status.terminalId).join(',');
  const absent = terminals.filter((status) => terminalReadiness(status, now) === 'absent');
  const absentNames = joinNames(absent.map((status) => status.name));
  const absentKey = absent.map((status) => status.terminalId).join(',');
  const acceptedLate = behind.length > 0 && acceptedBehind === behindKey;
  const acceptedUnused = absent.length > 0 && confirmedUnused === absentKey;
  const accepted = (behind.length === 0 || acceptedLate) && (absent.length === 0 || acceptedUnused);

  // What was counted and typed here is lost when the person leaves: ask first.
  const typed =
    countedText.trim() !== '' ||
    pixText.trim() !== '' ||
    notes.trim() !== '' ||
    machines.some((text) => text.trim() !== '');
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      typed && !closed.current && currentLocation.pathname !== nextLocation.pathname,
  );

  const counts = useCallback(() => {
    const parsedMachines = parseMachines(machines);
    const pix = parseOptionalAmount(pixText);
    return {
      countedCashCents: notCounted || !counted.ok ? null : counted.cents,
      cardMachineTotals: parsedMachines.ok ? parsedMachines.totals : [],
      pixCheckedCents: pix.ok ? pix.cents : null,
    };
  }, [machines, pixText, notCounted, counted]);

  const loadPreview = useCallback(async () => {
    setPreview({ state: 'loading' });
    try {
      await syncEngine.request();
      const values = counts();
      const result = await previewDay(day.id, values);
      setComparedCount({ cents: values.countedCashCents });
      setPreview({ state: 'ready', summary: result.summary });
      setLoad({ state: 'ready', terminals: result.terminals, serverTime: result.serverTime });
    } catch (error) {
      if (!(error instanceof NetworkError)) console.error('Could not preview the closing', error);
      setPreview({ state: error instanceof NetworkError ? 'offline' : 'failed' });
    }
  }, [day.id, counts]);

  function leaveCashStep() {
    const nameOk = closedBy.trim().length >= OPERATOR_NAME_MIN;
    setNameError(nameOk ? null : 'Escreva o seu nome (pelo menos 2 letras).');
    const countOk = notCounted || counted.ok;
    setCountError(
      countOk
        ? null
        : !counted.ok && counted.reason === 'too_large'
          ? 'O valor máximo é R$ 99.999,99.'
          : 'Conte o dinheiro da gaveta e digite o valor. Se não tiver nada, digite 0.',
    );
    if (!nameOk || !countOk) return;
    // Another value after the difference was on the screen is a recount, however the person got here.
    const cents = notCounted || !counted.ok ? null : counted.cents;
    if (comparedCount && comparedCount.cents !== cents) {
      setRecounts((current) => current + 1);
      setComparedCount(null);
    }
    setStep('card');
  }

  function leaveCardStep() {
    const parsedMachines = parseMachines(machines);
    setMachineError(parsedMachines.ok ? null : parsedMachines);
    const pix = parseOptionalAmount(pixText);
    setPixError(pix.ok ? null : pix.message);
    if (!parsedMachines.ok || !pix.ok) return;
    setStep('review');
    void loadPreview();
  }

  function recount() {
    setRecounts((current) => current + 1);
    setComparedCount(null);
    setCountedText('');
    setCountError(null);
    setStep('cash');
  }

  async function close() {
    if (busy || preview.state !== 'ready') return;
    setBusy(true);
    try {
      await closeDay(
        day.id,
        {
          ...counts(),
          closingNotes: notes,
          closedBy: closedBy.trim(),
          recounts,
          force: behind.length > 0,
          seen: seenTotals(preview.summary),
        },
        { onRetry: () => setRetrying(true) },
      );
      closed.current = true;
      void syncEngine.request();
      await navigate(`/resumo/${day.id}`);
    } catch (error) {
      console.error('Could not close the cash day', error);
      setConfirming(false);
      setBusy(false);
      setRetrying(false);
      if (error instanceof ApiError && error.code === 'already_closed') {
        closed.current = true;
        await navigate(`/resumo/${day.id}`);
      } else if (error instanceof ApiError && error.code === 'totals_changed') {
        setFormError(TOTALS_CHANGED);
        void loadPreview();
      } else if (error instanceof ApiError && error.code === 'terminals_pending') {
        setFormError(
          'Outro computador ainda tem vendas para enviar. Volte ao primeiro passo, confira a lista e tente de novo.',
        );
        void refresh();
      } else if (error instanceof NetworkError) {
        setFormError('Sem internet: o dia não foi fechado. Confira a conexão e tente de novo.');
      } else {
        setFormError(
          'Não foi possível fechar o dia. Tente de novo. Se continuar, chame a responsável.',
        );
      }
    }
  }

  const label = formatDayKey(dayKeyOfCashDay(day.id));
  const nameOf = (terminalId: string, code: string) =>
    terminals.find((terminal) => terminal.terminalId === terminalId)?.name ??
    knownTerminals?.find((terminal) => terminal.id === terminalId)?.name ??
    `Caixa ${code}`;
  const backTo = (target: Step) => <Button onClick={() => setStep(target)}>Voltar</Button>;

  return (
    <section className="mx-auto w-full max-w-4xl p-4">
      <h1 className="text-3xl font-bold">{forgotten ? `Fechar o dia ${label}` : 'Fechar o dia'}</h1>
      <p className="mb-2 text-muted">
        Aberto por {day.openedBy} às {formatTime(day.openedAt)}. Fecha o caixa de{' '}
        <strong>todos os computadores</strong> de uma vez.
      </p>
      <StepList current={step} />

      {step === 'terminals' && (
        <StepCard
          key="terminals"
          title="1. Os computadores enviaram tudo?"
          next={
            <Button
              variant="primary"
              size="lg"
              disabled={load.state !== 'ready' || !accepted}
              onClick={() => setStep('cash')}
            >
              Continuar
            </Button>
          }
        >
          <p className="text-lg">
            <strong>Avise os outros caixas:</strong> terminem a venda da tela e parem de vender
            antes de contar o dinheiro.
          </p>
          {load.state === 'loading' && <p className="text-lg text-muted">Consultando…</p>}
          {(load.state === 'offline' || load.state === 'failed') && (
            <ServerUnreachable offline={load.state === 'offline'} onRetry={() => void refresh()} />
          )}
          {load.state === 'ready' && (
            <ul className="space-y-1 text-xl" data-testid="terminal-status">
              {terminals.length === 0 && <li className="text-muted">Nenhuma venda neste dia.</li>}
              {terminals.map((status) => {
                const { ok, text } = describeTerminal(status, now);
                return (
                  <li key={status.terminalId} className={ok ? '' : 'font-semibold text-amber-900'}>
                    <span aria-hidden="true">{ok ? '✓ ' : '⚠ '}</span>
                    {status.name} ({status.shortCode}): {text}
                  </li>
                );
              })}
            </ul>
          )}
          {load.state === 'ready' && behind.length > 0 && (
            <div className="rounded-lg border-2 border-amber-600 bg-amber-50 p-3 text-amber-950">
              <p className="text-lg">
                O melhor é esperar: a lista se atualiza sozinha. Se {behindNames}{' '}
                {behind.length === 1
                  ? 'foi desligado ou está sem internet'
                  : 'foram desligados ou estão sem internet'}
                , dá para fechar assim mesmo.
              </p>
              <label htmlFor={acceptId} className="mt-2 flex min-h-12 items-center gap-3 text-lg">
                <input
                  id={acceptId}
                  type="checkbox"
                  className="size-6 shrink-0"
                  checked={acceptedLate}
                  onChange={(event) => setAcceptedBehind(event.target.checked ? behindKey : null)}
                />
                <span>
                  <strong>Fechar mesmo assim.</strong> As vendas pendentes de {behindNames} vão
                  entrar como “após o fechamento”.
                </span>
              </label>
            </div>
          )}
          {load.state === 'ready' && absent.length > 0 && (
            <div
              className="rounded-lg border-2 border-amber-600 bg-amber-50 p-3 text-amber-950"
              data-testid="absent-terminals"
            >
              <p className="text-lg">
                {absentNames} {absent.length === 1 ? 'não fez contato' : 'não fizeram contato'}{' '}
                desde que o dia foi aberto. Se alguém vendeu{' '}
                {absent.length === 1 ? 'nele' : 'neles'}, ligue{' '}
                {absent.length === 1 ? 'o computador' : 'os computadores'} na internet e espere as
                vendas chegarem.
              </p>
              <label htmlFor={unusedId} className="mt-2 flex min-h-12 items-center gap-3 text-lg">
                <input
                  id={unusedId}
                  type="checkbox"
                  className="size-6 shrink-0"
                  checked={acceptedUnused}
                  onChange={(event) => setConfirmedUnused(event.target.checked ? absentKey : null)}
                />
                <strong>
                  Ninguém vendeu em {absentNames} {forgotten ? 'nesse dia' : 'hoje'}.
                </strong>
              </label>
            </div>
          )}
          {day.openingConflicts.length > 0 && (
            <div
              className="rounded-lg border-2 border-amber-600 bg-amber-50 p-3 text-lg text-amber-950"
              data-testid="opening-conflict"
            >
              <p className="font-semibold">
                O dia foi aberto em mais de um computador ao mesmo tempo. Confira o fundo de troco.
              </p>
              <p>
                Vale o primeiro que chegou: <strong>{formatBRL(day.openingFloatCents)}</strong>, por{' '}
                {day.openedBy}.{' '}
                {day.openingConflicts
                  .map(
                    (conflict) =>
                      `${nameOf(conflict.terminalId, conflict.terminalCode)} informou ${formatBRL(conflict.openingFloatCents)} (${conflict.openedBy}).`,
                  )
                  .join(' ')}{' '}
                Se o valor certo for outro, escreva nas observações do último passo.
              </p>
            </div>
          )}
          {issues && issues.length > 0 && (
            <p
              role="alert"
              className="rounded-lg border-2 border-amber-600 bg-amber-50 px-4 py-3 text-lg text-amber-950"
            >
              <strong>Atenção:</strong> {issues.length === 1 ? 'há uma venda' : 'há vendas'} com
              valores que não fecham. Anote e avise a responsável. O dia pode ser fechado mesmo
              assim.
            </p>
          )}
        </StepCard>
      )}

      {step === 'cash' && (
        <StepCard
          key="cash"
          title="2. Conte o dinheiro da gaveta"
          back={backTo('terminals')}
          next={
            <Button variant="primary" size="lg" onClick={leaveCashStep}>
              Continuar
            </Button>
          }
        >
          {recounts > 0 && (
            <p className="rounded-lg border-2 border-amber-600 bg-amber-50 px-3 py-2 text-lg text-amber-950">
              Conte de novo, com calma, nota por nota. (Recontagem {recounts}.)
            </p>
          )}
          <div className="max-w-md">
            <label htmlFor={nameId} className="mb-1 block font-semibold">
              Quem está fechando
            </label>
            <input
              id={nameId}
              type="text"
              value={closedBy}
              maxLength={OPERATOR_NAME_MAX}
              autoComplete="off"
              aria-invalid={nameError ? true : undefined}
              onChange={(event) => {
                setClosedBy(event.target.value);
                setNameError(null);
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter') leaveCashStep();
              }}
              className={`min-h-12 w-full rounded-lg border-2 px-3 text-xl ${nameError ? 'border-danger' : 'border-slate-400'}`}
            />
            {nameError && (
              <p role="alert" className="mt-1 font-semibold text-danger">
                {nameError}
              </p>
            )}
          </div>
          <div className="max-w-md">
            <MoneyInput
              label="Quanto dinheiro tem na gaveta agora? (conte tudo, inclusive o fundo de troco)"
              value={countedText}
              onChange={(text) => {
                setCountedText(text);
                setCountError(null);
              }}
              error={countError}
              hint="Conte antes de saber o total: o sistema só mostra o esperado e a diferença depois."
              size="lg"
              disabled={notCounted}
              autoFocus={closedBy.trim() !== ''}
              onKeyDown={(event) => {
                if (event.key === 'Enter') leaveCashStep();
              }}
            />
          </div>
          {forgotten && (
            <label className="flex min-h-12 items-center gap-3 text-lg">
              <input
                type="checkbox"
                className="size-6"
                checked={notCounted}
                onChange={(event) => {
                  setNotCounted(event.target.checked);
                  setCountError(null);
                }}
              />
              Não dá mais para contar (o dinheiro desse dia já foi guardado)
            </label>
          )}
        </StepCard>
      )}

      {step === 'card' && (
        <StepCard
          key="card"
          title="3. Maquininha e Pix"
          back={backTo('cash')}
          next={
            <Button variant="primary" size="lg" onClick={leaveCardStep}>
              Conferir
            </Button>
          }
        >
          <p className="text-lg text-slate-700">
            Tire o relatório do dia na maquininha e digite o total de{' '}
            <strong>débito + crédito</strong>. Se não deu para conferir, deixe em branco.
          </p>
          <div className="max-w-md space-y-3">
            {machines.map((text, index) => (
              <div key={index} className="flex items-end gap-2">
                <div className="min-w-0 flex-1">
                  <MoneyInput
                    label={
                      index === 0
                        ? 'Total de cartão na maquininha'
                        : `Total de cartão na maquininha ${index + 1}`
                    }
                    value={text}
                    onChange={(next) => {
                      setMachines((current) =>
                        current.map((value, position) => (position === index ? next : value)),
                      );
                      setMachineError(null);
                    }}
                    error={machineError?.index === index ? machineError.message : null}
                    autoFocus={index === 0 || index === machines.length - 1}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') leaveCardStep();
                    }}
                  />
                </div>
                {index > 0 && (
                  <Button
                    aria-label={`Tirar a maquininha ${index + 1}`}
                    onClick={() => {
                      setMachines((current) => current.filter((_, position) => position !== index));
                      setMachineError(null);
                    }}
                  >
                    Tirar
                  </Button>
                )}
              </div>
            ))}
            {machines.length < MAX_CARD_MACHINES && (
              <Button onClick={() => setMachines((current) => [...current, ''])}>
                + outra maquininha
              </Button>
            )}
          </div>
          <div className="max-w-md">
            <MoneyInput
              label="Total de Pix conferido no celular ou extrato (opcional)"
              value={pixText}
              onChange={(next) => {
                setPixText(next);
                setPixError(null);
              }}
              error={pixError}
              hint={`Some os Pix recebidos ${forgotten ? 'nesse dia' : 'hoje'}. Se não conferiu, deixe em branco.`}
              onKeyDown={(event) => {
                if (event.key === 'Enter') leaveCardStep();
              }}
            />
          </div>
        </StepCard>
      )}

      {step === 'review' && (
        <StepCard
          key="review"
          title="4. Conferência"
          back={backTo('card')}
          next={
            <Button
              variant="primary"
              size="xl"
              disabled={preview.state !== 'ready'}
              onClick={() => {
                setFormError(null);
                setConfirming(true);
              }}
            >
              Fechar o dia
            </Button>
          }
        >
          {preview.state === 'loading' && <p className="text-lg text-muted">Somando as vendas…</p>}
          {(preview.state === 'offline' || preview.state === 'failed') && (
            <ServerUnreachable
              offline={preview.state === 'offline'}
              onRetry={() => void loadPreview()}
            />
          )}
          {preview.state === 'ready' && (
            <>
              <ChecksPanel summary={preview.summary} />
              {preview.summary.cash.level !== null && preview.summary.cash.level !== 'ok' && (
                <Button onClick={recount}>Contar o dinheiro de novo</Button>
              )}
              <details className="rounded-lg border border-line p-3" open>
                <summary className="cursor-pointer text-lg font-bold">Totais do dia</summary>
                <div className="mt-2">
                  <DaySummaryTable summary={preview.summary} showExpected={false} />
                </div>
              </details>
              <div>
                <h3 className="mb-1 text-lg font-bold">Por computador</h3>
                <TerminalsTable summary={preview.summary} nameOf={nameOf} />
              </div>
              {behind.length > 0 && (
                <p className="rounded-lg border-2 border-amber-600 bg-amber-50 px-3 py-2 text-lg text-amber-950">
                  <span aria-hidden="true">⚠ </span>
                  {behindNames} {behind.length === 1 ? 'ainda não enviou' : 'ainda não enviaram'}{' '}
                  tudo. O que chegar depois entra no dia, marcado como “após o fechamento”.
                </p>
              )}
              <div>
                <label htmlFor={notesId} className="mb-1 block font-semibold">
                  Observações (opcional)
                </label>
                <textarea
                  id={notesId}
                  rows={2}
                  maxLength={CLOSING_NOTES_MAX}
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                  className="w-full rounded-lg border-2 border-slate-400 px-3 py-2 text-lg focus:border-primary"
                />
              </div>
            </>
          )}
          {formError && (
            <p role="alert" className="font-semibold text-danger">
              {formError}
            </p>
          )}
        </StepCard>
      )}

      {confirming && (
        <ConfirmDialog
          title={behind.length > 0 ? 'Fechar mesmo com computador pendente?' : 'Fechar o dia?'}
          confirmLabel={
            retrying
              ? 'Tentando de novo…'
              : busy
                ? 'Fechando…'
                : behind.length > 0
                  ? 'Fechar assim mesmo'
                  : 'Fechar o dia'
          }
          danger={behind.length > 0}
          busy={busy}
          onConfirm={() => void close()}
          onCancel={() => setConfirming(false)}
        >
          {behind.length > 0 && (
            <p className="mb-2 font-semibold text-amber-950">
              {behindNames}{' '}
              {behind.length === 1 ? 'ainda não está em dia' : 'ainda não estão em dia'}. As vendas
              que chegarem depois entram no dia, marcadas como “após o fechamento”.
            </p>
          )}
          <p>
            Depois de fechado, o dia não reabre e ninguém mais cancela venda dele. Vale para todos
            os computadores.
          </p>
        </ConfirmDialog>
      )}

      {blocker.state === 'blocked' && (
        <ConfirmDialog
          title="Sair do fechamento?"
          confirmLabel="Sair"
          cancelLabel="Continuar o fechamento"
          onConfirm={() => blocker.proceed()}
          onCancel={() => blocker.reset()}
        >
          <p>O dia continua aberto, e o que você digitou aqui será perdido.</p>
        </ConfirmDialog>
      )}
    </section>
  );
}

/** Closes a cash day for every computer. `/fechar` is the current day; `/fechar/:dayId` a day left open. */
export default function FecharCaixaPage() {
  const params = useParams();
  const register = useRegister();
  const days = useDays();
  const { ready, cart } = useCart();

  if (!register || !days || !ready) return null;
  const { state } = register;
  const requested: CashDayId | null = isCashDayId(params.dayId) ? params.dayId : null;
  const currentId = state.kind === 'selling' || state.kind === 'needs-join' ? state.day.id : null;
  // Without a day in the address and without a current one: the oldest day that was left open.
  const oldestOpen = [...days].reverse().find(isDayOpen);
  const day = days.find((item) => item.id === (requested ?? currentId ?? oldestOpen?.id));
  const lastClosed = days.find((item) => !isDayOpen(item));

  if (!day || !isDayOpen(day)) {
    if (day && requested) {
      return (
        <EmptyState icon={<LockIcon />} title="Este dia já foi fechado">
          <Link to={`/resumo/${day.id}`} className="text-link">
            Ver o resumo do dia
          </Link>
        </EmptyState>
      );
    }
    return <NothingToClose lastClosed={lastClosed} />;
  }

  const sellingHere = state.kind === 'selling' && state.day.id === day.id;
  if (sellingHere && cart.lines.length > 0) {
    return (
      <section className="flex flex-1 items-center justify-center p-6">
        <div className="w-full max-w-xl rounded-lg border-2 border-amber-600 bg-amber-50 p-6 text-center">
          <h1 className="text-2xl font-bold text-amber-950">
            Termine ou limpe a venda em andamento antes de fechar o dia.
          </h1>
          <Link
            to="/"
            className="mt-5 inline-flex min-h-14 items-center justify-center rounded-lg bg-primary px-6 text-xl font-bold text-white hover:bg-primary-strong"
          >
            Voltar para a venda
          </Link>
        </div>
      </section>
    );
  }

  return (
    <CloseWizard
      key={day.id}
      day={day}
      defaultName={state.kind === 'selling' ? state.operator.name : ''}
    />
  );
}
