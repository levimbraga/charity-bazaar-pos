import {
  ADMIN_PASSWORD_HINT,
  ADMIN_PASSWORD_MAX,
  ADMIN_PASSWORD_MIN,
} from '@charity-bazaar-pos/domain/schemas';
import {
  SUPPORT_HOURS_MAX,
  SUPPORT_NAME_MAX,
  SUPPORT_PHONE_MAX,
  isValidSupportPhone,
  supportOrEmpty,
  type SupportContact,
} from '@charity-bazaar-pos/domain/support';
import { STORE_NAME_MAX } from '@charity-bazaar-pos/domain/sync';
import { useId, useState, type FormEvent } from 'react';
import { Button } from '../../components/Button';
import { useToast } from '../../components/toastContext';
import { adminApi } from '../adminApi';
import { adminErrorMessage, loginErrorMessage } from '../adminText';
import { useAdminSession } from '../sessionContext';
import { Card, PageTitle, QueryView } from '../ui';
import { useAdminData } from '../useAdminData';

const fieldClass = (invalid: boolean) =>
  `min-h-12 w-full rounded-lg border-2 px-3 text-xl ${invalid ? 'border-danger' : 'border-slate-400'}`;

function PinForm({ isDefault, onSaved }: { isDefault: boolean; onSaved: () => void }) {
  const toast = useToast();
  const pinId = useId();
  const againId = useId();
  const [pin, setPin] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const digits = (text: string) => text.replace(/\D/g, '').slice(0, 4);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (pin.length !== 4) return setError('O PIN tem 4 números.');
    if (pin !== again) return setError('Os dois PINs não são iguais. Digite de novo.');
    setBusy(true);
    try {
      await adminApi.updateSettings({ pin });
      setPin('');
      setAgain('');
      toast.show({
        kind: 'success',
        message: 'PIN alterado. Chega aos computadores do caixa em alguns segundos.',
        durationMs: 7000,
      });
      onSaved();
    } catch (failure) {
      setError(adminErrorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title="PIN das configurações dos computadores">
      <p className="mb-3 text-slate-700">
        É o número de 4 algarismos pedido em “Configurações” no caixa. Serve só para ninguém mexer
        sem querer; é o mesmo em todos os computadores.
      </p>
      {isDefault && (
        <p className="mb-3 rounded-lg border-2 border-amber-600 bg-amber-50 px-3 py-2 font-semibold text-amber-950">
          Os computadores ainda usam o PIN de fábrica (1234). Escolha outro.
        </p>
      )}
      <form onSubmit={(event) => void submit(event)} noValidate className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor={pinId} className="mb-1 block font-semibold">
              Novo PIN
            </label>
            <input
              id={pinId}
              type="password"
              inputMode="numeric"
              autoComplete="off"
              maxLength={4}
              value={pin}
              aria-invalid={error ? true : undefined}
              onChange={(event) => {
                setPin(digits(event.target.value));
                setError(null);
              }}
              className={fieldClass(error !== null)}
            />
          </div>
          <div>
            <label htmlFor={againId} className="mb-1 block font-semibold">
              Repita o novo PIN
            </label>
            <input
              id={againId}
              type="password"
              inputMode="numeric"
              autoComplete="off"
              maxLength={4}
              value={again}
              aria-invalid={error ? true : undefined}
              onChange={(event) => {
                setAgain(digits(event.target.value));
                setError(null);
              }}
              className={fieldClass(error !== null)}
            />
          </div>
        </div>
        {error && (
          <p role="alert" className="font-semibold text-danger">
            {error}
          </p>
        )}
        <Button type="submit" variant="primary" disabled={busy}>
          Salvar o PIN
        </Button>
      </form>
    </Card>
  );
}

function PasswordForm() {
  const toast = useToast();
  const currentId = useId();
  const newId = useId();
  const againId = useId();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (current === '') return setError('Digite a senha atual.');
    if (next.length < ADMIN_PASSWORD_MIN) {
      return setError(
        `A senha nova precisa ter pelo menos ${ADMIN_PASSWORD_MIN} caracteres: ${ADMIN_PASSWORD_HINT}.`,
      );
    }
    if (next !== again) return setError('As duas senhas novas não são iguais. Digite de novo.');
    setBusy(true);
    try {
      await adminApi.changePassword(current, next);
      setCurrent('');
      setNext('');
      setAgain('');
      toast.show({
        kind: 'success',
        message: 'Senha alterada. Em outros aparelhos será preciso entrar de novo.',
        durationMs: 7000,
      });
    } catch (failure) {
      setError(loginErrorMessage(failure).replace(/^Senha errada\./, 'A senha atual não confere.'));
    } finally {
      setBusy(false);
    }
  }

  const field = (
    id: string,
    label: string,
    value: string,
    set: (value: string) => void,
    autoComplete: string,
    hint?: string,
  ) => (
    <div>
      <label htmlFor={id} className="mb-1 block font-semibold">
        {label}
      </label>
      <input
        id={id}
        type="password"
        autoComplete={autoComplete}
        maxLength={ADMIN_PASSWORD_MAX}
        value={value}
        aria-describedby={hint ? `${id}-hint` : undefined}
        onChange={(event) => {
          set(event.target.value);
          setError(null);
        }}
        className={fieldClass(false)}
      />
      {hint && (
        <p id={`${id}-hint`} className="mt-1 text-sm text-muted">
          {hint}
        </p>
      )}
    </div>
  );

  return (
    <Card title="Senha do painel">
      <form onSubmit={(event) => void submit(event)} noValidate className="space-y-3">
        {field(currentId, 'Senha atual', current, setCurrent, 'current-password')}
        {field(
          newId,
          'Senha nova',
          next,
          setNext,
          'new-password',
          `Pelo menos ${ADMIN_PASSWORD_MIN} caracteres: ${ADMIN_PASSWORD_HINT}. Invente a sua, não use o exemplo.`,
        )}
        {field(againId, 'Repita a senha nova', again, setAgain, 'new-password')}
        {error && (
          <p role="alert" className="font-semibold text-danger">
            {error}
          </p>
        )}
        <Button type="submit" variant="primary" disabled={busy}>
          Trocar a senha
        </Button>
      </form>
    </Card>
  );
}

function StoreNameForm({ current, onSaved }: { current: string; onSaved: () => void }) {
  const toast = useToast();
  const nameId = useId();
  const [name, setName] = useState(current);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const storeName = name.trim();
    if (storeName === '') return setError('Escreva o nome do bazar.');
    setBusy(true);
    try {
      await adminApi.updateSettings({ storeName });
      toast.show({
        kind: 'success',
        message: 'Nome salvo. Chega aos computadores do caixa em alguns segundos.',
        durationMs: 7000,
      });
      onSaved();
    } catch (failure) {
      setError(adminErrorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title="Nome do bazar">
      <p className="mb-3 text-slate-700">
        Aparece nas etiquetas, no resumo do dia, no relatório do mês e nos arquivos da gráfica.
      </p>
      <form onSubmit={(event) => void submit(event)} noValidate className="space-y-3">
        <div>
          <label htmlFor={nameId} className="mb-1 block font-semibold">
            Nome
          </label>
          <input
            id={nameId}
            type="text"
            autoComplete="off"
            maxLength={STORE_NAME_MAX}
            value={name}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `${nameId}-error` : undefined}
            onChange={(event) => {
              setName(event.target.value);
              setError(null);
            }}
            className={fieldClass(error !== null)}
          />
        </div>
        {error && (
          <p id={`${nameId}-error`} role="alert" className="font-semibold text-danger">
            {error}
          </p>
        )}
        <Button type="submit" variant="primary" disabled={busy}>
          {busy ? 'Salvando…' : 'Salvar nome'}
        </Button>
      </form>
    </Card>
  );
}

function SupportForm({ current, onSaved }: { current: SupportContact; onSaved: () => void }) {
  const toast = useToast();
  const nameId = useId();
  const phoneId = useId();
  const hoursId = useId();
  const callId = useId();
  const [contact, setContact] = useState(current);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const change = (changes: Partial<SupportContact>) => {
    setContact((before) => ({ ...before, ...changes }));
    setError(null);
  };

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (!isValidSupportPhone(contact.whatsapp)) {
      return setError(
        'Escreva o WhatsApp com DDD, por exemplo (11) 90000-0000, ou deixe em branco.',
      );
    }
    setBusy(true);
    try {
      await adminApi.updateSettings({ support: contact });
      toast.show({
        kind: 'success',
        message: 'Contato salvo. Chega aos computadores do caixa em alguns segundos.',
        durationMs: 7000,
      });
      onSaved();
    } catch (failure) {
      setError(adminErrorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  const text = (
    id: string,
    label: string,
    key: 'name' | 'whatsapp' | 'hours',
    maxLength: number,
    extra: { inputMode?: 'tel'; autoComplete?: string; hint?: string } = {},
  ) => (
    <div>
      <label htmlFor={id} className="mb-1 block font-semibold">
        {label}
      </label>
      <input
        id={id}
        type={key === 'whatsapp' ? 'tel' : 'text'}
        inputMode={extra.inputMode}
        autoComplete="off"
        maxLength={maxLength}
        value={contact[key]}
        aria-invalid={key === 'whatsapp' && error ? true : undefined}
        aria-describedby={extra.hint ? `${id}-hint` : undefined}
        onChange={(event) => change({ [key]: event.target.value })}
        className={fieldClass(key === 'whatsapp' && error !== null)}
      />
      {extra.hint && (
        <p id={`${id}-hint`} className="mt-1 text-sm text-muted">
          {extra.hint}
        </p>
      )}
    </div>
  );

  return (
    <Card title="Suporte técnico">
      <p className="mb-3 text-slate-700">
        Aparece na tela “?” de cada caixa, em “Algo deu errado?”, e no guia do operador impresso. Em
        branco, a tela diz “Fale com a coordenação do bazar”.
      </p>
      <form onSubmit={(event) => void submit(event)} noValidate className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          {text(nameId, 'Nome de quem atende', 'name', SUPPORT_NAME_MAX)}
          {text(phoneId, 'WhatsApp (com DDD)', 'whatsapp', SUPPORT_PHONE_MAX, {
            inputMode: 'tel',
          })}
        </div>
        {text(hoursId, 'Horário (opcional)', 'hours', SUPPORT_HOURS_MAX, {
          hint: 'Por exemplo: sábados, das 9h às 17h.',
        })}
        <label htmlFor={callId} className="flex min-h-12 items-center gap-3 font-semibold">
          <input
            id={callId}
            type="checkbox"
            checked={contact.showCall}
            onChange={(event) => change({ showCall: event.target.checked })}
            className="size-6"
          />
          Mostrar também o botão “Ligar”
        </label>
        {error && (
          <p role="alert" className="font-semibold text-danger">
            {error}
          </p>
        )}
        <Button type="submit" variant="primary" disabled={busy}>
          {busy ? 'Salvando…' : 'Salvar contato'}
        </Button>
      </form>
    </Card>
  );
}

export default function SettingsPage() {
  const { signOut } = useAdminSession();
  const query = useAdminData('settings', adminApi.settings);
  return (
    <>
      <PageTitle title="Configurações" />
      <div className="space-y-3">
        <QueryView query={query}>
          {({ settings }) => (
            <>
              <StoreNameForm current={settings.storeName} onSaved={() => void query.reload()} />
              <SupportForm
                current={supportOrEmpty(settings.support)}
                onSaved={() => void query.reload()}
              />
              <PinForm isDefault={settings.pinHash === ''} onSaved={() => void query.reload()} />
            </>
          )}
        </QueryView>
        <PasswordForm />
        <Card title="Sair">
          <p className="mb-3 text-slate-700">
            Em celular ou computador que outras pessoas usam, saia do painel ao terminar.
          </p>
          <Button onClick={() => void signOut()}>Sair do painel</Button>
        </Card>
      </div>
    </>
  );
}
