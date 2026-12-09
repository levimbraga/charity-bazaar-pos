// Choose the prices, look at the tag, download the two files for the print shop.
// The same piece is used at the register (Etiquetas) and in the admin panel (Tags).
import { fileStamp } from '@charity-bazaar-pos/domain/dates';
import type { PriceTier } from '@charity-bazaar-pos/domain/types';
import { useMemo, useState } from 'react';
import fontUrl from '../assets/fonts/BebasNeue-Regular.ttf?url';
import { Button } from '../components/Button';
import { useToast } from '../components/toastContext';
import { nowIso } from '../lib/clock';
import { PDF_MIME, downloadBytes } from '../lib/download';
import { buildTag, settingsProblems, type TagSettings } from './buildTag';
import { TagPreview } from './TagPreview';

async function loadFont(): Promise<Uint8Array> {
  const response = await fetch(fontUrl);
  if (!response.ok) throw new Error(`font: ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}

export function TagArtBuilder({
  tiers,
  settings,
}: {
  tiers: readonly PriceTier[];
  settings: TagSettings;
}) {
  const toast = useToast();
  const { storeName } = settings;
  const active = useMemo(() => tiers.filter((tier) => tier.active), [tiers]);
  // What was left out, so that a price created later starts chosen.
  const [leftOut, setLeftOut] = useState<ReadonlySet<string>>(new Set());
  const [guides, setGuides] = useState(true);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const problems = useMemo(() => settingsProblems(settings), [settings]);
  const chosen = useMemo(() => active.filter((tier) => !leftOut.has(tier.id)), [active, leftOut]);
  const arts = useMemo(
    () =>
      problems.length > 0 ? [] : chosen.map((tier) => ({ tier, art: buildTag(tier, settings) })),
    [problems, chosen, settings],
  );
  const position = Math.max(
    0,
    arts.findIndex(({ tier }) => tier.id === previewId),
  );
  const shown = arts[position];

  function toggle(tier: PriceTier) {
    setError(null);
    const next = new Set(leftOut);
    if (next.delete(tier.id)) setPreviewId(tier.id);
    else next.add(tier.id);
    setLeftOut(next);
  }

  async function download(kind: 'art' | 'proof') {
    setBusy(true);
    setError(null);
    try {
      const [pdf, font] = await Promise.all([import('./tagPdf'), loadFont()]);
      const generatedAt = nowIso();
      const bytes =
        kind === 'art'
          ? await pdf.buildArtPdf(arts, { font, generatedAt, guides, storeName })
          : await pdf.buildProofPdf(arts, { font, generatedAt, storeName });
      downloadBytes(
        `${kind === 'art' ? 'tag-arte-grafica' : 'tag-prova-e-instrucoes'}-${fileStamp(generatedAt)}.pdf`,
        new Uint8Array(bytes),
        PDF_MIME,
      );
      toast.show({
        kind: 'success',
        message:
          kind === 'art'
            ? 'Arte baixada. Mande junto a prova e as instruções.'
            : 'Prova e instruções baixadas.',
        durationMs: 6000,
      });
    } catch {
      setError('Não deu para montar o arquivo. Recarregue a página e tente de novo.');
    } finally {
      setBusy(false);
    }
  }

  if (active.length === 0) {
    return <p className="text-lg">Nenhuma faixa de preço ativa. Crie as faixas no painel.</p>;
  }

  const blocked = busy || arts.length === 0;
  return (
    <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_auto]">
      <div className="space-y-4">
        <section>
          <div className="flex flex-wrap items-center justify-between gap-x-4">
            <h2 className="text-lg font-bold">1. Valores</h2>
            <button
              type="button"
              className="text-link"
              onClick={() =>
                setLeftOut(
                  chosen.length === active.length
                    ? new Set(active.map((tier) => tier.id))
                    : new Set(),
                )
              }
            >
              {chosen.length === active.length ? 'Desmarcar todos' : 'Marcar todos'}
            </button>
          </div>
          <div
            role="group"
            aria-label="Valores das tags"
            className="grid grid-cols-[repeat(auto-fill,minmax(7rem,1fr))] gap-2"
          >
            {active.map((tier) => {
              const on = !leftOut.has(tier.id);
              return (
                <button
                  key={tier.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => toggle(tier)}
                  className={`money min-h-12 rounded-lg border-2 px-2 text-xl font-bold ${
                    on
                      ? 'border-primary bg-primary text-white'
                      : 'border-slate-400 bg-white text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {on && <span aria-hidden="true">✓ </span>}
                  {tier.label}
                </button>
              );
            })}
          </div>
        </section>

        {problems.length > 0 && (
          <div
            role="alert"
            className="rounded-lg border-2 border-danger bg-red-50 px-4 py-3 text-danger"
          >
            <p className="font-bold">A tag não pode ser feita assim:</p>
            <ul className="list-disc pl-5">
              {problems.map((problem) => (
                <li key={problem}>{problem}</li>
              ))}
            </ul>
            <p>Quem muda os contatos e a medida é a responsável, no painel, em “Tags”.</p>
          </div>
        )}

        <section>
          <h2 className="mb-1.5 text-lg font-bold">2. Baixar os dois arquivos</h2>
          <div className="flex flex-wrap gap-3">
            <Button
              variant="primary"
              size="lg"
              disabled={blocked}
              onClick={() => void download('art')}
            >
              Baixar a arte ({chosen.length} {chosen.length === 1 ? 'valor' : 'valores'})
            </Button>
            <Button size="lg" disabled={blocked} onClick={() => void download('proof')}>
              Baixar prova e instruções
            </Button>
          </div>
          <label className="mt-1 flex min-h-11 items-center gap-2">
            <input
              type="checkbox"
              className="size-6 shrink-0"
              checked={guides}
              onChange={(event) => setGuides(event.target.checked)}
            />
            Mostrar na arte onde fica o furo (linhas vermelhas, que a gráfica desliga)
          </label>
          {busy && (
            <p role="status" className="font-semibold">
              Montando o arquivo…
            </p>
          )}
          {chosen.length === 0 && (
            <p className="font-semibold text-slate-700">Marque pelo menos um valor.</p>
          )}
          {error && (
            <p role="alert" className="font-semibold text-danger">
              {error}
            </p>
          )}
        </section>

        <section>
          <h2 className="mb-1 text-lg font-bold">3. Antes de mandar fazer</h2>
          <ol className="list-decimal space-y-1 pl-6">
            <li>Imprima a prova em tamanho real (escala 100%) e leia os códigos com o leitor.</li>
            <li>A responsável confere valores e contatos e assina a prova.</li>
            <li>Mande os dois arquivos para a gráfica. A frente da tag continua a mesma.</li>
            <li>Peça uma tag de cada valor e teste no caixa antes do lote inteiro.</li>
          </ol>
        </section>
      </div>

      {shown && (
        <aside aria-label="Prévia da tag" className="flex flex-col items-center gap-2">
          <TagPreview
            art={shown.art}
            guides={guides}
            label={`Verso da tag de ${shown.tier.label}`}
            className="h-[27rem] w-auto max-w-full border border-slate-400"
          />
          <div className="flex items-center gap-2">
            <Button
              disabled={position === 0}
              onClick={() => setPreviewId(arts[position - 1]!.tier.id)}
              aria-label="Valor anterior"
              className="min-w-12"
            >
              ‹
            </Button>
            <span className="min-w-32 text-center font-semibold" aria-live="polite">
              {shown.tier.label} ({position + 1} de {arts.length})
            </span>
            <Button
              disabled={position >= arts.length - 1}
              onClick={() => setPreviewId(arts[position + 1]!.tier.id)}
              aria-label="Próximo valor"
              className="min-w-12"
            >
              ›
            </Button>
          </div>
        </aside>
      )}
    </div>
  );
}
