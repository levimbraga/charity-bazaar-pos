import type { PriceTier } from '@caixa/domain/v1/types';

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
          className={`tier-bg-${tier.colorKey} money flex min-h-[4.5rem] min-w-24 items-center justify-center rounded-lg px-2 text-[1.75rem] leading-tight font-bold text-white hover:brightness-110 active:brightness-90`}
        >
          {tier.label}
        </button>
      ))}
      {children}
    </div>
  );
}
