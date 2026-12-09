import type { PriceTier } from '@charity-bazaar-pos/domain/types';
import { simulateScan } from '../../lib/simulateScan';

/**
 * Development only: buttons that fire a real burst of key events (not a direct
 * call), so the scanner path can be tried without the hardware.
 */
export function DevScannerPanel({ tiers }: { tiers: PriceTier[] }) {
  const codes = [...tiers.map((tier) => tier.code), 'XYZ123'];
  return (
    <div className="no-print fixed bottom-1 left-1 z-[60] flex max-w-[60vw] flex-wrap items-center gap-1 rounded border border-slate-400 bg-white/90 p-1 text-xs opacity-60 hover:opacity-100">
      <span className="px-1 font-semibold">Leitor (dev):</span>
      {codes.map((code) => (
        <button
          key={code}
          type="button"
          tabIndex={-1}
          // Keep the focus where it is: the burst must land on the focused element.
          onMouseDown={(event) => event.preventDefault()}
          onPointerUp={(event) => event.stopPropagation()}
          onClick={() => void simulateScan(code)}
          className="rounded border border-slate-300 px-1.5 py-0.5 hover:bg-slate-100"
        >
          {code}
        </button>
      ))}
    </div>
  );
}
