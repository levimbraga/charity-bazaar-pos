import { useId, useMemo, useState } from 'react';
import { Button } from '../../components/Button';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { useToast } from '../../components/toastContext';
import { deleteTemplate, saveTemplate } from '../../db/repo/labelTemplatesRepo';
import { labelsPerSheet } from '@charity-bazaar-pos/domain/labels';
import type { LabelTemplate, PriceTier } from '@charity-bazaar-pos/domain/types';
import { encodeCode128 } from '../../lib/code128';
import { errorMessage } from '../../lib/errorMessages';
import { AlignmentSheet, LabelSheet } from './LabelSheet';
import {
  TEMPLATE_FIELDS,
  allTemplateProblems,
  fromFormValues,
  toFormValues,
  type TemplateFormValues,
} from './templateForm';

const BARCODE_MODULES = encodeCode128('BZ000').length;

/**
 * Numeric editor of a label template with a live, to-scale preview (spec 14).
 * `template.id === ''` means a new template.
 */
export function TemplateEditor({
  template,
  sampleTier,
  canDelete,
  onDone,
}: {
  template: LabelTemplate;
  /** Tier drawn on the preview labels; without one only the outlines are shown. */
  sampleTier: PriceTier | null;
  canDelete: boolean;
  /** Called after saving, deleting or giving up. */
  onDone: () => void;
}) {
  const toast = useToast();
  const formId = useId();
  const [values, setValues] = useState<TemplateFormValues>(() => toFormValues(template));
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const candidate = useMemo(() => fromFormValues(values, template.id), [values, template.id]);
  const problems = useMemo(() => allTemplateProblems(candidate, BARCODE_MODULES), [candidate]);
  const geometryOk =
    problems.length === 0 || problems.every((problem) => problem.includes('código de barras'));
  const isNew = template.id === '';

  function set<K extends keyof TemplateFormValues>(key: K, value: TemplateFormValues[K]) {
    setValues((current) => ({ ...current, [key]: value }));
    setSaveError(null);
  }

  async function save() {
    if (problems.length > 0 || busy) return;
    setBusy(true);
    try {
      const { id, ...rest } = candidate;
      await saveTemplate(isNew ? rest : { id, ...rest });
      toast.show({ kind: 'success', message: 'Modelo de etiqueta salvo.' });
      onDone();
    } catch (error) {
      console.error('Could not save the label template', error);
      setSaveError(errorMessage(error));
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    try {
      await deleteTemplate(template.id);
      toast.show({ kind: 'success', message: 'Modelo de etiqueta excluído.' });
      onDone();
    } catch (error) {
      console.error('Could not delete the label template', error);
      setSaveError(errorMessage(error));
      setConfirmDelete(false);
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_auto]">
      <form
        className="space-y-3"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <p className="rounded-lg border border-amber-600 bg-amber-50 px-3 py-2 text-amber-950">
          Confira as medidas na embalagem da sua folha de etiquetas (ex.: Pimaco) e ajuste aqui.
        </p>
        <div>
          <label htmlFor={`${formId}-name`} className="mb-1 block font-semibold">
            Nome do modelo
          </label>
          <input
            id={`${formId}-name`}
            type="text"
            maxLength={60}
            value={values.name}
            onChange={(event) => set('name', event.target.value)}
            className="min-h-12 w-full rounded-lg border-2 border-slate-400 px-3 text-lg focus:border-primary"
          />
        </div>
        <div className="grid grid-cols-2 gap-x-4 gap-y-2">
          {TEMPLATE_FIELDS.map(({ key, label, unit }) => (
            <div key={key}>
              <label htmlFor={`${formId}-${key}`} className="mb-0.5 block text-sm font-semibold">
                {label}
                {unit && <span className="font-normal text-muted"> ({unit})</span>}
              </label>
              <input
                id={`${formId}-${key}`}
                type="text"
                inputMode="decimal"
                autoComplete="off"
                value={values[key]}
                onChange={(event) =>
                  set(key, event.target.value.replace(/[^\d,.-]/g, '').slice(0, 8))
                }
                className="money min-h-11 w-full rounded-lg border-2 border-slate-400 px-3 text-lg focus:border-primary"
              />
            </div>
          ))}
        </div>
        <label className="flex min-h-11 items-center gap-2">
          <input
            type="checkbox"
            className="size-5"
            checked={values.isDefault}
            onChange={(event) => set('isDefault', event.target.checked)}
          />
          Usar este modelo como padrão
        </label>

        {problems.length > 0 ? (
          <div
            role="alert"
            className="rounded-lg border-2 border-danger bg-red-50 px-3 py-2 text-danger"
          >
            <p className="font-bold">Corrija antes de salvar:</p>
            <ul className="list-disc pl-5">
              {problems.map((problem) => (
                <li key={problem}>{problem}</li>
              ))}
            </ul>
          </div>
        ) : (
          <p className="text-success-strong">
            <span aria-hidden="true">✓ </span>
            As medidas fecham: {labelsPerSheet(candidate)} etiquetas por folha e o código de barras
            cabe.
          </p>
        )}
        {saveError && (
          <p role="alert" className="font-semibold text-danger">
            {saveError}
          </p>
        )}

        <div className="flex flex-wrap gap-3">
          <Button type="submit" variant="primary" size="lg" disabled={problems.length > 0 || busy}>
            {isNew ? 'Criar modelo' : 'Salvar modelo'}
          </Button>
          <Button size="lg" onClick={onDone}>
            Voltar sem salvar
          </Button>
          {!isNew && canDelete && (
            <Button
              variant="danger"
              size="lg"
              disabled={busy}
              onClick={() => setConfirmDelete(true)}
            >
              Excluir
            </Button>
          )}
        </div>
      </form>

      <aside aria-label="Prévia do modelo" className="flex flex-col items-center gap-1">
        {geometryOk ? (
          problems.length === 0 && sampleTier ? (
            <LabelSheet
              template={candidate}
              slots={Array.from({ length: labelsPerSheet(candidate) }, () => sampleTier)}
              showStoreName
              preview
              className="h-[32rem] w-auto max-w-full border border-slate-400"
            />
          ) : (
            <AlignmentSheet
              template={candidate}
              preview
              className="h-[32rem] w-auto max-w-full border border-slate-400"
            />
          )
        ) : (
          <p className="w-64 rounded-lg border border-dashed border-slate-400 p-4 text-center text-muted">
            A prévia aparece quando as medidas fecharem.
          </p>
        )}
        <p className="text-sm text-muted">Prévia em escala</p>
      </aside>

      {confirmDelete && (
        <ConfirmDialog
          title="Excluir este modelo?"
          confirmLabel="Excluir modelo"
          danger
          busy={busy}
          onConfirm={() => void remove()}
          onCancel={() => setConfirmDelete(false)}
        >
          <p>O modelo “{template.name}” será apagado. As etiquetas já impressas não mudam.</p>
        </ConfirmDialog>
      )}
    </div>
  );
}
