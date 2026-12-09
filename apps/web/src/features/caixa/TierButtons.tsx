import { defaultTierLabel } from '@charity-bazaar-pos/domain/tiers';
import type { PriceTier } from '@charity-bazaar-pos/domain/types';

export interface TierButtonsProps {
  tiers: PriceTier[];
  onPick: (tier: PriceTier) => void;
  /** Extra tile after the tiers (the "Valor avulso" button on the Caixa screen). */
  children?: React.ReactNode;
}

/** One big coloured button per active tier. The price is the information; colour only helps. */
export function TierButtons({ tiers, onPick, children }: TierButtonsProps) {
  return (
    <div className="grid grid-cols-2 gap-2 xl:grid-cols-3">
      {tiers.map((tier) => (
        <button
          key={tier.id}
          type="button"
          onClick={() => onPick(tier)}
          className={`tier-bg-${tier.colorKey} flex min-h-[4.5rem] min-w-24 flex-col items-center justify-center rounded-lg px-2 text-[1.75rem] leading-tight font-bold text-white hover:brightness-110 active:brightness-90`}
        >
          <span className="money">{defaultTierLabel(tier.priceCents)}</span>
          {tier.label !== defaultTierLabel(tier.priceCents) && (
            <span className="max-w-full truncate text-base font-semibold">{tier.label}</span>
          )}
        </button>
      ))}
      {children}
    </div>
  );
}
