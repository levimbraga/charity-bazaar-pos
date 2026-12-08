import { Link } from 'react-router';
import { useTagSettings } from '../../hooks/useTagSettings';
import { useTiers } from '../../hooks/useTiers';
import { TagArtBuilder } from '../../tagArt/TagArtBuilder';

export default function ArteGraficaPage() {
  const tiers = useTiers();
  const settings = useTagSettings();
  if (!tiers || !settings) return null;
  return (
    <section className="min-h-0 flex-1 overflow-y-auto p-4">
      <div className="mx-auto max-w-5xl">
        <Link to="/etiquetas" className="text-link">
          ‹ Voltar para Etiquetas
        </Link>
        <h1 className="text-2xl font-bold">Arte para a gráfica</h1>
        <p className="mb-3 text-muted">
          O verso da tag, no tamanho real, com o valor e o código de barras. Cada valor é uma página
          do arquivo.
        </p>
        <TagArtBuilder tiers={tiers} settings={settings} />
      </div>
    </section>
  );
}
