import { useEffect, useId, useState, type FormEvent, type ReactNode } from 'react';
import { Navigate, useNavigate } from 'react-router';
import { Button } from '../../components/Button';
import { MoneyInput } from '../../components/MoneyInput';
import { useToast } from '../../components/toastContext';
import { getDay, joinDay, openDay } from '../../db/repo/cashDaysRepo';
import { getOperator, type RegisterState } from '../../db/repo/terminalRepo';
import {
  cashDayIdFor,
  dayKeyOfCashDay,
  formatDayKey,
  weekdayName,
} from '@charity-bazaar-pos/domain/dates';
import { SessionAlreadyOpenError } from '@charity-bazaar-pos/domain/errors';
import { MAX_DRAWER_CENTS, parseBRLDetailed } from '@charity-bazaar-pos/domain/money';
import { OPERATOR_NAME_MAX, OPERATOR_NAME_MIN } from '@charity-bazaar-pos/domain/sales';
import { useOnline } from '../../hooks/useOnline';
import { useRegister } from '../../hooks/useRegister';
import { errorMessage } from '../../lib/errorMessages';
import { formatBRL, formatTime, nowIso } from '../../lib/format';
import { syncEngine } from '../../sync/engine';

type FormState = Exclude<RegisterState, { kind: 'selling' | 'unpaired' }>;

/** How long "Abrir caixa" waits for the server to say whether another computer already opened the day. */
const CHECK_TIMEOUT_MS = 4000;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const COPY: Record<FormState['kind'], { title: string; action: string }> = {
  'needs-open': { title: 'Abrir caixa', action: 'Abrir caixa' },
  'needs-join': { title: 'Entrar no caixa', action: 'Entrar no caixa' },
  'closed-today': { title: 'Continuar vendendo hoje', action: 'Continuar vendendo' },
};

function Intro({ state }: { state: FormState }): ReactNode {
  if (state.kind === 'needs-join') {
    return (
      <p className="text-lg text-slate-700">
        O caixa de hoje foi aberto por {state.day.openedBy} às {formatTime(state.day.openedAt)}, com{' '}
        {formatBRL(state.day.openingFloatCents)} de fundo de troco. Todos os computadores usam o
        mesmo caixa: é só dizer quem vai atender aqui.
      </p>
    );
  }
  if (state.kind === 'closed-today') {
    return (
      <p className="rounded-lg border-2 border-amber-600 bg-amber-50 px-4 py-3 text-lg text-amber-950">
        O caixa de hoje <strong>já foi fechado</strong>. Se ainda há cliente, dá para continuar: as
        vendas entram no dia de hoje marcadas como “após o fechamento” e aparecem destacadas no
        relatório. Avise a responsável.
      </p>
    );
  }
  if (state.forgotten.length > 0) {
    return (
      <p className="rounded-lg border-2 border-amber-600 bg-amber-50 px-4 py-3 text-lg text-amber-950">
        O caixa do dia{' '}
        {state.forgotten.map((day) => formatDayKey(dayKeyOfCashDay(day.id))).join(', ')} ficou
        aberto. Ele continua pendente até alguém fechar, quando houver internet.
      </p>
    );
  }
  return null;
}

function AbrirCaixaForm({ state, defaultName }: { state: FormState; defaultName: string }) {
  const navigate = useNavigate();
  const toast = useToast();
  const operatorId = useId();
  const [operatorName, setOperatorName] = useState(defaultName);
  const [floatText, setFloatText] = useState('');
  const [nameError, setNameError] = useState<string | null>(null);
  const [floatError, setFloatError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const dateId = useId();
  const online = useOnline();
  const [dateChecked, setDateChecked] = useState(false);
  const [dateError, setDateError] = useState(false);
  /** The server did not answer: nobody but the person can tell whether the date is right. */
  const [noAnswer, setNoAnswer] = useState(false);
  const askDate = !online || noAnswer;
  const today = dayKeyOfCashDay(cashDayIdFor(nowIso()));
  const opening = state.kind === 'needs-open';

  /** False when the date has to be confirmed first. */
  async function open(openingFloatCents: number): Promise<boolean> {
    // Another computer may have opened the day a moment ago: ask the server first, without insisting.
    const asked = performance.now();
    await Promise.race([syncEngine.request(), wait(CHECK_TIMEOUT_MS)]);
    // A day opened with a wrong date does not join the others and is refused later.
    // (Not `getStatus()`: the next round may have started, and "syncing" is not "no internet".)
    if (!syncEngine.workedSince(asked) && !dateChecked) {
      setNoAnswer(true);
      setDateError(true);
      return false;
    }
    try {
      await openDay({ operatorName, openingFloatCents }, nowIso());
    } catch (error) {
      if (!(error instanceof SessionAlreadyOpenError)) throw error;
      const dayId = cashDayIdFor(nowIso());
      const day = await getDay(dayId);
      await joinDay(dayId, operatorName, { late: day?.closedAt != null });
      toast.show({
        kind: 'info',
        message: day
          ? `O caixa de hoje já tinha sido aberto por ${day.openedBy}, com ${formatBRL(day.openingFloatCents)} de fundo de troco. Você entrou nele.`
          : 'O caixa de hoje já tinha sido aberto em outro computador. Você entrou nele.',
        durationMs: 10_000,
      });
    }
    return true;
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setFormError(null);
    const nameOk = operatorName.trim().length >= OPERATOR_NAME_MIN;
    setNameError(nameOk ? null : 'Escreva o seu nome (pelo menos 2 letras).');
    const float = opening
      ? parseBRLDetailed(floatText, MAX_DRAWER_CENTS)
      : ({ ok: true, cents: 0 } as const);
    setFloatError(
      float.ok
        ? null
        : float.reason === 'too_large'
          ? 'O valor máximo é R$ 99.999,99.'
          : 'Digite quanto tem na gaveta. Se não tiver nada, digite 0.',
    );
    const dateOk = !opening || !askDate || dateChecked;
    setDateError(!dateOk);
    if (!nameOk || !float.ok || !dateOk) return;
    setBusy(true);
    try {
      if (state.kind === 'needs-open') {
        if (!(await open(float.cents))) {
          setBusy(false);
          return;
        }
      } else await joinDay(state.day.id, operatorName, { late: state.kind === 'closed-today' });
      await navigate('/');
    } catch (error) {
      console.error('Could not open or join the cash day', error);
      setFormError(errorMessage(error));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(event) => void submit(event)} noValidate className="space-y-5">
      {opening && (
        <p className="text-2xl" data-testid="opening-date">
          Dia: <strong>{formatDayKey(today)}</strong> ({weekdayName(today)})
        </p>
      )}
      <div>
        <label htmlFor={operatorId} className="mb-1 block font-semibold">
          Seu nome
        </label>
        <input
          id={operatorId}
          type="text"
          value={operatorName}
          maxLength={OPERATOR_NAME_MAX}
          autoComplete="off"
          autoFocus
          aria-invalid={nameError ? true : undefined}
          aria-describedby={nameError ? `${operatorId}-error` : undefined}
          onChange={(event) => setOperatorName(event.target.value)}
          className={`min-h-12 w-full rounded-lg border-2 px-3 text-xl ${nameError ? 'border-danger' : 'border-slate-400'}`}
        />
        {nameError && (
          <p id={`${operatorId}-error`} role="alert" className="mt-1 font-semibold text-danger">
            {nameError}
          </p>
        )}
      </div>
      {opening && (
        <MoneyInput
          label="Dinheiro de troco no caixa (fundo de troco)"
          hint="Quanto tem na gaveta agora, antes da primeira venda. Se não tiver nada, digite 0. Vale para todos os computadores."
          value={floatText}
          onChange={(text) => {
            setFloatText(text);
            setFloatError(null);
          }}
          error={floatError}
        />
      )}
      {opening && askDate && (
        <div className="rounded-lg border-2 border-amber-600 bg-amber-50 px-4 py-2 text-lg text-amber-950">
          <p>Sem internet, o sistema não consegue conferir a data deste computador.</p>
          <label htmlFor={dateId} className="flex min-h-12 items-center gap-3 font-semibold">
            <input
              id={dateId}
              type="checkbox"
              className="size-6 shrink-0"
              checked={dateChecked}
              aria-describedby={dateError ? `${dateId}-error` : undefined}
              onChange={(event) => {
                setDateChecked(event.target.checked);
                setDateError(false);
              }}
            />
            Hoje é mesmo {weekdayName(today)}, {formatDayKey(today)}
          </label>
          {dateError && (
            <p id={`${dateId}-error`} role="alert" className="font-semibold text-danger">
              Confira a data e marque a caixinha. Se estiver errada, acerte o relógio do computador.
            </p>
          )}
        </div>
      )}
      {formError && (
        <p
          role="alert"
          className="rounded-lg border-2 border-danger bg-red-50 p-3 font-semibold text-danger"
        >
          {formError}
        </p>
      )}
      <Button type="submit" variant="primary" size="xl" className="w-full" disabled={busy}>
        {busy ? 'Um instante…' : COPY[state.kind].action}
      </Button>
    </form>
  );
}

/** Opens today's cash day, or joins it when another computer already opened it. */
export default function AbrirCaixaPage() {
  const register = useRegister();
  const [defaultName, setDefaultName] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    // The name is only a suggestion on the same day: yesterday's would go on every sale unnoticed.
    getOperator().then(
      (operator) =>
        alive && setDefaultName(operator?.dayId === cashDayIdFor(nowIso()) ? operator.name : ''),
      () => alive && setDefaultName(''),
    );
    // The freshest picture of the day before asking anything.
    void syncEngine.request();
    return () => {
      alive = false;
    };
  }, []);

  if (!register || defaultName === null) return null;
  const { state } = register;
  if (state.kind === 'selling' || state.kind === 'unpaired') return <Navigate to="/" replace />;
  return (
    <section className="mx-auto w-full max-w-lg space-y-5 p-6">
      <h1 className="text-3xl font-bold">{COPY[state.kind].title}</h1>
      <Intro state={state} />
      <AbrirCaixaForm state={state} defaultName={defaultName} />
    </section>
  );
}
