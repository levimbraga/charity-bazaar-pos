import { useEffect, useRef } from 'react';
import { EmptyState } from '../../components/EmptyState';
import { TagIcon } from '../../components/icons';
import { lineSubtotal } from '@charity-bazaar-pos/domain/cart';
import type { Cart } from '@charity-bazaar-pos/domain/types';
import { formatBRL } from '../../lib/format';

const stepClass =
  'inline-flex size-12 items-center justify-center rounded-lg border border-slate-400 bg-white text-2xl font-bold hover:bg-slate-100 active:bg-slate-200';

export interface CartListProps {
  cart: Cart;
  /** Line to highlight for 600 ms (just scanned). `key` restarts the animation. */
  flash: { lineId: string; key: number } | null;
  onIncrement: (lineId: string) => void;
  onDecrement: (lineId: string) => void;
  onRemove: (lineId: string) => void;
}

export function CartList({ cart, flash, onIncrement, onDecrement, onRemove }: CartListProps) {
  const flashedRow = useRef<HTMLTableRowElement>(null);

  useEffect(() => {
    flashedRow.current?.scrollIntoView?.({ block: 'nearest' });
  }, [flash]);

  if (cart.lines.length === 0) {
    return (
      <EmptyState icon={<TagIcon />} title="Leia a primeira etiqueta para começar">
        <p>Sem etiqueta? Use os botões de valor ao lado.</p>
      </EmptyState>
    );
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <table className="w-full border-collapse text-xl">
        <thead className="sticky top-0 z-10 bg-slate-100 text-left text-base text-muted">
          <tr>
            <th scope="col" className="px-3 py-1.5 font-semibold">
              Peça
            </th>
            <th scope="col" className="px-2 py-1.5 text-center font-semibold">
              Qtd
            </th>
            <th scope="col" className="px-3 py-1.5 text-right font-semibold">
              Valor
            </th>
            <th scope="col" className="w-14">
              <span className="sr-only">Remover</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {cart.lines.map((line) => {
            const flashed = flash?.lineId === line.lineId;
            return (
              <tr
                key={flashed ? `${line.lineId}-${flash.key}` : line.lineId}
                ref={flashed ? flashedRow : undefined}
                className={`border-b border-line ${flashed ? 'line-flash' : ''}`}
              >
                <td className="px-3 py-1">
                  <span className="font-semibold">{line.label}</span>
                  {line.qty > 1 && (
                    <span className="money ml-2 text-base text-muted">
                      {line.qty} × {formatBRL(line.priceCents)}
                    </span>
                  )}
                </td>
                <td className="px-2 py-1">
                  <div className="flex items-center justify-center gap-2">
                    <button
                      type="button"
                      className={stepClass}
                      aria-label={`Diminuir ${line.label}`}
                      onClick={() => onDecrement(line.lineId)}
                    >
                      −
                    </button>
                    <span className="money w-10 text-center text-2xl font-bold">{line.qty}</span>
                    <button
                      type="button"
                      className={stepClass}
                      aria-label={`Aumentar ${line.label}`}
                      onClick={() => onIncrement(line.lineId)}
                    >
                      +
                    </button>
                  </div>
                </td>
                <td className="money px-3 py-1 text-right font-semibold">
                  {formatBRL(lineSubtotal(line))}
                </td>
                <td className="py-1 pr-2 text-right">
                  <button
                    type="button"
                    aria-label={`Remover ${line.label}`}
                    onClick={() => onRemove(line.lineId)}
                    className="inline-flex size-12 items-center justify-center rounded-lg text-2xl text-danger hover:bg-red-50"
                  >
                    ✕
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
