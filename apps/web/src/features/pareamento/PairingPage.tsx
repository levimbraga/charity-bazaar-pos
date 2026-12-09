import { useId, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { Button } from '../../components/Button';
import { useToast } from '../../components/toastContext';
import { PAIRING_CODE_PATTERN, pairTerminal } from '../../db/repo/pairingRepo';
import { protectStorage } from '../../db/storageProtection';
import { TERMINAL_NAME_MAX, TERMINAL_NAME_MIN } from '@charity-bazaar-pos/domain/cashDay';
import { useRegister } from '../../hooks/useRegister';
import { ApiError, NetworkError } from '../../sync/api';
import { syncEngine } from '../../sync/engine';

function pairingErrorMessage(error: unknown): string {
  if (error instanceof NetworkError) {
    return 'Sem internet. Para ligar o computador ao bazar é preciso estar conectado. Confira o Wi-Fi e tente de novo.';
  }
  if (error instanceof ApiError) {
    if (error.code === 'invalid_code') {
      return 'Código errado ou vencido. Peça um código novo à responsável (ele vale por 10 minutos e só uma vez).';
    }
    if (error.status === 429) {
      return 'Muitas tentativas. Espere alguns minutos e peça um código novo à responsável.';
    }
  }
  return 'Não foi possível ligar este computador. Tente de novo. Se continuar, chame a responsável.';
}

/**
 * Links this computer to the bazaar with a 6-digit code created in the admin
 * panel. Shown instead of every screen while the computer is not linked, and
 * at /parear to link it again after it was removed in the panel.
 */
export default function PairingPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const register = useRegister();
  const codeId = useId();
  const nameId = useId();
  const [code, setCode] = useState('');
  const [name, setName] = useState<string | null>(null);
  const [codeError, setCodeError] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [retrying, setRetrying] = useState(false);

  if (register === undefined) return null;
  const current = register.identity?.terminal ?? null;
  const nameValue = name ?? current?.name ?? '';

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setFormError(null);
    const codeOk = PAIRING_CODE_PATTERN.test(code);
    const nameOk = nameValue.trim().length >= TERMINAL_NAME_MIN;
    setCodeError(codeOk ? null : 'O código tem 6 números.');
    setNameError(nameOk ? null : 'Dê um nome a este computador, por exemplo “Caixa 1”.');
    if (!codeOk || !nameOk) return;
    setBusy(true);
    try {
      const identity = await pairTerminal(code, nameValue, { onRetry: () => setRetrying(true) });
      toast.show({
        kind: 'success',
        message: `Pronto: este computador é o ${identity.terminal.name} (vendas com a letra ${identity.terminal.shortCode}).`,
        durationMs: 8000,
      });
      void syncEngine.request();
      void protectStorage();
      await navigate('/');
    } catch (error) {
      console.error('Pairing failed', error);
      setFormError(pairingErrorMessage(error));
      setCode('');
    } finally {
      setBusy(false);
      setRetrying(false);
    }
  }

  return (
    <section className="mx-auto w-full max-w-xl p-6">
      <h1 className="text-3xl font-bold">
        {current ? 'Ligar este computador de novo' : 'Ligar este computador ao bazar'}
      </h1>
      <p className="mt-2 mb-5 text-lg text-slate-700">
        Peça à responsável um <strong>código de 6 números</strong> (ela cria no painel, em
        “Computadores”). Isso é feito uma vez só, com internet.
        {current && ' As vendas que estão guardadas aqui continuam e serão enviadas.'}
      </p>
      <form onSubmit={(event) => void submit(event)} noValidate className="space-y-5">
        <div>
          <label htmlFor={codeId} className="mb-1 block font-semibold">
            Código de 6 números
          </label>
          <input
            id={codeId}
            type="text"
            inputMode="numeric"
            autoComplete="off"
            autoFocus
            maxLength={6}
            value={code}
            aria-invalid={codeError ? true : undefined}
            aria-describedby={codeError ? `${codeId}-error` : undefined}
            onChange={(event) => {
              setCode(event.target.value.replace(/\D/g, '').slice(0, 6));
              setCodeError(null);
            }}
            className={`money min-h-16 w-full rounded-lg border-2 px-3 text-center text-4xl font-bold tracking-[0.4em] ${codeError ? 'border-danger' : 'border-slate-400'}`}
          />
          {codeError && (
            <p id={`${codeId}-error`} role="alert" className="mt-1 font-semibold text-danger">
              {codeError}
            </p>
          )}
        </div>
        <div>
          <label htmlFor={nameId} className="mb-1 block font-semibold">
            Nome deste computador
          </label>
          <input
            id={nameId}
            type="text"
            autoComplete="off"
            maxLength={TERMINAL_NAME_MAX}
            value={nameValue}
            placeholder="Caixa 1"
            aria-invalid={nameError ? true : undefined}
            aria-describedby={`${nameId}-hint${nameError ? ` ${nameId}-error` : ''}`}
            onChange={(event) => {
              setName(event.target.value);
              setNameError(null);
            }}
            className={`min-h-12 w-full rounded-lg border-2 px-3 text-xl ${nameError ? 'border-danger' : 'border-slate-400'}`}
          />
          <p id={`${nameId}-hint`} className="mt-1 text-muted">
            Aparece no alto da tela e nos relatórios. Ex.: Caixa 1, Caixa 2, Caixa da entrada.
          </p>
          {nameError && (
            <p id={`${nameId}-error`} role="alert" className="mt-1 font-semibold text-danger">
              {nameError}
            </p>
          )}
        </div>
        {formError && (
          <p
            role="alert"
            className="rounded-lg border-2 border-danger bg-red-50 p-3 font-semibold text-danger"
          >
            {formError}
          </p>
        )}
        {retrying && (
          <p role="status" className="text-lg font-semibold text-amber-950">
            Tentando de novo…
          </p>
        )}
        <Button type="submit" variant="primary" size="xl" className="w-full" disabled={busy}>
          {retrying ? 'Tentando de novo…' : busy ? 'Ligando…' : 'Ligar este computador'}
        </Button>
      </form>
      {!current && (
        <p className="mt-6 text-center text-slate-700">
          É a responsável pelo bazar?{' '}
          <a
            href="/admin"
            className="inline-flex min-h-11 items-center px-1 font-semibold text-primary underline"
          >
            Abrir o painel
          </a>
        </p>
      )}
    </section>
  );
}
