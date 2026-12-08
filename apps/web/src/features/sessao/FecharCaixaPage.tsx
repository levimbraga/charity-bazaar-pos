import { useCallback, useEffect, useId, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useCart } from '../../app/cartContext';
import { Button } from '../../components/Button';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { EmptyState } from '../../components/EmptyState';
import { LockIcon } from '../../components/icons';
import { MoneyInput } from '../../components/MoneyInput';
import { closeDay, fetchDayStatus } from '../../db/repo/closingRepo';
import { CLOSING_NOTES_MAX, isDayOpen } from '@caixa/domain/cashDay';
import { cashDayIdFor, dayKeyOfCashDay, formatDayKey, isCashDayId } from '@caixa/domain/dates';
import { MAX_DRAWER_CENTS, parseBRLDetailed } from '@caixa/domain/money';
import { OPERATOR_NAME_MAX, OPERATOR_NAME_MIN } from '@caixa/domain/sales';
import {
  terminalReadiness,
  type DayStatusResponse,
  type ServerCashDay,
  type TerminalStatus,
} from '@caixa/domain/sync';
import type { CashDayId } from '@caixa/domain/types';
import { useDayIntegrity, useDayView, useDays, useRegister } from '../../hooks/useRegister';
import { formatTime, nowIso } from '../../lib/format';
import { ApiError, NetworkError } from '../../sync/api';
import { syncEngine } from '../../sync/engine';

/** While the screen is open, the picture of the other computers is refreshed this often. */
const STATUS_REFRESH_MS = 5000;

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

function describeTerminal(status: TerminalStatus, now: string): { ok: boolean; text: string } {
  const readiness = terminalReadiness(status, now);
  if (readiness === 'ready') return { ok: true, text: 'em dia' };
  if (readiness === 'pending') {
    return {
      ok: false,
      text:
        status.pendingCount === 1
          ? 'ainda tem 1 registro para enviar'
          : `ainda tem ${status.pendingCount} registros para enviar`,
    };
  }
  return {
    ok: false,
    text: status.lastSeenAt
      ? `sem contato desde ${formatTime(status.lastSeenAt)} (pode ter vendas que ainda não chegaram)`
      : 'ainda não fez contato',
  };
}

type StatusLoad =
  | { state: 'loading' }
  | { state: 'offline' }
  | { state: 'failed' }
  | { state: 'ready'; status: DayStatusResponse };

function CloseForm({ day, defaultName }: { day: ServerCashDay; defaultName: string }) {
  const navigate = useNavigate();
  const notesId = useId();
  const nameId = useId();
  const view = useDayView(day.id);
  const issues = useDayIntegrity(day.id);
  const [load, setLoad] = useState<StatusLoad>({ state: 'loading' });
  const [closedBy, setClosedBy] = useState(defaultName);
  const [countedText, setCountedText] = useState('');
  const [notCounted, setNotCounted] = useState(false);
  const [notes, setNotes] = useState('');
  const [countError, setCountError] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const forgotten = day.id < cashDayIdFor(nowIso());

  const refresh = useCallback(async () => {
    try {
      // What this computer still holds goes first, so the server's picture includes it.
      await syncEngine.request();
      const status = await fetchDayStatus(day.id);
      setLoad({ state: 'ready', status });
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
    void refresh();
    const id = setInterval(() => void refresh(), STATUS_REFRESH_MS);
    return () => clearInterval(id);
  }, [refresh]);

  const counted = parseBRLDetailed(countedText, MAX_DRAWER_CENTS);
  const terminals = load.state === 'ready' ? load.status.terminals : [];
  const now = load.state === 'ready' ? load.status.serverTime : nowIso();
  const behind = terminals.filter((status) => !describeTerminal(status, now).ok);

  function askToClose() {
    setFormError(null);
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
    if (nameOk && countOk) setConfirming(true);
  }

  async function close() {
    if (busy) return;
    setBusy(true);
    try {
      await closeDay(day.id, {
        countedCashCents: notCounted || !counted.ok ? null : counted.cents,
        cardMachineTotals: [],
        pixCheckedCents: null,
        closingNotes: notes,
        closedBy: closedBy.trim(),
        recounts: 0,
        force: behind.length > 0,
      });
      void syncEngine.request();
      await navigate(`/resumo/${day.id}`);
    } catch (error) {
      console.error('Could not close the cash day', error);
      setConfirming(false);
      setBusy(false);
      if (error instanceof ApiError && error.code === 'already_closed') {
        await navigate(`/resumo/${day.id}`);
      } else if (error instanceof ApiError && error.code === 'terminals_pending') {
        setFormError(
          'Outro computador ainda tem vendas para enviar. Confira a lista e tente de novo.',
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

  if (!view) return null;
  const label = formatDayKey(dayKeyOfCashDay(day.id));

  return (
    <section className="mx-auto w-full max-w-5xl p-4">
      <h1 className="text-3xl font-bold">{forgotten ? `Fechar o dia ${label}` : 'Fechar o dia'}</h1>
      <p className="mb-3 text-muted">
        Aberto por {day.openedBy} às {formatTime(day.openedAt)}. Fecha o caixa de{' '}
        <strong>todos os computadores</strong> de uma vez.
      </p>

      {issues && issues.length > 0 && (
        <p
          role="alert"
          className="mb-3 rounded-lg border-2 border-amber-600 bg-amber-50 px-4 py-3 text-lg text-amber-950"
        >
          <strong>Atenção:</strong> {issues.length === 1 ? 'há uma venda' : 'há vendas'} com valores
          que não fecham. Anote e avise a responsável. O dia pode ser fechado mesmo assim.
        </p>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-lg border border-line bg-white p-4">
          <h2 className="mb-2 text-xl font-bold">Os computadores</h2>
          {load.state === 'loading' && <p className="text-lg text-muted">Consultando…</p>}
          {(load.state === 'offline' || load.state === 'failed') && (
            <div role="alert" className="rounded-lg border-2 border-amber-600 bg-amber-50 p-3">
              <p className="text-lg font-semibold text-amber-950">
                {load.state === 'offline'
                  ? 'Sem internet. Fechar o dia precisa de internet, para juntar as vendas de todos os computadores.'
                  : 'Não foi possível falar com o servidor agora.'}
              </p>
              <p className="mt-1 text-amber-950">
                As vendas continuam guardadas. Dá para continuar vendendo e fechar depois.
              </p>
              <Button className="mt-2" onClick={() => void refresh()}>
                Tentar de novo
              </Button>
            </div>
          )}
          {load.state === 'ready' && (
            <ul className="space-y-1 text-lg" data-testid="terminal-status">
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
            <p className="mt-2 text-amber-950">
              O ideal é esperar todos ficarem em dia. Se um computador foi desligado, dá para fechar
              assim mesmo: o que ele enviar depois entra no dia, destacado.
            </p>
          )}
        </div>

        <div className="space-y-4 rounded-lg border border-line bg-white p-4">
          <div>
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
              className={`min-h-12 w-full rounded-lg border-2 px-3 text-xl ${nameError ? 'border-danger' : 'border-slate-400'}`}
            />
            {nameError && (
              <p role="alert" className="mt-1 font-semibold text-danger">
                {nameError}
              </p>
            )}
          </div>
          <MoneyInput
            label="Quanto dinheiro tem na gaveta agora? (conte tudo, inclusive o fundo de troco)"
            value={countedText}
            onChange={(text) => {
              setCountedText(text);
              setCountError(null);
            }}
            error={countError}
            hint="Conte antes de olhar qualquer total: o sistema só mostra a diferença depois."
            size="lg"
            disabled={notCounted}
            autoFocus={defaultName !== ''}
          />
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
          {formError && (
            <p role="alert" className="font-semibold text-danger">
              {formError}
            </p>
          )}
          <Button
            variant="primary"
            size="xl"
            className="w-full"
            disabled={load.state !== 'ready'}
            onClick={askToClose}
          >
            Fechar o dia
          </Button>
        </div>
      </div>

      {confirming && (
        <ConfirmDialog
          title={behind.length > 0 ? 'Fechar mesmo com computador pendente?' : 'Fechar o dia?'}
          confirmLabel={
            busy ? 'Fechando…' : behind.length > 0 ? 'Fechar assim mesmo' : 'Fechar o dia'
          }
          danger={behind.length > 0}
          busy={busy}
          onConfirm={() => void close()}
          onCancel={() => setConfirming(false)}
        >
          {behind.length > 0 && (
            <p className="mb-2 font-semibold text-amber-950">
              {behind.map((status) => status.name).join(', ')}{' '}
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
    <CloseForm
      key={day.id}
      day={day}
      defaultName={state.kind === 'selling' ? state.operator.name : ''}
    />
  );
}
