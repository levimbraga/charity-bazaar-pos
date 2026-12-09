import { useEffect, useId, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { Button } from '../../components/Button';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { parseCount } from '../../components/count';
import { CountField } from '../../components/CountField';
import { setShowStoreNameOnLabels } from '../../db/repo/settingsRepo';
import { InvalidTemplateError } from '@charity-bazaar-pos/domain/errors';
import {
  MAX_FULL_SHEETS,
  MAX_LOOSE_LABELS,
  designLabel,
  labelsPerSheet,
  paginateLabels,
  templateProblems,
  type LabelJob,
} from '@charity-bazaar-pos/domain/labels';
import type { LabelTemplate, PriceTier } from '@charity-bazaar-pos/domain/types';
import { useAppSettings } from '../../hooks/useAppSettings';
import { useStoreName } from '../../hooks/useTagSettings';
import { useTemplates } from '../../hooks/useTemplates';
import { useTiers } from '../../hooks/useTiers';
import { encodeCode128 } from '../../lib/code128';
import { LabelSheet } from './LabelSheet';
import { loadPrintJob, savePrintJob } from './printJob';

export const PRINT_SCALE_HINT =
  'Na janela de impressão, use Escala 100% / Tamanho real e desligue "Ajustar à página".';

/** Why the labels of this template cannot be printed; empty when everything fits. */
function printProblems(template: LabelTemplate, showStoreName: boolean): string[] {
  const problems = templateProblems(template);
  if (problems.length > 0) return problems;
  try {
    designLabel(template, encodeCode128('BZ000').length, { showStoreName });
    return [];
  } catch (error) {
    if (error instanceof InvalidTemplateError) return error.problems;
    throw error;
  }
}

function sheets(count: number): string {
  return `${count} ${count === 1 ? 'folha' : 'folhas'}`;
}

function labels(count: number): string {
  return `${count} ${count === 1 ? 'etiqueta' : 'etiquetas'}`;
}

function Builder({
  tiers,
  templates,
  showStoreName,
}: {
  tiers: PriceTier[];
  templates: LabelTemplate[];
  showStoreName: boolean;
}) {
  const navigate = useNavigate();
  const storeName = useStoreName();
  const templateSelectId = useId();
  const [saved] = useState(loadPrintJob);
  const activeTiers = useMemo(() => tiers.filter((tier) => tier.active), [tiers]);
  const tierById = useMemo(() => new Map(tiers.map((tier) => [tier.id, tier])), [tiers]);

  const [templateId, setTemplateId] = useState(saved?.templateId ?? templates[0]?.id ?? '');
  const template = templates.find((item) => item.id === templateId) ?? templates[0];
  const [queue, setQueue] = useState<LabelJob[]>(() =>
    (saved?.jobs ?? []).filter((job) => tiers.some((tier) => tier.id === job.tierId)),
  );
  const [tierId, setTierId] = useState<string | null>(null);
  const [mode, setMode] = useState<'sheets' | 'loose'>('sheets');
  const [amountText, setAmountText] = useState('1');
  const [startText, setStartText] = useState(String(saved?.startAt ?? 1));
  const [cutLinesChoice, setCutLinesChoice] = useState<boolean | null>(saved?.cutLines ?? null);
  const [previewIndex, setPreviewIndex] = useState(0);
  const [queueError, setQueueError] = useState<string | null>(null);
  // Rarely changed, so it starts folded: steps 1-3 and "Imprimir" fit on a 768 px screen.
  const [sheetOptionsOpen, setSheetOptionsOpen] = useState((saved?.startAt ?? 1) !== 1);
  const [confirmClear, setConfirmClear] = useState(false);

  const perSheet = template ? labelsPerSheet(template) : 1;
  const startAt = parseCount(startText, 1, perSheet) ?? 1;
  // Plain paper to cut out needs cut lines; die-cut label sheets do not.
  const cutLines = cutLinesChoice ?? /recortar/i.test(template?.name ?? '');
  const problems = useMemo(
    () => (template ? printProblems(template, showStoreName) : ['Nenhum modelo de etiqueta.']),
    [template, showStoreName],
  );
  const total = queue.reduce((sum, job) => sum + job.count, 0);
  const pages = useMemo(
    () => (problems.length === 0 ? paginateLabels(queue, perSheet, startAt) : []),
    [problems, queue, perSheet, startAt],
  );
  const shownIndex = Math.min(previewIndex, Math.max(0, pages.length - 1));
  const maxLabels = MAX_FULL_SHEETS * perSheet;

  // Keep the queue so it is still here after printing or visiting another screen.
  useEffect(() => {
    if (!template) return;
    savePrintJob({ kind: 'labels', templateId: template.id, startAt, jobs: queue, cutLines });
  }, [template, startAt, queue, cutLines]);

  if (!template) return null;

  function addToQueue() {
    setQueueError(null);
    if (!tierId) {
      setQueueError('Escolha primeiro o valor da etiqueta.');
      return;
    }
    const amount = parseCount(
      amountText,
      1,
      mode === 'sheets' ? MAX_FULL_SHEETS : MAX_LOOSE_LABELS,
    );
    if (amount === null) {
      setQueueError(
        mode === 'sheets'
          ? `Digite de 1 a ${MAX_FULL_SHEETS} folhas.`
          : `Digite de 1 a ${MAX_LOOSE_LABELS} etiquetas.`,
      );
      return;
    }
    let count = amount;
    if (mode === 'sheets') {
      // "Whole sheets" first completes the sheet in progress, then adds full ones.
      const used = (startAt - 1 + total) % perSheet;
      count = used === 0 ? amount * perSheet : perSheet - used + (amount - 1) * perSheet;
    }
    if (total + count > maxLabels) {
      setQueueError(
        `A fila passaria de ${MAX_FULL_SHEETS} folhas. Imprima esta fila e depois monte outra.`,
      );
      return;
    }
    setQueue((current) => {
      const last = current.at(-1);
      return last && last.tierId === tierId
        ? [...current.slice(0, -1), { tierId, count: last.count + count }]
        : [...current, { tierId, count }];
    });
    setPreviewIndex(Number.MAX_SAFE_INTEGER); // show the sheet that just received labels
  }

  function print(kind: 'labels' | 'alignment') {
    if (!template) return;
    savePrintJob({ kind, templateId: template.id, startAt, jobs: queue, cutLines });
    void navigate('/etiquetas/imprimir', { state: { autoPrint: true } });
  }

  const previewSlots = (pages[shownIndex] ?? []).map((id) =>
    id ? (tierById.get(id) ?? null) : null,
  );

  return (
    <section className="grid min-h-0 flex-1 gap-4 p-4 lg:grid-cols-[minmax(0,1fr)_auto]">
      <div className="flex min-h-0 flex-col gap-2">
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-1 pb-1">
          <div className="flex flex-wrap items-center justify-between gap-x-4">
            <h1 className="text-2xl font-bold">Etiquetas</h1>
            <Link to="/etiquetas/arte" className="text-link text-lg">
              Arte para a gráfica (tags)
            </Link>
          </div>

          <div>
            <h2 className="mb-1.5 text-lg font-bold">1. Escolha o valor</h2>
            {activeTiers.length === 0 ? (
              <p className="text-muted">
                Nenhuma faixa de preço ativa.{' '}
                <Link to="/config" className="text-link">
                  Cadastre em Configurações
                </Link>
                .
              </p>
            ) : (
              <div className="grid grid-cols-4 gap-2" role="group" aria-label="Valor da etiqueta">
                {activeTiers.map((tier) => (
                  <button
                    key={tier.id}
                    type="button"
                    aria-pressed={tierId === tier.id}
                    onClick={() => {
                      setTierId(tier.id);
                      setQueueError(null);
                    }}
                    className={`tier-bg-${tier.colorKey} money min-h-14 rounded-lg px-2 text-2xl font-bold text-white hover:brightness-110 ${
                      tierId === tier.id ? 'outline-4 outline-offset-2 outline-ink' : ''
                    }`}
                  >
                    {tierId === tier.id && <span aria-hidden="true">✓ </span>}
                    {tier.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div>
            <h2 className="mb-1.5 text-lg font-bold">2. Quantas?</h2>
            <div className="flex flex-wrap items-end gap-3">
              <div role="group" aria-label="Tipo de quantidade" className="flex gap-1">
                {(
                  [
                    ['sheets', 'Folhas inteiras'],
                    ['loose', 'Etiquetas avulsas'],
                  ] as const
                ).map(([value, text]) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={mode === value}
                    onClick={() => {
                      setMode(value);
                      setAmountText(value === 'sheets' ? '1' : '10');
                      setQueueError(null);
                    }}
                    className={`min-h-12 rounded-lg border-2 px-3 font-semibold ${
                      mode === value
                        ? 'border-primary bg-primary text-white'
                        : 'border-slate-400 bg-white hover:bg-slate-100'
                    }`}
                  >
                    {text}
                  </button>
                ))}
              </div>
              <CountField
                label={
                  mode === 'sheets'
                    ? `Folhas (1 a ${MAX_FULL_SHEETS})`
                    : `Etiquetas (1 a ${MAX_LOOSE_LABELS})`
                }
                value={amountText}
                onChange={(text) => {
                  setAmountText(text);
                  setQueueError(null);
                }}
                min={1}
                max={mode === 'sheets' ? MAX_FULL_SHEETS : MAX_LOOSE_LABELS}
              />
              <Button variant="primary" size="md" onClick={addToQueue}>
                Adicionar à fila
              </Button>
            </div>
            {queueError && (
              <p role="alert" className="mt-2 font-semibold text-danger">
                {queueError}
              </p>
            )}
          </div>

          <div>
            <h2 className="mb-1.5 text-lg font-bold">3. Fila de impressão</h2>
            {queue.length === 0 ? (
              <p className="rounded-lg border border-dashed border-slate-400 px-3 py-3 text-muted">
                A fila está vazia. Escolha um valor e toque em “Adicionar à fila”. Dá para misturar
                valores na mesma folha.
              </p>
            ) : (
              <>
                <ul className="flex flex-wrap gap-2">
                  {queue.map((job, index) => {
                    const tier = tierById.get(job.tierId);
                    return (
                      <li
                        key={`${job.tierId}-${index}`}
                        className="flex items-center gap-1 rounded-lg border border-slate-400 bg-white pl-3 text-lg"
                      >
                        <span>
                          <strong>{job.count}</strong> de <strong>{tier?.label ?? '?'}</strong>
                        </span>
                        <button
                          type="button"
                          aria-label={`Tirar da fila: ${job.count} de ${tier?.label ?? '?'}`}
                          onClick={() =>
                            setQueue((current) =>
                              current.filter((_, position) => position !== index),
                            )
                          }
                          className="inline-flex size-12 items-center justify-center rounded-lg text-xl text-danger hover:bg-red-50"
                        >
                          ✕
                        </button>
                      </li>
                    );
                  })}
                </ul>
                <p className="mt-1.5 flex flex-wrap items-center gap-x-4 text-lg">
                  <span>
                    Total: <strong>{labels(total)}</strong> em{' '}
                    <strong>{sheets(pages.length)}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => (queue.length > 1 ? setConfirmClear(true) : setQueue([]))}
                    className="text-link"
                  >
                    Limpar fila
                  </button>
                </p>
              </>
            )}
          </div>

          <div>
            <div className="flex items-center gap-x-3">
              <h2 className="shrink-0 text-lg font-bold">4. Folha</h2>
              <p className="min-w-0 truncate text-lg">
                {template.name}
                {startAt > 1 && ` · começa na etiqueta ${startAt}`}
              </p>
              <button
                type="button"
                aria-expanded={sheetOptionsOpen || problems.length > 0}
                onClick={() => setSheetOptionsOpen((current) => !current)}
                className="text-link shrink-0"
              >
                {sheetOptionsOpen || problems.length > 0 ? 'Esconder opções' : 'Mudar opções'}
              </button>
            </div>
            {(sheetOptionsOpen || problems.length > 0) && (
              <div className="mt-1.5">
                <div className="flex flex-wrap items-end gap-4">
                  <div className="min-w-0">
                    <label htmlFor={templateSelectId} className="mb-1 block font-semibold">
                      Modelo da folha
                    </label>
                    <select
                      id={templateSelectId}
                      value={template.id}
                      onChange={(event) => {
                        setTemplateId(event.target.value);
                        setCutLinesChoice(null);
                        setStartText('1');
                      }}
                      className="min-h-12 max-w-full rounded-lg border-2 border-slate-400 px-2 text-lg"
                    >
                      {templates.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <CountField
                    label="Começar na etiqueta nº"
                    value={startText}
                    onChange={setStartText}
                    min={1}
                    max={perSheet}
                    hint={`De 1 a ${perSheet}. Use para aproveitar uma folha já começada.`}
                  />
                </div>
                <div className="mt-2 flex flex-wrap gap-x-6 gap-y-1">
                  <label className="flex min-h-11 items-center gap-2">
                    <input
                      type="checkbox"
                      className="size-6"
                      checked={showStoreName}
                      onChange={(event) => void setShowStoreNameOnLabels(event.target.checked)}
                    />
                    Mostrar “{storeName}” na etiqueta
                  </label>
                  <label className="flex min-h-11 items-center gap-2">
                    <input
                      type="checkbox"
                      className="size-6"
                      checked={cutLines}
                      onChange={(event) => setCutLinesChoice(event.target.checked)}
                    />
                    Linhas para recortar (papel comum)
                  </label>
                </div>
                <p className="mt-1 text-muted">
                  Confira as medidas na embalagem da sua folha de etiquetas (ex.: Pimaco).{' '}
                  <Link to="/config" className="text-link">
                    Ajustar medidas em Configurações
                  </Link>
                </p>
              </div>
            )}
          </div>

          {problems.length > 0 && (
            <div
              role="alert"
              className="rounded-lg border-2 border-danger bg-red-50 px-4 py-3 text-danger"
            >
              <p className="font-bold">Este modelo não pode ser impresso:</p>
              <ul className="list-disc pl-5">
                {problems.map((problem) => (
                  <li key={problem}>{problem}</li>
                ))}
              </ul>
            </div>
          )}
        </div>

        {/* Always visible: the operator never has to scroll to find "Imprimir". */}
        <div className="shrink-0 space-y-1 border-t border-slate-400 pt-2">
          <div className="flex flex-wrap items-center gap-3">
            <Button
              variant="success"
              size="lg"
              disabled={queue.length === 0 || problems.length > 0}
              onClick={() => print('labels')}
            >
              Imprimir {queue.length > 0 ? sheets(pages.length) : ''}
            </Button>
            <Button
              className="min-h-14 px-3"
              disabled={templateProblems(template).length > 0}
              onClick={() => print('alignment')}
            >
              Imprimir folha de teste de alinhamento
            </Button>
          </div>
          <p className="text-sm text-muted">{PRINT_SCALE_HINT}</p>
        </div>
      </div>

      <aside aria-label="Prévia da folha" className="flex min-h-0 flex-col items-center gap-2">
        {problems.length === 0 && (
          <LabelSheet
            template={template}
            slots={previewSlots}
            showStoreName={showStoreName}
            cutLines={cutLines}
            preview
            className="h-[31rem] w-auto max-w-full border border-slate-400 xl:h-[calc(100vh-10.5rem)]"
          />
        )}
        {pages.length > 1 ? (
          <div className="flex items-center gap-2">
            <Button
              disabled={shownIndex === 0}
              onClick={() => setPreviewIndex(shownIndex - 1)}
              aria-label="Folha anterior"
              className="min-w-12"
            >
              ‹
            </Button>
            <span className="font-semibold">
              Folha {shownIndex + 1} de {pages.length}
            </span>
            <Button
              disabled={shownIndex >= pages.length - 1}
              onClick={() => setPreviewIndex(shownIndex + 1)}
              aria-label="Próxima folha"
              className="min-w-12"
            >
              ›
            </Button>
          </div>
        ) : (
          <p className="text-muted">
            {pages.length === 1 ? 'Prévia da folha (1 de 1)' : 'Prévia da folha (vazia)'}
          </p>
        )}
      </aside>

      {confirmClear && (
        <ConfirmDialog
          title="Limpar a fila de impressão?"
          confirmLabel="Limpar fila"
          danger
          onCancel={() => setConfirmClear(false)}
          onConfirm={() => {
            setQueue([]);
            setConfirmClear(false);
          }}
        >
          As {labels(total)} da fila serão tiradas. Nada foi impresso ainda.
        </ConfirmDialog>
      )}
    </section>
  );
}

export default function EtiquetasPage() {
  const tiers = useTiers();
  const templates = useTemplates();
  const settings = useAppSettings();
  if (!tiers || !templates || !settings) return null;
  return (
    <Builder tiers={tiers} templates={templates} showStoreName={settings.showStoreNameOnLabels} />
  );
}
