import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { getDraft, saveDraft } from '../db/repo/draftRepo';
import { finalizeSale, undoSale } from '../db/repo/salesRepo';
import { emptyCart } from '../domain/cart';
import type { Cart, ISODateTime, UUID } from '../domain/types';
import { nowIso } from '../lib/format';
import { CartContext, type CartApi } from './cartContext';

/**
 * Owns the cart of the sale in progress. Every change is written to the draft
 * table right away (queued, in order), so a reload or a crash never loses it.
 */
export function CartProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [cart, setCart] = useState<Cart>(emptyCart);
  const [recovered, setRecovered] = useState(false);
  const [draftSaveFailed, setDraftSaveFailed] = useState(false);
  const cartRef = useRef<Cart>(cart);
  /** Serializes draft writes; finalize/undo wait for it so a late write can never resurrect a sold cart. */
  const writes = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    let alive = true;
    getDraft()
      .then((draft) => {
        if (!alive) return;
        cartRef.current = draft;
        setCart(draft);
        setRecovered(draft.lines.length > 0);
        setReady(true);
      })
      .catch((error: unknown) => {
        console.error('Could not read the draft cart', error);
        if (alive) setReady(true);
      });
    return () => {
      alive = false;
    };
  }, []);

  const set = useCallback((next: Cart) => {
    cartRef.current = next;
    setCart(next);
  }, []);

  const apply = useCallback<CartApi['apply']>(
    (change) => {
      const next = change(cartRef.current);
      if (next === cartRef.current) return next;
      set(next);
      writes.current = writes.current
        .then(() => saveDraft(next, nowIso()))
        .then(
          () => setDraftSaveFailed(false),
          (error: unknown) => {
            console.error('Could not save the draft cart', error);
            setDraftSaveFailed(true);
          },
        );
      return next;
    },
    [set],
  );

  const finalize = useCallback<CartApi['finalize']>(
    async (now: ISODateTime) => {
      await writes.current;
      const sale = await finalizeSale(cartRef.current, now); // clears the draft in the same transaction
      set(emptyCart());
      setRecovered(false);
      return sale;
    },
    [set],
  );

  const undo = useCallback<CartApi['undo']>(
    async (saleId: UUID, now: ISODateTime) => {
      await writes.current;
      const restored = await undoSale(saleId, now); // writes the draft in the same transaction
      set(restored);
      return restored;
    },
    [set],
  );

  const dismissRecovered = useCallback(() => setRecovered(false), []);

  const api = useMemo<CartApi>(
    () => ({ ready, cart, recovered, dismissRecovered, draftSaveFailed, apply, finalize, undo }),
    [ready, cart, recovered, dismissRecovered, draftSaveFailed, apply, finalize, undo],
  );

  return <CartContext.Provider value={api}>{children}</CartContext.Provider>;
}
