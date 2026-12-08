// Repository helpers behind the Configurações and Sobre screens.
import { beforeEach, describe, expect, it } from 'vitest';
import { at, resetDb } from '../test/db';
import { T0 } from '@caixa/domain/v1/test/factories';
import { addTier, emptyCart } from '@caixa/domain/cart';
import { addPayment } from '@caixa/domain/payment';
import { getBackupStatus } from './repo/backupRepo';
import { checkAllSalesIntegrity, finalizeSale } from './repo/salesRepo';
import { closeSession, openSession } from './repo/sessionsRepo';
import { markBackupDone } from './repo/settingsRepo';
import { confirmExampleTiers, listTiers } from './repo/tiersRepo';
import { db } from './schema';

const DAY = 24 * 60 * 60 * 1000;

beforeEach(resetDb);

const open = (now = T0) =>
  openSession({ registerName: 'Caixa 1', operatorName: 'Maria', openingFloatCents: 0 }, now);

async function sell(now: string) {
  const tier = (await listTiers()).find((candidate) => candidate.code === 'BZ003')!;
  return finalizeSale(addPayment(addTier(emptyCart(), tier, 'a'), { method: 'pix' }), now);
}

describe('confirmExampleTiers', () => {
  it('clears the example mark of every tier and changes nothing else', async () => {
    const before = await listTiers();
    expect(before.every((tier) => tier.isExample)).toBe(true);
    await confirmExampleTiers(at(1000));
    const after = await listTiers();
    expect(after.some((tier) => tier.isExample)).toBe(false);
    expect(after.map((tier) => [tier.code, tier.priceCents, tier.active])).toEqual(
      before.map((tier) => [tier.code, tier.priceCents, tier.active]),
    );
  });
});

describe('getBackupStatus', () => {
  it('a brand-new installation is not nagged', async () => {
    expect(await getBackupStatus(at(30 * DAY))).toEqual({ lastBackupAt: null, overdue: false });
  });

  // Whole days are counted, so a bazaar that backs up once a week is never nagged.
  it('never backed up: overdue once the first session is 8 days old', async () => {
    await open(T0);
    expect((await getBackupStatus(at(8 * DAY - 1000))).overdue).toBe(false);
    expect(await getBackupStatus(at(8 * DAY))).toEqual({
      lastBackupAt: null,
      overdue: true,
    });
  });

  it('with a backup: overdue only 8 days after it', async () => {
    await open(T0);
    await markBackupDone(at(10 * DAY));
    expect(await getBackupStatus(at(18 * DAY - 1000))).toEqual({
      lastBackupAt: at(10 * DAY),
      overdue: false,
    });
    expect((await getBackupStatus(at(18 * DAY))).overdue).toBe(true);
  });
});

describe('checkAllSalesIntegrity', () => {
  it('covers closed sessions too and reports no issue for normal sales', async () => {
    await open(T0);
    await sell(at(1000));
    await closeSession({ countedCashCents: 0 }, at(2000));
    await open(at(3000));
    await sell(at(4000));
    expect(await checkAllSalesIntegrity()).toEqual({ sales: 2, issues: [] });
  });

  it('finds a sale whose items no longer add up to its total', async () => {
    await open(T0);
    const sale = await sell(at(1000));
    await db.saleItems.where('saleId').equals(sale.id).modify({ priceCents: 1 });
    const result = await checkAllSalesIntegrity();
    expect(result.sales).toBe(1);
    expect(result.issues.length).toBeGreaterThan(0);
    expect(result.issues[0]!.saleNumber).toBe(sale.number);
  });
});
