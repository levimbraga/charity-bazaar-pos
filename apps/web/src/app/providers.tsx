import { useEffect, useState, type ReactNode } from 'react';
import { ToastProvider } from '../components/Toast';
import { initDatabase } from '../db/init';
import { useAudioSetup } from '../hooks/useBeep';
import { useSingleTab } from '../hooks/useSingleTab';
import { installScanGuard } from '../lib/scanGuard';
import { syncEngine } from '../sync/engine';
import { CartProvider } from './CartProvider';

function FullScreenMessage({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <div className="max-w-xl rounded-lg border border-slate-400 bg-white p-8 text-center">
        <h1 className="text-3xl font-bold">{title}</h1>
        {children && <div className="mt-4 text-lg text-slate-700">{children}</div>}
      </div>
    </main>
  );
}

function AudioSetup() {
  useAudioSetup();
  return null;
}

type Boot = { state: 'loading' } | { state: 'ready' } | { state: 'failed'; detail: string };

/**
 * Start-up gates, in order: only one tab may run the register; the local
 * database must open. Only then the app itself is mounted and the background
 * synchronisation starts.
 */
export function Providers({ children }: { children: ReactNode }) {
  const tab = useSingleTab();
  const [boot, setBoot] = useState<Boot>({ state: 'loading' });

  useEffect(() => {
    if (tab !== 'active') return;
    let alive = true;
    installScanGuard();
    initDatabase().then(
      () => {
        if (!alive) return;
        // From here on the terminal talks to the server in the background; selling never waits for it.
        syncEngine.start();
        setBoot({ state: 'ready' });
      },
      (error: unknown) => {
        console.error('Could not open the local database', error);
        if (alive) setBoot({ state: 'failed', detail: String(error) });
      },
    );
    return () => {
      alive = false;
      syncEngine.stop();
    };
  }, [tab]);

  if (tab === 'blocked') {
    return (
      <FullScreenMessage title="O caixa já está aberto em outra aba ou janela. Use aquela.">
        <p>Feche esta aba. Se a outra for fechada, esta passa a funcionar sozinha.</p>
      </FullScreenMessage>
    );
  }
  if (boot.state === 'failed') {
    return (
      <FullScreenMessage title="Não foi possível abrir os dados deste computador">
        <p>Feche o navegador e abra de novo. Se continuar, chame a responsável.</p>
        <p className="mt-4 text-sm break-words text-muted">Detalhe técnico: {boot.detail}</p>
      </FullScreenMessage>
    );
  }
  if (tab === 'checking' || boot.state === 'loading') {
    return <p className="p-8 text-center text-lg text-muted">Carregando…</p>;
  }

  return (
    <ToastProvider>
      <AudioSetup />
      <CartProvider>{children}</CartProvider>
    </ToastProvider>
  );
}
