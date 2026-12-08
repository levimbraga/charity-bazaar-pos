import { DEFAULT_CONTACTS, DEFAULT_TAG_SIZE } from '@caixa/domain/sync';
import { useLiveQuery } from 'dexie-react-hooks';
import { getSharedSettings } from '../db/repo/settingsRepo';
import type { TagSettings } from '../tagArt/buildTag';

async function readTagSettings(): Promise<TagSettings> {
  return (
    (await getSharedSettings()) ?? {
      contacts: DEFAULT_CONTACTS,
      tagWidthMm: DEFAULT_TAG_SIZE.widthMm,
      tagHeightMm: DEFAULT_TAG_SIZE.heightMm,
    }
  );
}

/** Contacts and size of the tag, as chosen in the admin panel. Undefined until loaded. */
export function useTagSettings(): TagSettings | undefined {
  return useLiveQuery(readTagSettings, []);
}
