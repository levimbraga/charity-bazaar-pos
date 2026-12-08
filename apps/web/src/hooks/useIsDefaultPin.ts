import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { currentPinHash } from '../db/repo/settingsRepo';
import { DEFAULT_PIN, hashPin } from '../lib/pin';

/**
 * Whether the PIN is still the factory one. It follows the database: when the
 * person in charge changes the PIN in the panel, the warning goes away by itself.
 */
export function useIsDefaultPin(): boolean | undefined {
  const stored = useLiveQuery(async () => ({ hash: await currentPinHash() }), []);
  const [defaultHash, setDefaultHash] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    hashPin(DEFAULT_PIN)
      .then((hash) => alive && setDefaultHash(hash))
      .catch(() => alive && setDefaultHash(null));
    return () => {
      alive = false;
    };
  }, []);
  if (!stored || defaultHash === undefined) return undefined;
  return stored.hash === null || stored.hash === defaultHash;
}
