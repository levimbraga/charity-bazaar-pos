import { useState } from 'react';
import { Button } from '../../components/Button';
import { labelsPerSheet } from '@charity-bazaar-pos/domain/labels';
import type { LabelTemplate, PriceTier } from '@charity-bazaar-pos/domain/types';
import { TemplateEditor } from '../etiquetas/TemplateEditor';

export function TemplatesSection({
  templates,
  tiers,
}: {
  templates: LabelTemplate[];
  tiers: PriceTier[];
}) {
  const [editing, setEditing] = useState<LabelTemplate | null>(null);
  const sampleTier = tiers.find((tier) => tier.active) ?? tiers[0] ?? null;

  if (editing) {
    return (
      <section aria-labelledby="config-templates">
        <h2 id="config-templates" className="mb-2 text-xl font-bold">
          {editing.id === '' ? 'Novo modelo de etiqueta' : `Modelo: ${editing.name}`}
        </h2>
        <TemplateEditor
          key={editing.id}
          template={editing}
          sampleTier={sampleTier}
          canDelete={templates.length > 1}
          onDone={() => setEditing(null)}
        />
      </section>
    );
  }

  const base = templates.find((template) => template.isDefault) ?? templates[0];
  return (
    <section aria-labelledby="config-templates">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
        <h2 id="config-templates" className="text-xl font-bold">
          Modelos de etiqueta
        </h2>
        {base && (
          <Button
            variant="primary"
            onClick={() => setEditing({ ...base, id: '', name: 'Novo modelo', isDefault: false })}
          >
            Novo modelo
          </Button>
        )}
      </div>
      <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-white">
        {templates.map((template) => (
          <li
            key={template.id}
            className="flex flex-wrap items-center justify-between gap-3 px-3 py-2"
          >
            <div>
              <p className="text-lg font-semibold">
                {template.name}
                {template.isDefault && (
                  <span className="ml-2 rounded border border-primary px-1.5 py-0.5 text-sm text-primary">
                    Padrão
                  </span>
                )}
              </p>
              <p className="text-muted">
                {labelsPerSheet(template)} etiquetas por folha ({template.columns} colunas ×{' '}
                {template.rows} linhas)
              </p>
            </div>
            <Button
              onClick={() => setEditing(template)}
              aria-label={`Editar modelo ${template.name}`}
            >
              Editar
            </Button>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-muted">
        Depois de ajustar as medidas, imprima a folha de teste de alinhamento em Etiquetas.
      </p>
    </section>
  );
}
