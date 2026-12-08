import { useState } from 'react';
import { protectStorage } from '../db/storageProtection';
import { useAppSettings } from '../hooks/useAppSettings';
import { Button } from './Button';

/** Whether the browser promised not to erase the data of this computer on its own. */
export function StorageProtection() {
  const settings = useAppSettings();
  const [busy, setBusy] = useState(false);
  const [stillNo, setStillNo] = useState(false);
  if (!settings) return <>…</>;

  async function tryAgain() {
    setBusy(true);
    setStillNo((await protectStorage()) !== true);
    setBusy(false);
  }

  if (settings.storagePersisted === true) {
    return (
      <span data-testid="storage-protection" data-protected="yes">
        <span className="font-semibold text-success-strong">
          Sim: o navegador não apaga os dados sozinho.
        </span>{' '}
        Se alguém limpar os dados do navegador, o que não foi enviado se perde.
      </span>
    );
  }
  if (settings.storagePersisted === null) return <>Não foi possível verificar neste navegador.</>;
  return (
    <span data-testid="storage-protection" data-protected="no" className="block space-y-2">
      <span className="block font-semibold text-amber-800">
        Não: se faltar espaço no computador, o navegador pode apagar vendas que ainda não foram
        enviadas. Instale o aplicativo (ícone “Instalar” na barra de endereço) e tente de novo.
      </span>
      <Button disabled={busy} onClick={() => void tryAgain()}>
        Tentar proteger de novo
      </Button>
      {stillNo && (
        <span role="status" className="block">
          O navegador ainda não aceitou.
        </span>
      )}
    </span>
  );
}
