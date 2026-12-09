import { emptyCart } from '@charity-bazaar-pos/domain/cart';
import type { Cart, ISODateTime } from '@charity-bazaar-pos/domain/types';
import { DRAFT_ID, db } from '../schema';

/** The sale in progress. Survives reloads, crashes and closing the browser. */
export async function getDraft(): Promise<Cart> {
  const record = await db.draftCart.get(DRAFT_ID);
  return record?.cart ?? emptyCart();
}

export async function saveDraft(cart: Cart, now: ISODateTime): Promise<void> {
  if (cart.lines.length === 0) {
    await db.draftCart.delete(DRAFT_ID);
    return;
  }
  await db.draftCart.put({ id: DRAFT_ID, cart, updatedAt: now });
}

export async function hasDraft(): Promise<boolean> {
  return (await db.draftCart.count()) > 0;
}
