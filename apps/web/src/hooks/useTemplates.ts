import { useLiveQuery } from 'dexie-react-hooks';
import { listTemplates } from '../db/repo/labelTemplatesRepo';
import type { LabelTemplate } from '@caixa/domain/v1/types';

/** Label templates, default first. Undefined until loaded. */
export function useTemplates(): LabelTemplate[] | undefined {
  return useLiveQuery(listTemplates, []);
}
