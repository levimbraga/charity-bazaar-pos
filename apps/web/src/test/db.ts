// Helpers for integration tests on fake-indexeddb.
import 'fake-indexeddb/auto';
import { T0 } from '@charity-bazaar-pos/domain/test/factories';
import type { ServerCashDay } from '@charity-bazaar-pos/domain/sync';
import type {
  ISODateTime,
  PriceTier,
  Terminal,
  TierColorKey,
} from '@charity-bazaar-pos/domain/types';
import { openDay } from '../db/repo/cashDaysRepo';
import { saveIdentity } from '../db/repo/terminalRepo';
import { db } from '../db/schema';
import { seedIfNeeded } from '../db/seed';

/** Fresh, seeded database of a computer that was never paired. Call in beforeEach. */
export async function resetDb(): Promise<void> {
  await db.delete();
  await db.open();
  await seedIfNeeded();
}

export const at = (msAfterT0: number): string => new Date(Date.parse(T0) + msAfterT0).toISOString();

export const TERMINAL_A: Terminal = {
  id: 'term-0000000a',
  name: 'Caixa 1',
  shortCode: 'A',
  active: true,
  pairedAt: T0,
};
export const TERMINAL_B: Terminal = {
  ...TERMINAL_A,
  id: 'term-0000000b',
  name: 'Caixa 2',
  shortCode: 'B',
};

const OFFICIAL: readonly [code: string, priceCents: number, colorKey: TierColorKey][] = [
  ['BZ001', 500, 'blue'],
  ['BZ002', 1000, 'red'],
  ['BZ003', 1500, 'green'],
  ['BZ004', 2000, 'purple'],
  ['BZ005', 3000, 'orange'],
];

const tiersOf = (
  list: readonly (readonly [code: string, priceCents: number, colorKey: TierColorKey])[],
): PriceTier[] =>
  list.map(([code, priceCents, colorKey], index) => ({
    id: `tier-${code.toLowerCase()}`,
    code,
    label: `R$ ${priceCents / 100}`,
    priceCents,
    colorKey,
    active: true,
    sortOrder: index + 1,
    isExample: false,
    createdAt: T0,
    updatedAt: T0,
    syncedAt: T0,
  }));

/** The bazaar's official tiers, as the server sends them. */
export const OFFICIAL_TIERS: PriceTier[] = tiersOf(OFFICIAL);

/**
 * Seven tiers with other prices (BZ001 = R$ 2 ... BZ007 = R$ 50), for screen
 * tests written around them. The screens do not care which tiers exist.
 */
export const SEVEN_TIERS: PriceTier[] = tiersOf([
  ['BZ001', 200, 'slate'],
  ['BZ002', 500, 'green'],
  ['BZ003', 1000, 'blue'],
  ['BZ004', 1500, 'orange'],
  ['BZ005', 2000, 'purple'],
  ['BZ006', 3000, 'red'],
  ['BZ007', 5000, 'teal'],
]);

/** Replaces the tiers of this database, as a pull would. */
export async function setTiers(tiers: readonly PriceTier[]): Promise<void> {
  await db.priceTiers.clear();
  await db.priceTiers.bulkPut([...tiers]);
}

/** Makes this database look like a paired terminal after its first sync, without a server. */
export async function pairLocally(terminal: Terminal = TERMINAL_A): Promise<void> {
  await saveIdentity({ terminal, token: `token-of-${terminal.id}` });
  await db.terminals.bulkPut([TERMINAL_A, TERMINAL_B]);
  await db.priceTiers.bulkPut(OFFICIAL_TIERS);
}

/** resetDb + pairLocally. */
export async function resetPairedDb(terminal: Terminal = TERMINAL_A): Promise<void> {
  await resetDb();
  await pairLocally(terminal);
}

/**
 * A paired terminal with the cash day of `now` open and Maria at the register.
 * Screens look at the real clock: pass `nowIso()` when a component is rendered.
 */
export async function resetSellingDb(
  now: ISODateTime = T0,
  terminal: Terminal = TERMINAL_A,
): Promise<ServerCashDay> {
  await resetPairedDb(terminal);
  return openDay({ operatorName: 'Maria', openingFloatCents: 0 }, now);
}

/** As if everything had been sent. */
export async function emptyOutbox(): Promise<void> {
  await db.outbox.clear();
}

/** As if what waits to be sent had been waiting for this long. */
export async function ageOutbox(minutes: number): Promise<void> {
  const createdAt = new Date(Date.now() - minutes * 60_000).toISOString();
  await db.outbox.toCollection().modify({ createdAt });
}
