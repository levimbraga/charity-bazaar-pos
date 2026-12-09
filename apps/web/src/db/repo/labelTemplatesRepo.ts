import { InvalidTemplateError } from '@charity-bazaar-pos/domain/errors';
import { validateTemplate } from '@charity-bazaar-pos/domain/labels';
import type { LabelTemplate } from '@charity-bazaar-pos/domain/types';
import { db, newId } from '../schema';

/** Default first, then by name. */
export async function listTemplates(): Promise<LabelTemplate[]> {
  const templates = await db.labelTemplates.toArray();
  return templates.sort(
    (a, b) => Number(b.isDefault) - Number(a.isDefault) || a.name.localeCompare(b.name, 'pt-BR'),
  );
}

/** Creates (no id) or updates a template after validating its geometry. */
export async function saveTemplate(
  template: Omit<LabelTemplate, 'id'> & { id?: string },
): Promise<LabelTemplate> {
  const record: LabelTemplate = {
    ...template,
    id: template.id ?? newId(),
    name: template.name.trim(),
  };
  validateTemplate(record);
  return db.transaction('rw', db.labelTemplates, async () => {
    const others = (await db.labelTemplates.toArray()).filter((t) => t.id !== record.id);
    if (record.isDefault) {
      await Promise.all(
        others
          .filter((t) => t.isDefault)
          .map((t) => db.labelTemplates.update(t.id, { isDefault: false })),
      );
    } else if (!others.some((t) => t.isDefault)) {
      record.isDefault = true; // there is always exactly one default
    }
    await db.labelTemplates.put(record);
    return record;
  });
}

export async function deleteTemplate(id: string): Promise<void> {
  return db.transaction('rw', db.labelTemplates, async () => {
    const template = await db.labelTemplates.get(id);
    if (!template) return;
    if ((await db.labelTemplates.count()) <= 1) {
      throw new InvalidTemplateError(['É preciso manter pelo menos um modelo.']);
    }
    await db.labelTemplates.delete(id);
    if (template.isDefault) {
      const [first] = await db.labelTemplates.toArray();
      if (first) await db.labelTemplates.update(first.id, { isDefault: true });
    }
  });
}
