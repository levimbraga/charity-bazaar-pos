import { useLiveQuery } from 'dexie-react-hooks';
import { getAppSettings, type AppSettings } from '../db/repo/settingsRepo';

export function useAppSettings(): AppSettings | undefined {
  return useLiveQuery(getAppSettings, []);
}
