import {
  DEFAULT_CONTACTS,
  DEFAULT_STORE_NAME,
  DEFAULT_TAG_SIZE,
} from '@charity-bazaar-pos/domain/sync';
import {
  EMPTY_SUPPORT,
  supportOrEmpty,
  type SupportContact,
} from '@charity-bazaar-pos/domain/support';
import { useLiveQuery } from 'dexie-react-hooks';
import { getSharedSettings } from '../db/repo/settingsRepo';
import type { TagSettings } from '../tagArt/buildTag';

async function readTagSettings(): Promise<TagSettings> {
  const shared = await getSharedSettings();
  return {
    storeName: shared?.storeName || DEFAULT_STORE_NAME,
    contacts: shared?.contacts ?? DEFAULT_CONTACTS,
    tagWidthMm: shared?.tagWidthMm ?? DEFAULT_TAG_SIZE.widthMm,
    tagHeightMm: shared?.tagHeightMm ?? DEFAULT_TAG_SIZE.heightMm,
  };
}

/** Name, contacts and size of the tag, as chosen in the admin panel. Undefined until loaded. */
export function useTagSettings(): TagSettings | undefined {
  return useLiveQuery(readTagSettings, []);
}

async function readStoreName(): Promise<string> {
  return (await getSharedSettings())?.storeName || DEFAULT_STORE_NAME;
}

/** The bazaar's name, as chosen in the admin panel (Configurações). */
export function useStoreName(): string {
  return useLiveQuery(readStoreName, [], DEFAULT_STORE_NAME);
}

async function readSupport(): Promise<SupportContact> {
  return supportOrEmpty((await getSharedSettings())?.support);
}

/** Who to call when something breaks, as chosen in the admin panel. Empty until then. */
export function useSupport(): SupportContact {
  return useLiveQuery(readSupport, [], EMPTY_SUPPORT);
}
