import { useId, useState } from 'react';
import { Button } from '../../components/Button';
import { Modal } from '../../components/Modal';
import { useToast } from '../../components/toastContext';
import { cancelSale } from '../../db/repo/salesRepo';
import {
  CANCEL_REASON_MAX,
  CANCEL_REASON_MIN,
  QUICK_CANCEL_REASONS,
} from '@charity-bazaar-pos/domain/sales';
import { formatSaleNumber } from '@charity-bazaar-pos/domain/cashDay';
import type { Payment, Sale } from '@charity-bazaar-pos/domain/types';
import { errorMessage } from '../../lib/errorMessages';
import { formatBRL, nowIso } from '../../lib/format';
import { refundText } from './refundText';

const OTHER = 'Outro…';

/** Asks why and cancels the sale. The sale is never deleted, only marked (spec 11.4). */
export function CancelSaleModal({
  sale,
  payments,
  terminalName = null,
  onClose,
  onCancelled,
}: {
  sale: Sale;
  payments: readonly Payment[];
  /** Set when the sale was made on another computer: the operator is told so. */
  terminalName?: string | null;
  onClose: () => void;
  onCancelled: () => void;
}) {
  const toast = useToast();
  const otherId = useId();
  const [choice, setChoice] = useState<string | null>(null);
  const [otherText, setOtherText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const label = formatSaleNumber(sale);
  const reason = choice === OTHER ? otherText.trim() : (choice ?? '');
  const reasonOk = reason.length >= CANCEL_REASON_MIN && reason.length <= CANCEL_REASON_MAX;

  async function confirm() {
    if (busy) return;
    if (!reasonOk) {
      setError(
        choice === OTHER
          ? `Escreva o motivo (de ${CANCEL_REASON_MIN} a ${CANCEL_REASON_MAX} letras).`
          : 'Escolha o motivo do cancelamento.',
      );
      return;
    }
    setBusy(true);
    try {
      await cancelSale(sale.id, reason, nowIso());
      toast.show({
        kind: 'success',
        message: `Venda ${label} cancelada. ${refundText(payments)}`,
        durationMs: 10_000,
      });
      onCancelled();
    } catch (failure) {
      console.error('Could not cancel the sale', failure);
      setError(errorMessage(failure));
      setBusy(false);
    }
  }

  return (
    <Modal
      title={`Cancelar a venda ${label} de ${formatBRL(sale.totalCents)}?`}
      onClose={onClose}
      size="md"
      footer={
        <>
          <Button onClick={onClose} size="lg">
            Voltar
          </Button>
          <Button variant="danger" size="lg" disabled={busy} onClick={() => void confirm()}>
            {busy ? 'Cancelando…' : 'Cancelar venda'}
          </Button>
        </>
      }
    >
      {terminalName && (
        <p className="mb-3 rounded-lg border-2 border-amber-600 bg-amber-50 px-3 py-2 text-lg text-amber-950">
          Esta venda foi feita em <strong>{terminalName}</strong> por {sale.operatorName}.
        </p>
      )}
      <p
        className="mb-3 rounded-lg border-2 border-primary bg-blue-50 px-3 py-2 text-lg font-semibold text-blue-950"
        data-testid="refund"
      >
        {refundText(payments)}
      </p>
      <p className="mb-2 text-lg font-semibold" id={`${otherId}-legend`}>
        Qual o motivo?
      </p>
      <div role="group" aria-labelledby={`${otherId}-legend`} className="grid grid-cols-2 gap-2">
        {[...QUICK_CANCEL_REASONS, OTHER].map((option) => (
          <button
            key={option}
            type="button"
            aria-pressed={choice === option}
            onClick={() => {
              setChoice(option);
              setError(null);
            }}
            className={`min-h-14 rounded-lg border-2 px-3 text-lg font-semibold ${
              choice === option
                ? 'border-primary bg-primary text-white'
                : 'border-slate-400 bg-white hover:bg-slate-100'
            }`}
          >
            {option}
          </button>
        ))}
      </div>
      {choice === OTHER && (
        <div className="mt-3">
          <label htmlFor={otherId} className="mb-1 block font-semibold">
            Escreva o motivo
          </label>
          <input
            id={otherId}
            type="text"
            autoFocus
            autoComplete="off"
            maxLength={CANCEL_REASON_MAX}
            value={otherText}
            onChange={(event) => {
              setOtherText(event.target.value);
              setError(null);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                void confirm();
              }
            }}
            className="min-h-12 w-full rounded-lg border-2 border-slate-400 px-3 text-xl focus:border-primary"
          />
        </div>
      )}
      {error && (
        <p role="alert" className="mt-2 font-semibold text-danger">
          {error}
        </p>
      )}
      <p className="mt-3 text-muted">
        A venda continua na lista, marcada como cancelada, e sai dos totais do caixa.
      </p>
    </Modal>
  );
}
