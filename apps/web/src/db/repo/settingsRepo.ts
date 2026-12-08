import type { ISODateTime, Setting } from '@caixa/domain/v1/types';
import { REGISTER_NAME_MAX } from '@caixa/domain/v1/sales';
import { DEFAULT_PIN, hashPin } from '../../lib/pin';
import { db } from '../schema';

export const SETTING_KEYS = {
  seeded: 'seeded',
  registerName: 'registerName',
  soundEnabled: 'soundEnabled',
  pinHash: 'pinHash',
  lastBackupAt: 'lastBackupAt',
  storagePersisted: 'storagePersisted',
  showStoreNameOnLabels: 'showStoreNameOnLabels',
} as const;

export const DEFAULT_REGISTER_NAME = 'Caixa 1';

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
  registerName: string;
  soundEnabled: boolean;
  lastBackupAt: ISODateTime | null;
  storagePersisted: boolean | null;
  showStoreNameOnLabels: boolean;
}

export async function getAppSettings(): Promise<AppSettings> {
  const all = new Map((await db.settings.toArray()).map((s) => [s.key, s.value]));
  const read = <T>(key: string, fallback: T): T => (all.has(key) ? (all.get(key) as T) : fallback);
  return {
    registerName: read(SETTING_KEYS.registerName, DEFAULT_REGISTER_NAME),
    soundEnabled: read(SETTING_KEYS.soundEnabled, true),
    lastBackupAt: read<ISODateTime | null>(SETTING_KEYS.lastBackupAt, null),
    storagePersisted: read<boolean | null>(SETTING_KEYS.storagePersisted, null),
    showStoreNameOnLabels: read(SETTING_KEYS.showStoreNameOnLabels, true),
  };
}

export async function setRegisterName(name: string): Promise<string> {
  const clean = name.trim().slice(0, REGISTER_NAME_MAX) || DEFAULT_REGISTER_NAME;
  await setSetting(SETTING_KEYS.registerName, clean);
  return clean;
}

export const setSoundEnabled = (enabled: boolean) => setSetting(SETTING_KEYS.soundEnabled, enabled);
export const setStoragePersisted = (granted: boolean) =>
  setSetting(SETTING_KEYS.storagePersisted, granted);
export const setShowStoreNameOnLabels = (show: boolean) =>
  setSetting(SETTING_KEYS.showStoreNameOnLabels, show);
export const markBackupDone = (now: ISODateTime) => setSetting(SETTING_KEYS.lastBackupAt, now);

// --- PIN (only prevents accidental changes; not real security) ---------------

export async function verifyPin(pin: string): Promise<boolean> {
  const stored = await getSetting<string | null>(SETTING_KEYS.pinHash, null);
  let candidate: string;
  try {
    candidate = await hashPin(pin);
  } catch {
    return false;
  }
  return candidate === (stored ?? (await hashPin(DEFAULT_PIN)));
}

/** Throws InvalidPinError unless the PIN has exactly 4 digits. */
export async function changePin(newPin: string): Promise<void> {
  await setSetting(SETTING_KEYS.pinHash, await hashPin(newPin));
}

export async function isDefaultPin(): Promise<boolean> {
  return verifyPin(DEFAULT_PIN);
}
