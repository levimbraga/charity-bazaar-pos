import { useState } from 'react';
import { Button } from '../../components/Button';
import { useToast } from '../../components/toastContext';
import { confirmExampleTiers, setTierActive } from '../../db/repo/tiersRepo';
import { tierColor } from '@caixa/domain/tiers';
import type { PriceTier } from '@caixa/domain/v1/types';
import { errorMessage } from '../../lib/errorMessages';
import { formatBRL, nowIso } from '../../lib/format';
import { TierFormModal } from './TierFormModal';

export function TiersSection({ tiers }: { tiers: PriceTier[] }) {
  const toast = useToast();
  const [editing, setEditing] = useState<PriceTier | 'new' | null>(null);
  const hasExamples = tiers.some((tier) => tier.isExample);

  async function toggle(tier: PriceTier) {
    try {
      await setTierActive(tier.id, !tier.active, nowIso());
      toast.show({
        kind: 'success',
        message: tier.active
          ? `Faixa ${tier.label} desativada: saiu dos botões do caixa. Etiquetas antigas dela continuam sendo lidas.`
          : `Faixa ${tier.label} ativada de novo.`,
        durationMs: 6000,
      });
    } catch (error) {
      toast.show({ kind: 'error', message: errorMessage(error) });
    }
  }

  return (
    <section aria-labelledby="config-tiers">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
        <h2 id="config-tiers" className="text-xl font-bold">
          Faixas de preço
        </h2>
        <Button variant="primary" onClick={() => setEditing('new')}>
          Nova faixa
        </Button>
      </div>

      {hasExamples && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border-2 border-amber-600 bg-amber-50 px-4 py-2 text-amber-950">
          <p className="text-lg font-semibold">
            Estes valores são exemplos. Ajuste para os valores reais do bazar.
          </p>
          <Button onClick={() => void confirmExampleTiers(nowIso())}>
            Os valores já estão certos
          </Button>
        </div>
      )}

      <div className="overflow-hidden rounded-lg border border-line bg-white">
        <table className="w-full border-collapse text-lg">
          <thead className="bg-slate-100 text-left text-base text-muted">
            <tr>
              <th scope="col" className="px-3 py-2 font-semibold">
                Cor
              </th>
              <th scope="col" className="px-3 py-2 font-semibold">
                Nome
              </th>
              <th scope="col" className="px-3 py-2 text-right font-semibold">
                Valor
              </th>
              <th scope="col" className="px-3 py-2 font-semibold">
                Código
              </th>
              <th scope="col" className="px-3 py-2 font-semibold">
                Situação
              </th>
              <th scope="col" className="px-3 py-2">
                <span className="sr-only">Ações</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {tiers.map((tier) => (
              <tr
                key={tier.id}
                className={`border-t border-line ${tier.active ? '' : 'bg-slate-50'}`}
              >
                <td className="px-3 py-1.5">
                  <span className="flex items-center gap-2">
                    <span
                      aria-hidden="true"
                      className={`tier-bg-${tier.colorKey} inline-block size-7 rounded`}
                    />
                    {tierColor(tier.colorKey).name}
                  </span>
                </td>
                <td className="px-3 py-1.5 font-semibold">{tier.label}</td>
                <td className="money px-3 py-1.5 text-right font-semibold">
                  {formatBRL(tier.priceCents)}
                </td>
                <td className="px-3 py-1.5 font-mono">{tier.code}</td>
                <td className="px-3 py-1.5">
                  {tier.active ? (
                    <span className="font-semibold text-success-strong">Ativa</span>
                  ) : (
                    <span className="font-semibold text-muted">Inativa</span>
                  )}
                </td>
                <td className="px-3 py-1.5">
                  <span className="flex justify-end gap-2">
                    <Button
                      onClick={() => setEditing(tier)}
                      aria-label={`Editar faixa ${tier.label} (${tier.code})`}
                    >
                      Editar
                    </Button>
                    <Button
                      onClick={() => void toggle(tier)}
                      aria-label={`${tier.active ? 'Desativar' : 'Ativar'} faixa ${tier.label} (${tier.code})`}
                      className="min-w-28"
                    >
                      {tier.active ? 'Desativar' : 'Ativar'}
                    </Button>
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-muted">
        Faixas não são apagadas: pode haver roupa com a etiqueta antiga. Desative a que não usa
        mais.
      </p>

      {editing && (
        <TierFormModal
          tier={editing === 'new' ? null : editing}
          usedColors={tiers.filter((tier) => tier.active).map((tier) => tier.colorKey)}
          otherActiveTiers={tiers.filter(
            (tier) => tier.active && (editing === 'new' || tier.id !== editing.id),
          )}
          onClose={() => setEditing(null)}
        />
      )}
    </section>
  );
}
