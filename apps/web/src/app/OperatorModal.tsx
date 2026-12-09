import { useId, useState, type FormEvent } from 'react';
import { Button } from '../components/Button';
import { Modal } from '../components/Modal';
import { useToast } from '../components/toastContext';
import { changeOperator } from '../db/repo/terminalRepo';
import { OPERATOR_NAME_MAX, OPERATOR_NAME_MIN } from '@charity-bazaar-pos/domain/sales';
import { errorMessage } from '../lib/errorMessages';

/** "Trocar operador": another person takes over this computer, on the same cash day. */
export function OperatorModal({ current, onClose }: { current: string; onClose: () => void }) {
  const toast = useToast();
  const id = useId();
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (name.trim().length < OPERATOR_NAME_MIN) {
      setError('Escreva o nome de quem vai atender (pelo menos 2 letras).');
      return;
    }
    setBusy(true);
    try {
      const operator = await changeOperator(name);
      toast.show({ kind: 'success', message: `Agora quem atende é ${operator.name}.` });
      onClose();
    } catch (failure) {
      console.error('Could not change the operator', failure);
      setError(errorMessage(failure));
      setBusy(false);
    }
  }

  return (
    <Modal title="Trocar operador" onClose={onClose} size="sm">
      <form onSubmit={(event) => void submit(event)} noValidate className="space-y-4">
        <p className="text-lg">
          Agora quem atende é <strong>{current}</strong>. As próximas vendas ficam no nome de quem
          entrar.
        </p>
        <div>
          <label htmlFor={id} className="mb-1 block font-semibold">
            Nome de quem vai atender
          </label>
          <input
            id={id}
            type="text"
            value={name}
            maxLength={OPERATOR_NAME_MAX}
            autoComplete="off"
            data-autofocus
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `${id}-error` : undefined}
            onChange={(event) => {
              setName(event.target.value);
              setError(null);
            }}
            className={`min-h-12 w-full rounded-lg border-2 px-3 text-xl ${error ? 'border-danger' : 'border-slate-400'}`}
          />
          {error && (
            <p id={`${id}-error`} role="alert" className="mt-1 font-semibold text-danger">
              {error}
            </p>
          )}
        </div>
        <div className="flex justify-end gap-3">
          <Button onClick={onClose}>Voltar</Button>
          <Button type="submit" variant="primary" disabled={busy}>
            Trocar
          </Button>
        </div>
      </form>
    </Modal>
  );
}
