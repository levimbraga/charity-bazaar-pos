/**
 * Asks the browser to keep our IndexedDB data even under storage pressure.
 * Returns null when the API does not exist (old browsers, tests).
 */
export async function requestPersistentStorage(): Promise<boolean | null> {
  if (typeof navigator === 'undefined' || !navigator.storage?.persist) return null;
  try {
    if (await navigator.storage.persisted()) return true;
    return await navigator.storage.persist();
  } catch (error) {
    console.error('storage.persist() failed', error);
    return null;
  }
}

export interface StorageUsage {
  usageBytes: number;
  quotaBytes: number;
}

export async function getStorageUsage(): Promise<StorageUsage | null> {
  if (typeof navigator === 'undefined' || !navigator.storage?.estimate) return null;
  try {
    const { usage = 0, quota = 0 } = await navigator.storage.estimate();
    return { usageBytes: usage, quotaBytes: quota };
  } catch {
    return null;
  }
}
