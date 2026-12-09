import type { DaySummary } from '@charity-bazaar-pos/domain/closing';
import { CLOSING_NOTES_MAX } from '@charity-bazaar-pos/domain/cashDay';
import { MAX_DRAWER_CENTS, parseBRLDetailed } from '@charity-bazaar-pos/domain/money';
import { OPERATOR_NAME_MAX, OPERATOR_NAME_MIN } from '@charity-bazaar-pos/domain/sales';
import type { ServerCashDay, TerminalStatus } from '@charity-bazaar-pos/domain/sync';
import type { ISODateTime } from '@charity-bazaar-pos/domain/types';
import { useId, useState } from 'react';
import { Button } from '../../components/Button';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { MoneyInput } from '../../components/MoneyInput';
import { useToast } from '../../components/toastContext';
import {
  TOTALS_CHANGED,
  describeTerminal,
  joinNames,
  parseOptionalAmount,
  seenTotals,
} from '../../features/sessao/closingText';
import { ChecksPanel } from '../../features/sessao/DayChecks';
import { adminApi } from '../adminApi';
import { ApiError } from '../../sync/api';
import { adminErrorMessage } from '../adminText';
import { Card } from '../ui';

/**
 * Closes, from the panel, a day that was left open. Nobody is at the drawer
 * any more, so every amount is optional: what was not checked is recorded as
 * "não foi contado", never as zero.
 */
export function CloseDayForm({
  day,
  terminals,
  serverTime,
  onClosed,
}: {
  day: ServerCashDay;
  terminals: readonly TerminalStatus[];
  serverTime: ISODateTime;
  onClosed: () => void;
}) {
  const toast = useToast();
  const nameId = useId();
  const notesId = useId();
  const [closedBy, setClosedBy] = useState('');
  const [nameError, setNameError] = useState<string | null>(null);
  const [cashText, setCashText] = useState('');
  const [cashError, setCashError] = useState<string | null>(null);
  const [cardText, setCardText] = useState('');
  const [cardError, setCardError] = useState<string | null>(null);
  const [pixText, setPixText] = useState('');
  const [pixError, setPixError] = useState<string | null>(null);
  const [notes, setNotes] = useState('');
  const [preview, setPreview] = useState<DaySummary | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [retrying, setRetrying] = useState(false);

  const behind = terminals.filter((status) => !describeTerminal(status, serverTime).ok);

  function counts() {
    const cash = cashText.trim() === '' ? null : parseBRLDetailed(cashText, MAX_DRAWER_CENTS);
    const card = parseOptionalAmount(cardText);
    const pix = parseOptionalAmount(pixText);
    const nameOk = closedBy.trim().length >= OPERATOR_NAME_MIN;
    setNameError(nameOk ? null : 'Escreva o seu nome (pelo menos 2 letras).');
    setCashError(
      cash === null || cash.ok
        ? null
        : 'Digite o valor contado, por exemplo 150,00. Se ninguém contou, deixe em branco.',
    );
    setCardError(card.ok ? null : card.message);
    setPixError(pix.ok ? null : pix.message);
    if (!nameOk || (cash !== null && !cash.ok) || !card.ok || !pix.ok) return null;
    return {
      countedCashCents: cash === null ? null : cash.cents,
      cardMachineTotals:
        card.cents === null ? [] : [{ label: 'Maquininha 1', totalCents: card.cents }],
      pixCheckedCents: pix.cents,
    };
  }

  async function check() {
    const values = counts();
    if (!values || busy) return;
    setBusy(true);
    setFormError(null);
    try {
      setPreview((await adminApi.previewDay(day.id, values)).summary);
    } catch (error) {
      setFormError(adminErrorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  async function close() {
    const values = counts();
    if (!values || !preview || busy) return;
    setBusy(true);
    try {
      await adminApi.closeDay(
        day.id,
        {
          ...values,
          closingNotes: notes.trim(),
          closedBy: closedBy.trim(),
          recounts: 0,
          // Whoever was behind is named in the confirmation the person has just read.
          force: true,
          seen: seenTotals(preview),
        },
        { onRetry: () => setRetrying(true) },
      );
      toast.show({ kind: 'success', message: 'Dia fechado.' });
      onClosed();
    } catch (error) {
      setConfirming(false);
      setBusy(false);
      setRetrying(false);
      if (error instanceof ApiError && error.code === 'totals_changed') {
        await check();
        setFormError(TOTALS_CHANGED);
      } else {
        setFormError(adminErrorMessage(error));
      }
    }
  }

  const changed = () => {
    setPreview(null);
    setFormError(null);
  };

  return (
    <Card title="Fechar este dia pelo painel">
      <p className="mb-3 text-slate-700">
        Este dia ficou aberto. Preencha o que souber: o que ficar em branco entra como “não foi
        conferido”. Depois de fechado, o dia não reabre.
      </p>
      <div className="space-y-4">
        <div>
          <label htmlFor={nameId} className="mb-1 block font-semibold">
            Quem está fechando
          </label>
          <input
            id={nameId}
            type="text"
            autoComplete="off"
            maxLength={OPERATOR_NAME_MAX}
            value={closedBy}
            aria-invalid={nameError ? true : undefined}
            aria-describedby={nameError ? `${nameId}-error` : undefined}
            onChange={(event) => {
              setClosedBy(event.target.value);
              setNameError(null);
            }}
            className={`min-h-12 w-full rounded-lg border-2 px-3 text-xl ${nameError ? 'border-danger' : 'border-slate-400'}`}
          />
          {nameError && (
            <p id={`${nameId}-error`} role="alert" className="mt-1 font-semibold text-danger">
              {nameError}
            </p>
          )}
        </div>
        <MoneyInput
          label="Dinheiro contado na gaveta (opcional)"
          hint="Se o dinheiro já foi guardado sem contar, deixe em branco."
          value={cashText}
          error={cashError}
          onChange={(text) => {
            setCashText(text);
            setCashError(null);
            changed();
          }}
        />
        <MoneyInput
          label="Total de cartão na maquininha (opcional)"
          value={cardText}
          error={cardError}
          onChange={(text) => {
            setCardText(text);
            setCardError(null);
            changed();
          }}
        />
        <MoneyInput
          label="Total de Pix conferido no celular ou extrato (opcional)"
          value={pixText}
          error={pixError}
          onChange={(text) => {
            setPixText(text);
            setPixError(null);
            changed();
          }}
        />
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
            className="w-full rounded-lg border-2 border-slate-400 px-3 py-2 text-lg"
          />
        </div>

        {preview && (
          <div data-testid="close-preview">
            <h3 className="mb-1 text-lg font-bold">Conferência</h3>
            <ChecksPanel summary={preview} />
          </div>
        )}
        {formError && (
          <p role="alert" className="font-semibold text-danger">
            {formError}
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <Button size="lg" disabled={busy} onClick={() => void check()}>
            Conferir
          </Button>
          <Button
            variant="primary"
            size="lg"
            disabled={busy || preview === null}
            onClick={() => setConfirming(true)}
          >
            Fechar o dia
          </Button>
        </div>
        {preview === null && (
          <p className="text-right text-sm text-muted">
            Toque em “Conferir” para ver as diferenças antes de fechar.
          </p>
        )}
      </div>

      {confirming && (
        <ConfirmDialog
          title="Fechar este dia?"
          confirmLabel={retrying ? 'Tentando de novo…' : 'Fechar o dia'}
          busy={busy}
          onConfirm={() => void close()}
          onCancel={() => setConfirming(false)}
        >
          <p>Depois de fechado, o dia não reabre e ninguém mais cancela venda dele.</p>
          {behind.length > 0 && (
            <p className="mt-2">
              <strong>{joinNames(behind.map((status) => status.name))}</strong>{' '}
              {behind.length === 1 ? 'não está em dia' : 'não estão em dia'} com o servidor. Se
              ainda {behind.length === 1 ? 'tiver' : 'tiverem'} vendas guardadas, elas entram neste
              dia como “após o fechamento”.
            </p>
          )}
        </ConfirmDialog>
      )}
    </Card>
  );
}
