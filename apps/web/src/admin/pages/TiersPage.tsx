import { formatDecimal, parseBRLDetailed } from '@charity-bazaar-pos/domain/money';
import {
  MAX_TIER_LABEL_LENGTH,
  TIER_COLORS,
  defaultTierLabel,
  tierColor,
} from '@charity-bazaar-pos/domain/tiers';
import type { PriceTier, TierColorKey } from '@charity-bazaar-pos/domain/types';
import { useId, useState } from 'react';
import { Button } from '../../components/Button';
import { Modal } from '../../components/Modal';
import { MoneyInput } from '../../components/MoneyInput';
import { useToast } from '../../components/toastContext';
import { formatBRL } from '../../lib/format';
import { adminApi } from '../adminApi';
import { adminErrorMessage } from '../adminText';
import { PageTitle, QueryView } from '../ui';
import { useAdminData } from '../useAdminData';

const REACHES_TERMINALS = 'Chega aos computadores do caixa em alguns segundos.';

/**
 * Creates or edits a price tier. Changing the price of a tier asks first: the
 * labels already printed, and the tags from the print shop, still show the old price.
 */
function TierFormModal({
  tier,
  tiers,
  onClose,
  onSaved,
}: {
  /** null = new tier. */
  tier: PriceTier | null;
  tiers: readonly PriceTier[];
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const labelId = useId();
  const usedColors = tiers.filter((other) => other.active).map((other) => other.colorKey);
  const firstFreeColor =
    TIER_COLORS.find((color) => !usedColors.includes(color.key))?.key ?? 'blue';
  const [priceText, setPriceText] = useState(tier ? formatDecimal(tier.priceCents) : '');
  // An automatic name ("R$ 10") is shown as empty: it follows the price by itself.
  const [label, setLabel] = useState(
    tier && tier.label !== defaultTierLabel(tier.priceCents) ? tier.label : '',
  );
  const [colorKey, setColorKey] = useState<TierColorKey>(tier?.colorKey ?? firstFreeColor);
  const [error, setError] = useState<string | null>(null);
  const [askPriceChange, setAskPriceChange] = useState(false);
  const [removeOld, setRemoveOld] = useState(true);
  const [busy, setBusy] = useState(false);

  const price = parseBRLDetailed(priceText);
  const samePrice = price.ok
    ? tiers.find(
        (other) => other.active && other.id !== tier?.id && other.priceCents === price.cents,
      )
    : undefined;

  async function run(action: () => Promise<unknown>, message: string) {
    setBusy(true);
    try {
      await action();
      onSaved(message);
    } catch (failure) {
      setError(adminErrorMessage(failure));
      setAskPriceChange(false);
      setBusy(false);
    }
  }

  /** A new tier for the new price. The old labels keep their price; its button may leave the screen. */
  async function replaceTier(old: PriceTier, cents: number) {
    setBusy(true);
    try {
      await adminApi.createTier({ priceCents: cents, colorKey, label });
    } catch (failure) {
      setError(adminErrorMessage(failure));
      setAskPriceChange(false);
      setBusy(false);
      return;
    }
    const kept = 'As etiquetas antigas continuam valendo com o preço antigo.';
    if (!removeOld) {
      onSaved(`Faixa nova criada. ${kept} ${REACHES_TERMINALS}`);
      return;
    }
    try {
      await adminApi.updateTier(old.id, { active: false });
      onSaved(`Faixa nova criada e botão antigo retirado. ${kept} ${REACHES_TERMINALS}`);
    } catch (failure) {
      console.error('The new tier exists but the old one is still active', failure);
      onSaved(
        `Faixa nova criada, mas o botão antigo continua na tela. Desative a faixa ${old.code} na lista.`,
      );
    }
  }

  function submit() {
    if (busy) return;
    if (!price.ok || price.cents <= 0) {
      setError(
        !price.ok && price.reason === 'too_large'
          ? 'O valor máximo é R$ 9.999,99.'
          : 'Digite o valor da faixa, por exemplo 10,00.',
      );
      return;
    }
    const cents = price.cents;
    if (!tier) {
      void run(
        () => adminApi.createTier({ priceCents: cents, colorKey, label }),
        `Faixa criada. ${REACHES_TERMINALS} Imprima as etiquetas dela no caixa, em Etiquetas.`,
      );
    } else if (cents !== tier.priceCents) {
      setAskPriceChange(true);
    } else {
      void run(
        () => adminApi.updateTier(tier.id, { colorKey, label }),
        `Faixa atualizada. ${REACHES_TERMINALS}`,
      );
    }
  }

  if (tier && askPriceChange && price.ok) {
    const cents = price.cents;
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
                onClick={() => void replaceTier(tier, cents)}
              >
                Criar faixa nova
              </Button>
              <Button
                variant="danger"
                disabled={busy}
                onClick={() =>
                  void run(
                    () => adminApi.updateTier(tier.id, { priceCents: cents, colorKey, label }),
                    `Valor da faixa alterado. Troque as etiquetas antigas. ${REACHES_TERMINALS}`,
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
          <strong className="money">{formatBRL(tier.priceCents)}</strong>. As tags da gráfica desta
          faixa mostram <strong className="money">{formatBRL(tier.priceCents)}</strong>.
        </p>
        <p className="mt-2 text-lg">
          Se mudar o valor, o caixa passa a cobrar{' '}
          <strong className="money">{formatBRL(cents)}</strong> por qualquer etiqueta com o código{' '}
          <strong>{tier.code}</strong>, mesmo as antigas. Troque as etiquetas ou crie uma faixa
          nova.
        </p>
        {tier.active && (
          <label className="mt-2 flex min-h-12 items-center gap-3 text-lg">
            <input
              type="checkbox"
              className="size-6 shrink-0"
              checked={removeOld}
              onChange={(event) => setRemoveOld(event.target.checked)}
            />
            <span>
              Ao criar a faixa nova, tirar o botão de{' '}
              <span className="money">{formatBRL(tier.priceCents)}</span> da tela de venda
            </span>
          </label>
        )}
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
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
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

/** The official price tiers: one list for every computer of the cash register. */
export default function TiersPage() {
  const toast = useToast();
  const query = useAdminData('tiers', adminApi.tiers);
  const [editing, setEditing] = useState<PriceTier | 'new' | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  async function toggle(tier: PriceTier) {
    setBusyId(tier.id);
    try {
      await adminApi.updateTier(tier.id, { active: !tier.active });
      toast.show({
        kind: 'success',
        message: tier.active
          ? `Faixa ${tier.label} desativada: sai dos botões do caixa. Etiquetas antigas dela continuam sendo lidas.`
          : `Faixa ${tier.label} ativada de novo.`,
        durationMs: 7000,
      });
      await query.reload();
    } catch (error) {
      toast.show({ kind: 'error', message: adminErrorMessage(error) });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <>
      <PageTitle title="Faixas de preço">
        <p>
          As mesmas em todos os computadores. Cada faixa tem um código de barras que nunca muda e
          nunca é reaproveitado.
        </p>
      </PageTitle>
      <QueryView query={query}>
        {({ tiers }) => (
          <>
            <Button variant="primary" size="lg" className="mb-3" onClick={() => setEditing('new')}>
              Nova faixa
            </Button>
            <ul className="space-y-2" data-testid="tiers-list">
              {tiers.map((tier) => (
                <li
                  key={tier.id}
                  className={`rounded-lg border border-line px-3 py-2 ${tier.active ? 'bg-white' : 'bg-slate-100'}`}
                >
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                    <span
                      aria-hidden="true"
                      className={`tier-bg-${tier.colorKey} inline-block size-10 shrink-0 rounded-lg`}
                    />
                    <div className="min-w-44 flex-1">
                      <p className="text-xl font-bold">
                        <span className="money">{formatBRL(tier.priceCents)}</span>
                        {tier.label !== defaultTierLabel(tier.priceCents) && (
                          <span className="font-semibold text-slate-700"> · {tier.label}</span>
                        )}
                      </p>
                      <p className="text-slate-700">
                        <span className="font-mono">{tier.code}</span> ·{' '}
                        {tierColor(tier.colorKey).name} ·{' '}
                        {tier.active ? (
                          <span className="font-semibold text-success-strong">Ativa</span>
                        ) : (
                          <span className="font-semibold">Inativa</span>
                        )}
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <Button
                        aria-label={`Editar faixa ${tier.label} (${tier.code})`}
                        onClick={() => setEditing(tier)}
                      >
                        Editar
                      </Button>
                      <Button
                        aria-label={`${tier.active ? 'Desativar' : 'Ativar'} faixa ${tier.label} (${tier.code})`}
                        disabled={busyId === tier.id}
                        onClick={() => void toggle(tier)}
                      >
                        {tier.active ? 'Desativar' : 'Ativar'}
                      </Button>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-muted">
              Faixas não são apagadas: pode haver roupa com a etiqueta antiga. Uma faixa inativa sai
              dos botões do caixa, mas a etiqueta dela continua sendo lida.
            </p>
            {editing !== null && (
              <TierFormModal
                tier={editing === 'new' ? null : editing}
                tiers={tiers}
                onClose={() => setEditing(null)}
                onSaved={(message) => {
                  setEditing(null);
                  toast.show({ kind: 'success', message, durationMs: 7000 });
                  void query.reload();
                }}
              />
            )}
          </>
        )}
      </QueryView>
    </>
  );
}
