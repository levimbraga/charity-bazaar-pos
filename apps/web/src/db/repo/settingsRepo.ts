import { PIN_SALT, type SharedSettings } from '@charity-bazaar-pos/domain/sync';
import type { ISODateTime, Setting } from '@charity-bazaar-pos/domain/types';
import { DEFAULT_PIN, hashPin } from '../../lib/pin';
import { db } from '../schema';

export const SETTING_KEYS = {
  seeded: 'seeded',
  soundEnabled: 'soundEnabled',
  /** Phase 1 PIN of this computer; used only while the coordination has not chosen one. */
  pinHash: 'pinHash',
  lastBackupAt: 'lastBackupAt',
  storagePersisted: 'storagePersisted',
  showStoreNameOnLabels: 'showStoreNameOnLabels',
  /** Who this computer is for the server: `{ terminal, token }` (terminalRepo). */
  identity: 'identity',
  /** Who is at the register and on which cash day (terminalRepo). */
  operator: 'operator',
  /** Settings managed in the admin panel, as last received. */
  shared: 'shared',
  syncCursor: 'syncCursor',
  lastSyncAt: 'lastSyncAt',
  clockOffsetMs: 'clockOffsetMs',
  /** Why the server refuses this terminal ('revoked'), or absent. */
  syncBlocked: 'syncBlocked',
} as const;

export { PIN_SALT };

export async function getSetting<T>(key: string, fallback: T): Promise<T> {
  const record = await db.settings.get(key);
  return record === undefined ? fallback : (record.value as T);
}

export async function setSetting(key: string, value: unknown): Promise<void> {
  await db.settings.put({ key, value });
}

export async function listSettings(): Promise<Setting[]> {
  return db.settings.toArray();
}

export interface AppSettings {
  soundEnabled: boolean;
  lastBackupAt: ISODateTime | null;
  storagePersisted: boolean | null;
  showStoreNameOnLabels: boolean;
}

export async function getAppSettings(): Promise<AppSettings> {
  const all = new Map((await db.settings.toArray()).map((s) => [s.key, s.value]));
  const read = <T>(key: string, fallback: T): T => (all.has(key) ? (all.get(key) as T) : fallback);
  return {
    soundEnabled: read(SETTING_KEYS.soundEnabled, true),
    lastBackupAt: read<ISODateTime | null>(SETTING_KEYS.lastBackupAt, null),
    storagePersisted: read<boolean | null>(SETTING_KEYS.storagePersisted, null),
    showStoreNameOnLabels: read(SETTING_KEYS.showStoreNameOnLabels, true),
  };
}

export const setSoundEnabled = (enabled: boolean) => setSetting(SETTING_KEYS.soundEnabled, enabled);
export const setStoragePersisted = (granted: boolean) =>
  setSetting(SETTING_KEYS.storagePersisted, granted);
export const setShowStoreNameOnLabels = (show: boolean) =>
  setSetting(SETTING_KEYS.showStoreNameOnLabels, show);
export const markBackupDone = (now: ISODateTime) => setSetting(SETTING_KEYS.lastBackupAt, now);

export async function getSharedSettings(): Promise<SharedSettings | null> {
  return getSetting<SharedSettings | null>(SETTING_KEYS.shared, null);
}

// --- PIN (only prevents accidental changes; not real security) ---------------
// It is chosen in the admin panel and reaches every terminal by sync. Until
// then the terminal uses what it had in phase 1, or the default.

/**
 * The PIN in force (hashed), or null when none was ever set and the default
 * applies. It only reads the database, so a screen can watch it change.
 */
export async function currentPinHash(): Promise<string | null> {
  const shared = await getSharedSettings();
  if (shared && shared.pinHash !== '') return shared.pinHash;
  return getSetting<string | null>(SETTING_KEYS.pinHash, null);
}

async function storedPinHash(): Promise<string> {
  return (await currentPinHash()) ?? (await hashPin(DEFAULT_PIN));
}

export async function verifyPin(pin: string): Promise<boolean> {
  let candidate: string;
  try {
    candidate = await hashPin(pin);
  } catch {
    return false;
  }
  return candidate === (await storedPinHash());
}

export async function isDefaultPin(): Promise<boolean> {
  return verifyPin(DEFAULT_PIN);
}
