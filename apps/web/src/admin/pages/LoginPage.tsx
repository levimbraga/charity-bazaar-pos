import { useId, useState, type FormEvent } from 'react';
import { Button } from '../../components/Button';
import { adminApi } from '../adminApi';
import { loginErrorMessage } from '../adminText';
import { useRememberedStoreName } from '../storeName';

/** The only screen of the panel that works without the password. */
export function LoginPage({ expired, onSignedIn }: { expired: boolean; onSignedIn: () => void }) {
  const passwordId = useId();
  const storeName = useRememberedStoreName();
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (password === '') {
      setError('Digite a senha do painel.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await adminApi.login(password);
      onSignedIn();
    } catch (failure) {
      setError(loginErrorMessage(failure));
      setPassword('');
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-center p-5">
      <p className="text-sm font-semibold tracking-wide text-muted uppercase">{storeName}</p>
      <h1 className="text-3xl font-bold">Painel do Bazar</h1>
      <p className="mt-2 mb-5 text-lg text-slate-700">
        Para a responsável: vendas de hoje, relatório do mês, faixas de preço e computadores do
        caixa.
      </p>
      {expired && (
        <p
          role="status"
          className="mb-4 rounded-lg border border-amber-600 bg-amber-50 px-3 py-2 text-amber-950"
        >
          A sua entrada no painel venceu. Digite a senha de novo.
        </p>
      )}
      <form onSubmit={(event) => void submit(event)} noValidate className="space-y-4">
        <div>
          <label htmlFor={passwordId} className="mb-1 block font-semibold">
            Senha do painel
          </label>
          <input
            id={passwordId}
            type={visible ? 'text' : 'password'}
            autoComplete="current-password"
            autoCapitalize="none"
            spellCheck={false}
            autoFocus
            value={password}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `${passwordId}-error` : undefined}
            onChange={(event) => {
              setPassword(event.target.value);
              setError(null);
            }}
            className={`min-h-14 w-full rounded-lg border-2 px-3 text-xl ${error ? 'border-danger' : 'border-slate-400'}`}
          />
          {error && (
            <p id={`${passwordId}-error`} role="alert" className="mt-2 font-semibold text-danger">
              {error}
            </p>
          )}
          <label className="mt-1 inline-flex min-h-11 items-center gap-2">
            <input
              type="checkbox"
              className="size-5"
              checked={visible}
              onChange={(event) => setVisible(event.target.checked)}
            />
            Mostrar o que digitei
          </label>
        </div>
        <Button type="submit" variant="primary" size="xl" className="w-full" disabled={busy}>
          {busy ? 'Entrando…' : 'Entrar'}
        </Button>
      </form>
      <p className="mt-6 text-muted">Este é o painel da responsável.</p>
      <a
        href="/"
        className="inline-flex min-h-11 items-center font-semibold text-primary underline"
      >
        Ir para o caixa (para vender)
      </a>
    </main>
  );
}
