// @vitest-environment jsdom
// Ordering guarantees of the cart: nothing done while a sale is being saved or
// undone may resurrect a sold cart or drop a piece (independent review finding).
import 'fake-indexeddb/auto'; // must come before anything that opens the database
import { useEffect } from 'react';
import { act, render, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { getDraft, hasDraft } from '../db/repo/draftRepo';
import { getDayData } from '../db/repo/cashDaysRepo';
import { getSaleDetail } from '../db/repo/salesRepo';
import { listTiers } from '../db/repo/tiersRepo';
import { addTier, cartTotal } from '@charity-bazaar-pos/domain/cart';
import { addPayment } from '@charity-bazaar-pos/domain/payment';
import type { PriceTier } from '@charity-bazaar-pos/domain/types';
import { SEVEN_TIERS, at, resetSellingDb, setTiers } from '../test/db';
import { CartProvider } from './CartProvider';
import { useCart } from './cartContext';
import type { CartApi } from './cartContext';

let api: CartApi;
let tiers: PriceTier[];
let dayId: string;
const salesOfDay = async () => (await getDayData(dayId)).sales;
const tier = (code: string) => tiers.find((candidate) => candidate.code === code)!;

function Probe() {
  const current = useCart();
  useEffect(() => {
    api = current;
  });
  return null;
}

beforeEach(async () => {
  dayId = (await resetSellingDb()).id;
  await setTiers(SEVEN_TIERS);
  tiers = await listTiers();
  render(
    <CartProvider>
      <Probe />
    </CartProvider>,
  );
  await waitFor(() => expect(api.ready).toBe(true));
});

const addAndPay = () =>
  act(() => {
    api.apply((cart) => addTier(cart, tier('BZ003'), 'line-1'));
    api.apply((cart) => addPayment(cart, { method: 'debit' }));
  });

describe('CartProvider ordering', () => {
  it('a piece read while the sale is being saved goes to the next sale', async () => {
    await addAndPay();
    let finalize!: Promise<unknown>;
    await act(async () => {
      finalize = api.finalize(at(1000));
      api.apply((cart) => addTier(cart, tier('BZ006'), 'line-2')); // lands mid-transaction
      await finalize;
    });

    const sales = await salesOfDay();
    expect(sales).toHaveLength(1);
    expect(sales[0]?.totalCents).toBe(1000);
    // Screen and disk agree: only the new piece, not the one already sold.
    expect(api.cart.lines.map((line) => line.priceCents)).toEqual([3000]);
    await waitFor(async () =>
      expect((await getDraft()).lines.map((line) => line.priceCents)).toEqual([3000]),
    );
  });

  it('finalize called twice at once records a single sale', async () => {
    await addAndPay();
    await act(async () => {
      const [first, second] = await Promise.all([api.finalize(at(1000)), api.finalize(at(1001))]);
      expect(second.id).toBe(first.id);
    });
    expect(await salesOfDay()).toHaveLength(1);
    expect(api.cart.lines).toEqual([]);
    expect(await hasDraft()).toBe(false);
  });

  it('a piece read while a sale is being undone is added to the restored sale', async () => {
    await addAndPay();
    let saleId = '';
    await act(async () => {
      saleId = (await api.finalize(at(1000))).id;
    });
    await act(async () => {
      const undo = api.undo(saleId, at(2000));
      api.apply((cart) => addTier(cart, tier('BZ002'), 'line-3'));
      await undo;
    });

    expect(cartTotal(api.cart)).toBe(1500);
    await waitFor(async () => expect(cartTotal(await getDraft())).toBe(1500));
    // Undone while still held back from the server: the sale is erased for real.
    expect(await getSaleDetail(saleId)).toBeUndefined();
    expect(await salesOfDay()).toHaveLength(0);
  });

  it('a failed finalize keeps the cart, including what was read meanwhile', async () => {
    await act(() => {
      api.apply((cart) => addTier(cart, tier('BZ003'), 'line-1')); // not paid: finalize must fail
    });
    await act(async () => {
      const finalize = api.finalize(at(1000));
      api.apply((cart) => addTier(cart, tier('BZ002'), 'line-2'));
      await expect(finalize).rejects.toThrow();
    });
    expect(cartTotal(api.cart)).toBe(1500);
    expect(await salesOfDay()).toHaveLength(0);
    await waitFor(async () => expect(cartTotal(await getDraft())).toBe(1500));
  });
});
