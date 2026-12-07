import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router';
import { useAnyModalOpen } from '../components/modalStack';
import { useToast } from '../components/toastContext';
import { useBackupStatus } from '../hooks/useBackupStatus';
import { useCurrentSession } from '../hooks/useCurrentSession';
import { useHotkeys } from '../hooks/useHotkeys';
import { useOnline } from '../hooks/useOnline';
import { formatTime } from '../lib/format';
import { setFallbackScanHandler } from '../lib/scanGuard';
import { useCart } from './cartContext';
import { HelpModal } from './HelpModal';
import { usePwaUpdate } from './pwa';
import { RESTORED_FLAG } from './restoredFlag';

const linkClass = ({ isActive }: { isActive: boolean }) =>
  `inline-flex min-h-12 items-center rounded-lg px-3 font-semibold whitespace-nowrap ${
    isActive ? 'bg-white text-primary' : 'text-white hover:bg-white/15'
  }`;

export function LoadingScreen() {
  return <p className="p-8 text-center text-lg text-muted">Carregando…</p>;
}

function UpdateNotice() {
  const { needRefresh, update } = usePwaUpdate();
  const { cart } = useCart();
  if (!needRefresh) return null;
  const saleInProgress = cart.lines.length > 0;
  return (
    <div className="no-print flex flex-wrap items-center justify-center gap-3 bg-amber-100 px-4 py-1.5 text-amber-950">
      <span className="font-semibold">Nova versão disponível.</span>
      <button
        type="button"
        onClick={() => void update()}
        disabled={saleInProgress}
        className="min-h-10 rounded-lg border border-amber-700 bg-white px-3 font-semibold disabled:bg-amber-50 disabled:text-amber-800/70"
      >
        Atualizar agora
      </button>
      {saleInProgress && <span>Termine a venda para atualizar.</span>}
    </div>
  );
}

function BackupNotice() {
  const status = useBackupStatus();
  const { pathname } = useLocation();
  if (!status?.overdue || pathname.startsWith('/config')) return null;
  return (
    <div className="no-print flex flex-wrap items-center justify-center gap-x-3 bg-amber-100 px-4 py-1 text-amber-950">
      <span className="font-semibold">
        {status.lastBackupAt
          ? 'Faz mais de 7 dias que não é feito um backup.'
          : 'Ainda não foi feito nenhum backup.'}
      </span>
      <Link to="/config" className="inline-flex min-h-10 items-center font-semibold underline">
        Fazer backup nas Configurações
      </Link>
    </div>
  );
}

export function Layout() {
  const { loading, session } = useCurrentSession();
  const online = useOnline();
  const anyModalOpen = useAnyModalOpen();
  const [helpOpen, setHelpOpen] = useState(false);
  const toast = useToast();

  useEffect(() => {
    if (sessionStorage.getItem(RESTORED_FLAG) === null) return;
    sessionStorage.removeItem(RESTORED_FLAG);
    toast.show({ kind: 'success', message: 'Backup restaurado.', durationMs: 8000 });
  }, [toast]);

  // A label read on a screen that does not sell: say why nothing happened.
  useEffect(() => {
    setFallbackScanHandler(() =>
      toast.show({ kind: 'warn', message: 'Para ler etiquetas, volte para a tela Vender.' }),
    );
    return () => setFallbackScanHandler(null);
  }, [toast]);

  useHotkeys({ F1: () => setHelpOpen(true), '?': () => setHelpOpen(true) }, !anyModalOpen);

  return (
    <div className="flex h-screen min-h-0 flex-col print:h-auto">
      <header className="no-print flex items-center justify-between gap-3 bg-primary px-3 py-1 text-white">
        <div className="min-w-0 leading-tight">
          {loading ? (
            <p className="font-semibold">Caixa do Bazar</p>
          ) : session ? (
            <>
              <p className="truncate font-semibold">
                {session.registerName} · Operador: {session.operatorName}
              </p>
              <p className="truncate text-sm text-blue-100">
                Aberto às {formatTime(session.openedAt)}
                {!online && <span> · ● Funcionando sem internet</span>}
              </p>
            </>
          ) : (
            <>
              <p className="font-semibold">Caixa fechado</p>
              {!online && <p className="text-sm text-blue-100">● Funcionando sem internet</p>}
            </>
          )}
        </div>
        <nav aria-label="Principal" className="flex shrink-0 items-center gap-0.5">
          <NavLink to="/" end className={linkClass}>
            Vender
          </NavLink>
          <NavLink to="/vendas" className={linkClass}>
            Vendas
          </NavLink>
          <NavLink to="/etiquetas" className={linkClass}>
            Etiquetas
          </NavLink>
          <NavLink to="/fechar" className={linkClass}>
            Fechar caixa
          </NavLink>
          <NavLink to="/config" className={linkClass}>
            <span aria-hidden="true">⚙&nbsp;</span>Configurações
          </NavLink>
          <button
            type="button"
            onClick={() => setHelpOpen(true)}
            aria-label="Ajuda e atalhos"
            className="ml-1 inline-flex size-12 items-center justify-center rounded-lg border border-white/50 text-xl font-bold hover:bg-white/15"
          >
            ?
          </button>
        </nav>
      </header>
      <UpdateNotice />
      <BackupNotice />
      <main className="flex min-h-0 flex-1 flex-col overflow-auto print:overflow-visible">
        <Outlet />
      </main>
      {helpOpen && <HelpModal onClose={() => setHelpOpen(false)} />}
    </div>
  );
}
