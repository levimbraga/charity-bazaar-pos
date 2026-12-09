import { tierColor } from '@charity-bazaar-pos/domain/tiers';
import type { PriceTier } from '@charity-bazaar-pos/domain/types';
import { formatBRL } from '../../lib/format';

/**
 * The official price tiers, as received from the panel. Read-only here: one
 * list for every computer, so a label always means the same price everywhere.
 */
export function TiersSection({ tiers }: { tiers: PriceTier[] }) {
  return (
    <section aria-labelledby="config-tiers">
      <h2 id="config-tiers" className="mb-2 text-xl font-bold">
        Faixas de preço
      </h2>
      <p className="mb-3 rounded-lg border border-line bg-white px-4 py-2 text-lg">
        As faixas são as mesmas em todos os computadores. Quem cria ou muda uma faixa é a
        responsável, no painel; a mudança chega aqui sozinha.
      </p>
      {tiers.length === 0 && (
        <p className="mb-3 rounded-lg border-2 border-amber-600 bg-amber-50 px-4 py-2 text-lg font-semibold text-amber-950">
          As faixas ainda não chegaram a este computador. Confira a internet.
        </p>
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
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-muted">
        Faixas não são apagadas nem têm o código reaproveitado: pode haver roupa com a etiqueta
        antiga. Uma faixa inativa sai dos botões, mas a etiqueta dela continua sendo lida.
      </p>
    </section>
  );
}
