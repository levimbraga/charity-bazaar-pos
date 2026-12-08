import { useId, useState } from 'react';
import { Button } from '../../components/Button';
import { applyKeypadKey } from '../../components/keypad';
import { Modal } from '../../components/Modal';
import { MoneyInput } from '../../components/MoneyInput';
import { NumericKeypad } from '../../components/NumericKeypad';
import { useToast } from '../../components/toastContext';
import { createMovement } from '../../db/repo/movementsRepo';
import { MOVEMENT_REASON_MAX, MOVEMENT_REASON_MIN } from '@caixa/domain/cashDay';
import { MAX_DRAWER_CENTS, parseBRLDetailed } from '@caixa/domain/money';
import type { CashMovementType } from '@caixa/domain/types';
import { errorMessage } from '../../lib/errorMessages';
import { formatBRL, nowIso } from '../../lib/format';

const TYPES: { type: CashMovementType; title: string; detail: string; reasons: string[] }[] = [
  {
    type: 'withdrawal',
    title: 'Retirar dinheiro',
    detail: 'Sangria: tirar dinheiro da gaveta',
    reasons: ['Guardar no cofre', 'Entregue à responsável'],
  },
  {
    type: 'deposit',
    title: 'Colocar dinheiro',
    detail: 'Reforço de troco: pôr dinheiro na gaveta',
    reasons: ['Troco', 'Moedas'],
  },
];

/**
 * Money taken out of the drawer or put into it during the day. It is written
 * down so the count at closing still adds up.
 */
export function MovementModal({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const reasonId = useId();
  const [type, setType] = useState<CashMovementType | null>(null);
  const [text, setText] = useState('');
  const [reason, setReason] = useState('');
  const [amountError, setAmountError] = useState<string | null>(null);
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const chosen = TYPES.find((option) => option.type === type);

  async function submit() {
    if (busy) return;
    setFormError(null);
    if (!type) {
      setFormError('Escolha: retirar ou colocar dinheiro.');
      return;
    }
    const amount = parseBRLDetailed(text, MAX_DRAWER_CENTS);
    const amountOk = amount.ok && amount.cents > 0;
    setAmountError(
      amountOk
        ? null
        : !amount.ok && amount.reason === 'too_large'
          ? 'O valor máximo é R$ 99.999,99.'
          : 'Digite o valor, por exemplo 100,00.',
    );
    const clean = reason.trim();
    const reasonOk = clean.length >= MOVEMENT_REASON_MIN;
    setReasonError(reasonOk ? null : 'Escreva o motivo (pelo menos 3 letras).');
    if (!amount.ok || !amountOk || !reasonOk) return;
    setBusy(true);
    try {
      const movement = await createMovement({ type, amountCents: amount.cents, reason }, nowIso());
      toast.show({
        kind: 'success',
        message:
          type === 'withdrawal'
            ? `Anotado: ${formatBRL(movement.amountCents)} retirados da gaveta.`
            : `Anotado: ${formatBRL(movement.amountCents)} colocados na gaveta.`,
      });
      onClose();
    } catch (error) {
      console.error('Could not record the drawer movement', error);
      setFormError(errorMessage(error));
      setBusy(false);
    }
  }

  return (
    <Modal
      title="Movimentar gaveta"
      onClose={onClose}
      size="lg"
      onKeyDown={(event) => {
        if (event.key === 'Enter' && event.target instanceof HTMLInputElement) {
          event.preventDefault();
          void submit();
        }
      }}
      footer={
        <>
          <Button onClick={onClose} hotkey="Esc">
            Voltar
          </Button>
          <Button
            variant="primary"
            size="lg"
            disabled={busy}
            onClick={() => void submit()}
            hotkey="Enter"
          >
            Anotar
          </Button>
        </>
      }
    >
      <div role="group" aria-label="Tipo de movimento" className="grid grid-cols-2 gap-3">
        {TYPES.map((option) => (
          <button
            key={option.type}
            type="button"
            aria-pressed={type === option.type}
            data-autofocus={option.type === 'withdrawal' ? true : undefined}
            onClick={() => {
              setType(option.type);
              setFormError(null);
            }}
            className={`flex min-h-[4.5rem] flex-col items-center justify-center rounded-lg border-2 px-3 py-2 leading-tight ${
              type === option.type
                ? 'border-primary bg-primary text-white'
                : 'border-slate-400 bg-white hover:bg-slate-100'
            }`}
          >
            <span className="text-xl font-bold">{option.title}</span>
            <span className={type === option.type ? 'text-blue-100' : 'text-muted'}>
              {option.detail}
            </span>
          </button>
        ))}
      </div>

      <div className="mt-4 flex flex-wrap gap-5">
        <div className="min-w-56 flex-1 space-y-4">
          <MoneyInput
            label="Valor"
            value={text}
            onChange={(next) => {
              setText(next);
              setAmountError(null);
            }}
            error={amountError}
            size="lg"
          />
          <div>
            <label htmlFor={reasonId} className="mb-1 block font-semibold">
              Motivo
            </label>
            <input
              id={reasonId}
              type="text"
              value={reason}
              maxLength={MOVEMENT_REASON_MAX}
              autoComplete="off"
              aria-invalid={reasonError ? true : undefined}
              aria-describedby={reasonError ? `${reasonId}-error` : undefined}
              onChange={(event) => {
                setReason(event.target.value);
                setReasonError(null);
              }}
              className={`min-h-12 w-full rounded-lg border-2 px-3 text-lg ${reasonError ? 'border-danger' : 'border-slate-400'}`}
            />
            {chosen && (
              <div className="mt-2 flex flex-wrap gap-2">
                {chosen.reasons.map((option) => (
                  <button
                    key={option}
                    type="button"
                    onClick={() => {
                      setReason(option);
                      setReasonError(null);
                    }}
                    className="min-h-11 rounded-lg border border-slate-400 bg-white px-3 font-semibold hover:bg-slate-100"
                  >
                    {option}
                  </button>
                ))}
              </div>
            )}
            {reasonError && (
              <p id={`${reasonId}-error`} role="alert" className="mt-1 font-semibold text-danger">
                {reasonError}
              </p>
            )}
          </div>
          {formError && (
            <p role="alert" className="font-semibold text-danger">
              {formError}
            </p>
          )}
        </div>
        <NumericKeypad
          onKey={(key) => {
            setText((current) => applyKeypadKey(current, key));
            setAmountError(null);
          }}
        />
      </div>
    </Modal>
  );
}
