import { Link } from 'react-router';
import { Button } from '../../components/Button';
import { StorageProtection } from '../../components/StorageProtection';
import { setSoundEnabled, type AppSettings } from '../../db/repo/settingsRepo';
import type { Terminal } from '@charity-bazaar-pos/domain/types';
import { beepError, beepSaleDone, beepSuccess, setAudioEnabled } from '../../lib/audio';
import { formatDate } from '../../lib/format';

/** What belongs to this computer alone: its name (given in the panel) and the sounds. */
export function ComputerSection({
  settings,
  terminal,
}: {
  settings: AppSettings;
  terminal: Terminal | null;
}) {
  return (
    <section aria-labelledby="config-computer" className="max-w-2xl space-y-5">
      <h2 id="config-computer" className="text-xl font-bold">
        Este computador
      </h2>
      <div className="rounded-lg border border-line bg-white p-4 text-lg">
        {terminal ? (
          <>
            <p>
              Nome: <strong>{terminal.name}</strong> · Letra das vendas:{' '}
              <strong>{terminal.shortCode}</strong> (as vendas daqui aparecem como{' '}
              {terminal.shortCode}-1, {terminal.shortCode}-2…)
            </p>
            <p className="text-muted">
              Ligado ao bazar em {formatDate(terminal.pairedAt)}. Para trocar o nome, peça à
              responsável: é no painel, em “Computadores”.
            </p>
          </>
        ) : (
          <p>Este computador ainda não está ligado ao bazar.</p>
        )}
        <p className="mt-1">
          <Link to="/sincronizacao" className="text-link">
            Ver a sincronização
          </Link>
        </p>
      </div>

      <div className="rounded-lg border border-line bg-white p-4 text-lg">
        <h3 className="font-semibold">Armazenamento protegido</h3>
        <StorageProtection />
      </div>

      <div>
        <label className="flex min-h-12 items-center gap-3 text-lg">
          <input
            type="checkbox"
            className="size-6"
            checked={settings.soundEnabled}
            onChange={(event) => {
              setAudioEnabled(event.target.checked);
              void setSoundEnabled(event.target.checked);
            }}
          />
          Tocar som ao ler etiqueta, no erro e ao finalizar a venda
        </label>
        <div className="mt-2 flex flex-wrap gap-2">
          <Button disabled={!settings.soundEnabled} onClick={beepSuccess}>
            Ouvir: etiqueta lida
          </Button>
          <Button disabled={!settings.soundEnabled} onClick={beepError}>
            Ouvir: erro
          </Button>
          <Button disabled={!settings.soundEnabled} onClick={beepSaleDone}>
            Ouvir: venda finalizada
          </Button>
        </div>
      </div>
    </section>
  );
}
