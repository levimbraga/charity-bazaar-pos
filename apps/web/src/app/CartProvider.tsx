import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { getDraft, saveDraft } from '../db/repo/draftRepo';
import { finalizeSale, undoSale } from '../db/repo/salesRepo';
import { emptyCart } from '@charity-bazaar-pos/domain/cart';
import type { Cart, ISODateTime, Sale, UUID } from '@charity-bazaar-pos/domain/types';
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

  /**
   * Non-null while a finalize or undo is being written. Cart changes made in
   * those few milliseconds (a label read right after "Desfazer", for example)
   * wait here and are applied to the cart that results from the operation, so
   * a late draft write can never resurrect a sold cart or drop a piece.
   */
  const deferred = useRef<((cart: Cart) => Cart)[] | null>(null);
  const operation = useRef<Promise<unknown>>(Promise.resolve());
  const operationsWaiting = useRef(0);
  const finalizing = useRef<Promise<Sale> | null>(null);

  const apply = useCallback<CartApi['apply']>(
    (change) => {
      if (deferred.current) {
        deferred.current.push(change);
        return cartRef.current;
      }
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

  /** Runs one database operation on the cart at a time, after every pending draft write. */
  const exclusive = useCallback(
    <T,>(run: () => Promise<T>): Promise<T> => {
      // From this very moment cart changes wait (not only once the operation starts).
      deferred.current ??= [];
      operationsWaiting.current += 1;
      const result = operation.current.then(async () => {
        try {
          await writes.current;
          return await run();
        } finally {
          operationsWaiting.current -= 1;
          if (operationsWaiting.current === 0) {
            const waiting = deferred.current ?? [];
            deferred.current = null;
            for (const change of waiting) apply(change);
          }
        }
      });
      operation.current = result.catch(() => undefined);
      return result;
    },
    [apply],
  );

  const finalize = useCallback<CartApi['finalize']>(
    (now: ISODateTime) => {
      // A second call while the first is being saved (double click, Enter twice) is the same sale.
      if (finalizing.current) return finalizing.current;
      const result = exclusive(async () => {
        const sale = await finalizeSale(cartRef.current, now); // clears the draft in the same transaction
        set(emptyCart());
        setRecovered(false);
        return sale;
      }).finally(() => {
        finalizing.current = null;
      });
      finalizing.current = result;
      return result;
    },
    [exclusive, set],
  );

  const undo = useCallback<CartApi['undo']>(
    (saleId: UUID, now: ISODateTime) =>
      exclusive(async () => {
        const restored = await undoSale(saleId, now); // writes the draft in the same transaction
        set(restored);
        return restored;
      }),
    [exclusive, set],
  );

  const dismissRecovered = useCallback(() => setRecovered(false), []);

  const api = useMemo<CartApi>(
    () => ({ ready, cart, recovered, dismissRecovered, draftSaveFailed, apply, finalize, undo }),
    [ready, cart, recovered, dismissRecovered, draftSaveFailed, apply, finalize, undo],
  );

  return <CartContext.Provider value={api}>{children}</CartContext.Provider>;
}
