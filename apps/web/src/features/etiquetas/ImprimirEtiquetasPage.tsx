import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { Button } from '../../components/Button';
import { EmptyState } from '../../components/EmptyState';
import { InvalidTemplateError } from '@charity-bazaar-pos/domain/errors';
import { labelsPerSheet, paginateLabels } from '@charity-bazaar-pos/domain/labels';
import { useAppSettings } from '../../hooks/useAppSettings';
import { useTemplates } from '../../hooks/useTemplates';
import { useTiers } from '../../hooks/useTiers';
import { PRINT_SCALE_HINT } from './EtiquetasPage';
import { AlignmentSheet, LabelSheet } from './LabelSheet';
import { loadPrintJob } from './printJob';

/**
 * Print route: on paper only the sheets exist (one per page, no margins).
 * On screen it also shows a small toolbar.
 */
export default function ImprimirEtiquetasPage() {
  const tiers = useTiers();
  const templates = useTemplates();
  const settings = useAppSettings();
  const location = useLocation();
  const navigate = useNavigate();
  const [job] = useState(loadPrintJob);
  const autoPrint = (location.state as { autoPrint?: boolean } | null)?.autoPrint === true;

  const template = templates?.find((item) => item.id === job?.templateId);
  const tierById = useMemo(() => new Map((tiers ?? []).map((tier) => [tier.id, tier])), [tiers]);
  const pages = useMemo(() => {
    if (!job || !template || job.kind !== 'labels') return [];
    try {
      return paginateLabels(job.jobs, labelsPerSheet(template), job.startAt);
    } catch (error) {
      if (error instanceof InvalidTemplateError) return [];
      throw error;
    }
  }, [job, template]);

  const ready = Boolean(tiers && templates && settings);
  const hasContent = Boolean(job && template && (job.kind === 'alignment' || pages.length > 0));

  // Open the print dialog once, right after arriving from the "Imprimir" button.
  useEffect(() => {
    if (!ready || !hasContent || !autoPrint) return;
    const timer = window.setTimeout(() => {
      void navigate(location.pathname, { replace: true, state: null });
      window.print();
    }, 250);
    return () => window.clearTimeout(timer);
  }, [ready, hasContent, autoPrint, navigate, location.pathname]);

  if (!ready || !settings) return null;

  if (!job || !template || !hasContent) {
    return (
      <EmptyState title="Nada para imprimir">
        <Link to="/etiquetas" className="text-link">
          Voltar para Etiquetas
        </Link>
      </EmptyState>
    );
  }

  return (
    <section className="flex flex-col items-center gap-3 p-4 print:block print:p-0">
      <div className="no-print flex w-full max-w-[210mm] flex-wrap items-center gap-3">
        <Button variant="success" size="lg" onClick={() => window.print()}>
          Imprimir
        </Button>
        <Link
          to="/etiquetas"
          className="inline-flex min-h-14 items-center rounded-lg border border-slate-400 bg-white px-6 text-lg font-semibold hover:bg-slate-100"
        >
          Voltar para Etiquetas
        </Link>
        <p className="basis-full text-muted">
          {job.kind === 'alignment'
            ? 'Folha de teste: imprima em papel comum, coloque sobre a folha de etiquetas contra a luz e confira se as linhas batem. A régua deve medir 100 mm.'
            : `${pages.length} ${pages.length === 1 ? 'folha' : 'folhas'} para imprimir.`}{' '}
          {PRINT_SCALE_HINT}
        </p>
      </div>

      {job.kind === 'alignment' ? (
        <div className="label-page border border-slate-400 print:border-0">
          <AlignmentSheet template={template} />
        </div>
      ) : (
        pages.map((page, index) => (
          <div key={index} className="label-page border border-slate-400 print:border-0">
            <LabelSheet
              template={template}
              slots={page.map((id) => (id ? (tierById.get(id) ?? null) : null))}
              showStoreName={settings.showStoreNameOnLabels}
              cutLines={job.cutLines}
            />
          </div>
        ))
      )}
    </section>
  );
}
