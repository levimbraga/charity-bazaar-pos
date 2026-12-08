import { useEffect, useState } from 'react';
import { PinPad } from '../../components/PinPad';
import { isDefaultPin, verifyPin } from '../../db/repo/settingsRepo';
import { useAppSettings } from '../../hooks/useAppSettings';
import { useTemplates } from '../../hooks/useTemplates';
import { useTiers } from '../../hooks/useTiers';
import { DEFAULT_PIN } from '../../lib/pin';
import { BackupSection } from './BackupSection';
import { PIN_DISCLAIMER, PinSection } from './PinSection';
import { RegisterSection } from './RegisterSection';
import { TemplatesSection } from './TemplatesSection';
import { TiersSection } from './TiersSection';

const SECTIONS = [
  ['tiers', 'Faixas de preço'],
  ['register', 'Caixa'],
  ['templates', 'Modelos de etiqueta'],
  ['backup', 'Backup'],
  ['pin', 'PIN'],
] as const;
type SectionKey = (typeof SECTIONS)[number][0];

function PinGate({ defaultPin, onUnlock }: { defaultPin: boolean; onUnlock: () => void }) {
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  async function check(candidate: string) {
    setChecking(true);
    const ok = await verifyPin(candidate);
    setChecking(false);
    if (ok) {
      onUnlock();
    } else {
      setPin('');
      setError('PIN incorreto. Tente de novo.');
    }
  }

  return (
    <section className="flex flex-1 flex-col items-center justify-center gap-2 p-4 text-center">
      <h1 className="text-3xl font-bold">Configurações</h1>
      <PinPad
        label="Digite o PIN de 4 números"
        value={pin}
        onChange={(next) => {
          setPin(next);
          setError(null);
        }}
        onComplete={(candidate) => void check(candidate)}
        error={error}
        disabled={checking}
        autoFocus
      />
      {defaultPin && (
        <p className="rounded-lg border border-amber-600 bg-amber-50 px-3 py-1.5 text-amber-950">
          O PIN inicial é <strong>{DEFAULT_PIN}</strong>.
        </p>
      )}
      <p className="max-w-md text-sm text-muted">{PIN_DISCLAIMER}</p>
    </section>
  );
}

export default function ConfigPage() {
  const tiers = useTiers();
  const templates = useTemplates();
  const settings = useAppSettings();
  const [unlocked, setUnlocked] = useState(false);
  const [section, setSection] = useState<SectionKey>('tiers');
  const [defaultPin, setDefaultPin] = useState<boolean | null>(null);
  const [pinVersion, setPinVersion] = useState(0);

  useEffect(() => {
    let alive = true;
    void isDefaultPin().then((value) => alive && setDefaultPin(value));
    return () => {
      alive = false;
    };
  }, [pinVersion]);

  if (!tiers || !templates || !settings || defaultPin === null) return null;
  if (!unlocked) return <PinGate defaultPin={defaultPin} onUnlock={() => setUnlocked(true)} />;

  return (
    <div className="flex min-h-0 flex-1">
      <nav
        aria-label="Seções das configurações"
        className="flex w-60 shrink-0 flex-col gap-1 border-r border-line bg-white p-3"
      >
        <h1 className="mb-2 px-1 text-2xl font-bold">Configurações</h1>
        {SECTIONS.map(([key, name]) => (
          <button
            key={key}
            type="button"
            aria-current={section === key ? 'page' : undefined}
            onClick={() => setSection(key)}
            className={`min-h-12 rounded-lg px-3 text-left text-lg font-semibold ${
              section === key ? 'bg-primary text-white' : 'hover:bg-slate-100'
            }`}
          >
            {name}
          </button>
        ))}
      </nav>
      <div className="min-h-0 min-w-0 flex-1 overflow-y-auto p-4">
        {defaultPin && section !== 'pin' && (
          <p className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border-2 border-amber-600 bg-amber-50 px-4 py-2 text-lg font-semibold text-amber-950">
            Troque o PIN padrão ({DEFAULT_PIN}).
            <button
              type="button"
              onClick={() => setSection('pin')}
              className="min-h-10 rounded px-2 underline"
            >
              Trocar agora
            </button>
          </p>
        )}
        {section === 'tiers' && <TiersSection tiers={tiers} />}
        {section === 'register' && <RegisterSection settings={settings} />}
        {section === 'templates' && <TemplatesSection templates={templates} tiers={tiers} />}
        {section === 'backup' && <BackupSection />}
        {section === 'pin' && <PinSection onChanged={() => setPinVersion((value) => value + 1)} />}
      </div>
    </div>
  );
}
