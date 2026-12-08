import { useId, useState } from 'react';
import { Button } from '../../components/Button';
import { useToast } from '../../components/toastContext';
import { setRegisterName, setSoundEnabled, type AppSettings } from '../../db/repo/settingsRepo';
import { REGISTER_NAME_MAX } from '@caixa/domain/v1/sales';
import { beepError, beepSaleDone, beepSuccess, setAudioEnabled } from '../../lib/audio';

export function RegisterSection({ settings }: { settings: AppSettings }) {
  const toast = useToast();
  const nameId = useId();
  const [name, setName] = useState(settings.registerName);

  async function saveName() {
    const saved = await setRegisterName(name);
    setName(saved);
    toast.show({
      kind: 'success',
      message: `Nome salvo: ${saved}. Vale a partir da próxima abertura do caixa.`,
    });
  }

  return (
    <section aria-labelledby="config-register" className="max-w-xl space-y-5">
      <h2 id="config-register" className="text-xl font-bold">
        Caixa
      </h2>
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          void saveName();
        }}
      >
        <div className="min-w-64 flex-1">
          <label htmlFor={nameId} className="mb-1 block font-semibold">
            Nome deste caixa
          </label>
          <input
            id={nameId}
            type="text"
            maxLength={REGISTER_NAME_MAX}
            value={name}
            onChange={(event) => setName(event.target.value)}
            className="min-h-12 w-full rounded-lg border-2 border-slate-400 px-3 text-xl focus:border-primary"
          />
        </div>
        <Button type="submit" variant="primary" disabled={name.trim() === settings.registerName}>
          Salvar nome
        </Button>
      </form>
      <p className="-mt-4 text-sm text-muted">Aparece no alto da tela, no resumo e no CSV.</p>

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
