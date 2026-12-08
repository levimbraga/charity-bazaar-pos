import { useId, useState, type FormEvent } from 'react';
import { Navigate, useNavigate } from 'react-router';
import { Button } from '../../components/Button';
import { MoneyInput } from '../../components/MoneyInput';
import { openSession } from '../../db/repo/sessionsRepo';
import { MAX_DRAWER_CENTS, parseBRLDetailed } from '@caixa/domain/money';
import { OPERATOR_NAME_MAX, OPERATOR_NAME_MIN, REGISTER_NAME_MAX } from '@caixa/domain/v1/sales';
import { useAppSettings } from '../../hooks/useAppSettings';
import { useCurrentSession } from '../../hooks/useCurrentSession';
import { errorMessage } from '../../lib/errorMessages';
import { nowIso } from '../../lib/format';

function AbrirCaixaForm({ defaultRegisterName }: { defaultRegisterName: string }) {
  const navigate = useNavigate();
  const registerId = useId();
  const operatorId = useId();
  const [registerName, setRegisterName] = useState(defaultRegisterName);
  const [operatorName, setOperatorName] = useState('');
  const [floatText, setFloatText] = useState('');
  const [nameError, setNameError] = useState<string | null>(null);
  const [floatError, setFloatError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setFormError(null);
    const nameOk = operatorName.trim().length >= OPERATOR_NAME_MIN;
    setNameError(nameOk ? null : 'Escreva o seu nome (pelo menos 2 letras).');
    const float =
      floatText.trim() === ''
        ? ({ ok: true, cents: 0 } as const)
        : parseBRLDetailed(floatText, MAX_DRAWER_CENTS);
    setFloatError(
      float.ok
        ? null
        : float.reason === 'too_large'
          ? 'O valor máximo é R$ 99.999,99.'
          : 'Digite um valor em reais, por exemplo 50,00.',
    );
    if (!nameOk || !float.ok) return;
    setBusy(true);
    try {
      await openSession({ registerName, operatorName, openingFloatCents: float.cents }, nowIso());
      await navigate('/');
    } catch (error) {
      console.error('Could not open the cash session', error);
      setFormError(errorMessage(error));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(event) => void submit(event)} noValidate className="space-y-5">
      <div>
        <label htmlFor={registerId} className="mb-1 block font-semibold">
          Nome do caixa
        </label>
        <input
          id={registerId}
          type="text"
          value={registerName}
          maxLength={REGISTER_NAME_MAX}
          onChange={(event) => setRegisterName(event.target.value)}
          className="min-h-12 w-full rounded-lg border-2 border-slate-400 px-3 text-xl"
        />
      </div>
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
      <MoneyInput
        label="Dinheiro de troco no caixa (fundo de troco)"
        hint="Quanto tem na gaveta agora, antes da primeira venda. Pode ser zero."
        value={floatText}
        onChange={setFloatText}
        error={floatError}
      />
      {formError && (
        <p
          role="alert"
          className="rounded-lg border-2 border-danger bg-red-50 p-3 font-semibold text-danger"
        >
          {formError}
        </p>
      )}
      <Button type="submit" variant="primary" size="xl" className="w-full" disabled={busy}>
        Abrir caixa
      </Button>
    </form>
  );
}

export default function AbrirCaixaPage() {
  const { loading, session } = useCurrentSession();
  const settings = useAppSettings();
  if (loading || !settings) return null;
  if (session) return <Navigate to="/" replace />;
  return (
    <section className="mx-auto w-full max-w-lg p-6">
      <h1 className="mb-5 text-3xl font-bold">Abrir caixa</h1>
      <AbrirCaixaForm defaultRegisterName={settings.registerName} />
    </section>
  );
}
