import { createContext, useContext } from 'react';
import type { Cart, ISODateTime, Sale, UUID } from '@charity-bazaar-pos/domain/types';

export interface CartApi {
  /** False until the saved draft was read from the database. */
  ready: boolean;
  cart: Cart;
  /** The app started with a sale in progress (reload, crash, closed browser). */
  recovered: boolean;
  dismissRecovered: () => void;
  /** Saving the draft failed; the cart is still safe in memory. */
  draftSaveFailed: boolean;
  /** Applies a change to the cart and persists the draft. Returns the new cart. */
  apply: (change: (cart: Cart) => Cart) => Cart;
  /** Records the current cart as a sale. On failure the cart is left untouched. */
  finalize: (now: ISODateTime) => Promise<Sale>;
  /** Undoes the sale just made and brings its items back to the cart. */
  undo: (saleId: UUID, now: ISODateTime) => Promise<Cart>;
}

export const CartContext = createContext<CartApi | null>(null);

export function useCart(): CartApi {
  const api = useContext(CartContext);
  if (!api) throw new Error('useCart must be used inside <CartProvider>');
  return api;
}
