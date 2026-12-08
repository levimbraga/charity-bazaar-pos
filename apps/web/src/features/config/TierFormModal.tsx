import { useId, useState } from 'react';
import { Button } from '../../components/Button';
import { Modal } from '../../components/Modal';
import { MoneyInput } from '../../components/MoneyInput';
import { useToast } from '../../components/toastContext';
import { createTier, updateTier } from '../../db/repo/tiersRepo';
import { formatDecimal, parseBRLDetailed } from '@caixa/domain/money';
import { MAX_TIER_LABEL_LENGTH, TIER_COLORS, defaultTierLabel } from '@caixa/domain/tiers';
import type { PriceTier, TierColorKey } from '@caixa/domain/v1/types';
import { errorMessage } from '../../lib/errorMessages';
import { formatBRL, nowIso } from '../../lib/format';

/**
 * Creates or edits a price tier. Changing the price of a tier that may already
 * be printed on labels asks first (spec 11.7): the old labels would still show
 * the old price.
 */
export function TierFormModal({
  tier,
  usedColors,
  otherActiveTiers = [],
  onClose,
}: {
  /** null = new tier. */
  tier: PriceTier | null;
  usedColors: readonly TierColorKey[];
  /** The active tiers other than the one being edited: two with the same price are confusing. */
  otherActiveTiers?: readonly PriceTier[];
  onClose: () => void;
}) {
  const toast = useToast();
  const labelId = useId();
  const firstFreeColor =
    TIER_COLORS.find((color) => !usedColors.includes(color.key))?.key ?? TIER_COLORS[0]!.key;
  const [priceText, setPriceText] = useState(tier ? formatDecimal(tier.priceCents) : '');
  // An automatic label ("R$ 10") is shown as empty: it follows the price by itself.
  const [label, setLabel] = useState(
    tier && tier.label !== defaultTierLabel(tier.priceCents) ? tier.label : '',
  );
  const [colorKey, setColorKey] = useState<TierColorKey>(tier?.colorKey ?? firstFreeColor);
  const [error, setError] = useState<string | null>(null);
  const [askPriceChange, setAskPriceChange] = useState(false);
  const [busy, setBusy] = useState(false);

  const price = parseBRLDetailed(priceText);
  const samePrice = price.ok
    ? otherActiveTiers.find((other) => other.priceCents === price.cents)
    : undefined;

  function validate(): number | null {
    if (!price.ok || price.cents <= 0) {
      setError(
        !price.ok && price.reason === 'too_large'
          ? 'O valor máximo é R$ 9.999,99.'
          : 'Digite o valor da faixa, por exemplo 10,00.',
      );
      return null;
    }
    return price.cents;
  }

  async function run(action: () => Promise<unknown>, message: string) {
    setBusy(true);
    try {
      await action();
      toast.show({ kind: 'success', message });
      onClose();
    } catch (failure) {
      console.error('Could not save the tier', failure);
      setError(errorMessage(failure));
      setAskPriceChange(false);
      setBusy(false);
    }
  }

  function submit() {
    const cents = validate();
    if (cents === null || busy) return;
    if (!tier) {
      void run(
        () => createTier({ priceCents: cents, colorKey, label }, nowIso()),
        'Faixa criada. Imprima as etiquetas dela em Etiquetas.',
      );
    } else if (cents !== tier.priceCents) {
      setAskPriceChange(true);
    } else {
      void run(() => updateTier(tier.id, { colorKey, label }, nowIso()), 'Faixa atualizada.');
    }
  }

  if (tier && askPriceChange && price.ok) {
    return (
      <Modal
        title="Mudar o valor desta faixa?"
        onClose={() => setAskPriceChange(false)}
        size="md"
        footer={
          <>
            <Button onClick={() => setAskPriceChange(false)} data-autofocus>
              Voltar
            </Button>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="primary"
                disabled={busy}
                onClick={() =>
                  void run(
                    () => createTier({ priceCents: price.cents, colorKey, label }, nowIso()),
                    'Faixa nova criada. A antiga continua valendo para as etiquetas já impressas.',
                  )
                }
              >
                Criar faixa nova
              </Button>
              <Button
                variant="danger"
                disabled={busy}
                onClick={() =>
                  void run(
                    () =>
                      updateTier(tier.id, { priceCents: price.cents, colorKey, label }, nowIso()),
                    'Valor da faixa alterado. Troque as etiquetas antigas.',
                  )
                }
              >
                Mudar mesmo assim
              </Button>
            </div>
          </>
        }
      >
        <p className="text-lg">
          As etiquetas já impressas desta faixa mostram{' '}
          <strong className="money">{formatBRL(tier.priceCents)}</strong>. Se mudar o valor, troque
          as etiquetas ou crie uma faixa nova.
        </p>
        <p className="mt-2 text-lg">
          Novo valor: <strong className="money">{formatBRL(price.cents)}</strong> · Código{' '}
          <strong>{tier.code}</strong>
        </p>
      </Modal>
    );
  }

  return (
    <Modal
      title={tier ? `Editar faixa ${tier.code}` : 'Nova faixa de preço'}
      onClose={onClose}
      size="md"
      onKeyDown={(event) => {
        if (event.key === 'Enter' && event.target instanceof HTMLInputElement) {
          event.preventDefault();
          submit();
        }
      }}
      footer={
        <>
          <Button onClick={onClose}>Voltar</Button>
          <Button variant="primary" size="lg" disabled={busy} onClick={submit}>
            {tier ? 'Salvar' : 'Criar faixa'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <MoneyInput
          label="Valor"
          value={priceText}
          onChange={(text) => {
            setPriceText(text);
            setError(null);
          }}
          error={error}
          autoFocus
        />
        {samePrice && (
          <p
            role="status"
            className="rounded-lg border-2 border-amber-600 bg-amber-50 px-3 py-2 font-semibold text-amber-950"
          >
            <span aria-hidden="true">⚠ </span>Já existe uma faixa ativa de{' '}
            {formatBRL(samePrice.priceCents)} ({samePrice.code}). Com duas, o caixa fica com dois
            botões de mesmo valor.
          </p>
        )}
        <div>
          <label htmlFor={labelId} className="mb-1 block font-semibold">
            Nome no botão (opcional)
          </label>
          <input
            id={labelId}
            type="text"
            maxLength={MAX_TIER_LABEL_LENGTH}
            value={label}
            placeholder={price.ok && price.cents > 0 ? defaultTierLabel(price.cents) : 'R$ 10'}
            onChange={(event) => setLabel(event.target.value)}
            className="min-h-12 w-full rounded-lg border-2 border-slate-400 px-3 text-xl focus:border-primary"
          />
          <p className="mt-1 text-sm text-muted">
            Deixe em branco para usar o próprio valor. A etiqueta impressa sempre mostra o valor.
          </p>
        </div>
        <fieldset>
          <legend className="mb-1 font-semibold">Cor</legend>
          <div className="grid grid-cols-5 gap-2">
            {TIER_COLORS.map((color) => (
              <label
                key={color.key}
                className={`tier-bg-${color.key} flex min-h-12 cursor-pointer items-center justify-center rounded-lg px-1 text-center text-sm font-bold text-white has-checked:outline-4 has-checked:outline-offset-2 has-checked:outline-ink`}
              >
                <input
                  type="radio"
                  name="tier-color"
                  className="sr-only"
                  checked={colorKey === color.key}
                  onChange={() => setColorKey(color.key)}
                />
                {colorKey === color.key && <span aria-hidden="true">✓&nbsp;</span>}
                {color.name}
              </label>
            ))}
          </div>
        </fieldset>
        {tier && (
          <p className="text-muted">
            Código de barras desta faixa: <strong>{tier.code}</strong> (não muda nunca).
          </p>
        )}
      </div>
    </Modal>
  );
}
