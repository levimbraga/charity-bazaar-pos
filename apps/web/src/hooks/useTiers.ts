import { useLiveQuery } from 'dexie-react-hooks';
import { listTiers } from '../db/repo/tiersRepo';
import type { PriceTier } from '@charity-bazaar-pos/domain/types';

/** Every tier (active or not), ordered. Undefined until loaded. */
export function useTiers(): PriceTier[] | undefined {
  return useLiveQuery(listTiers, []);
}
