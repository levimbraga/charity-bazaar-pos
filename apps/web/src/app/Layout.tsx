import { useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router';
import { useAnyModalOpen } from '../components/modalStack';
import { useToast } from '../components/toastContext';
import type { RegisterSnapshot } from '../db/repo/terminalRepo';
import { dayKeyOfCashDay, formatDayKey } from '@charity-bazaar-pos/domain/dates';
import PairingPage from '../features/pareamento/PairingPage';
import { useHotkeys } from '../hooks/useHotkeys';
import { useLeaveWarning } from '../hooks/useLeaveWarning';
import { useNow } from '../hooks/useNow';
import { useOnline } from '../hooks/useOnline';
import { useRegister } from '../hooks/useRegister';
import { useSyncInfo, useSyncStatus } from '../hooks/useSync';
import { formatTime, records } from '../lib/format';
import { isCloudActive } from '../features/backup/cloudText';
import { useBackupStatus } from '../hooks/useBackupStatus';
import { setFallbackScanHandler } from '../lib/scanGuard';
import { useCart } from './cartContext';
import { HelpModal } from './HelpModal';
import { OperatorModal } from './OperatorModal';
import { usePwaUpdate } from './pwa';
import { SyncIndicator } from './SyncIndicator';
import { lateMinutes, waitingText } from './syncSummary';

const linkClass = ({ isActive }: { isActive: boolean }) =>
  `inline-flex min-h-12 items-center rounded-lg px-2 font-semibold whitespace-nowrap xl:px-3 ${
    isActive ? 'bg-white text-primary' : 'text-white hover:bg-white/15'
  }`;

/** Screens that work on a computer that is not linked to the bazaar yet. */
const OPEN_PATHS = ['/guia', '/sobre'];

export function LoadingScreen() {
  return <p className="p-8 text-center text-lg text-muted">Carregando…</p>;
}

function Notice({ tone, children }: { tone: 'warn' | 'danger'; children: ReactNode }) {
  return (
    <div
      className={`no-print flex flex-wrap items-center justify-center gap-x-3 px-4 py-1 ${
        tone === 'danger' ? 'bg-red-100 text-red-950' : 'bg-amber-100 text-amber-950'
      }`}
    >
      {children}
    </div>
  );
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

/** What needs somebody's attention, said in one line each, above every screen. */
function RegisterNotices({ register }: { register: RegisterSnapshot }) {
  const info = useSyncInfo();
  const backup = useBackupStatus();
  const { pathname } = useLocation();
  const { state } = register;
  const forgotten = 'forgotten' in state ? state.forgotten : [];
  const lateSelling = state.kind === 'selling' && state.operator.late;
  const now = useNow();
  useLeaveWarning(info?.pending ?? 0);
  const late = info && !info.blocked ? lateMinutes(info, now) : null;
  const online = useOnline();
  const sync = useSyncStatus();
  const offline = !online || sync.state === 'offline';

  return (
    <>
      {info?.blocked && pathname !== '/parear' && (
        <Notice tone="danger">
          <span className="font-semibold">
            Este computador foi retirado do bazar. As vendas feitas aqui continuam guardadas.
          </span>
          <Link to="/parear" className="inline-flex min-h-10 items-center font-semibold underline">
            Ligar de novo com um código
          </Link>
        </Notice>
      )}
      {forgotten.map(
        (day) =>
          !pathname.startsWith('/fechar') && (
            <Notice key={day.id} tone="warn">
              <span className="font-semibold">
                O caixa do dia {formatDayKey(dayKeyOfCashDay(day.id))} ficou aberto.
              </span>
              <Link
                to={`/fechar/${day.id}`}
                className="inline-flex min-h-10 items-center font-semibold underline"
              >
                Fechar esse dia
              </Link>
            </Notice>
          ),
      )}
      {lateSelling && (
        <Notice tone="warn">
          <span className="font-semibold">
            O caixa de hoje já foi fechado. As vendas feitas agora entram marcadas como “após o
            fechamento”.
          </span>
        </Notice>
      )}
      {backup?.overdue && info && !isCloudActive(info, now) && (
        <Notice tone="warn">
          <span className="font-semibold">
            Faz mais de uma semana que os dados deste computador não vão para a nuvem nem são
            copiados.
          </span>
          <Link
            to="/config#copia"
            className="inline-flex min-h-10 items-center font-semibold underline"
          >
            Fazer uma cópia
          </Link>
        </Notice>
      )}
      {late !== null && info && (
        <Notice tone="warn">
          <p className="py-1 text-center font-semibold" data-testid="late-notice">
            {offline
              ? `Sem internet: ${records(info.pending)} só aqui há ${waitingText(late)}. Continue vendendo e veja o cabo ou o Wi-Fi. Não limpe os dados do navegador.`
              : `${records(info.pending)} só neste computador há ${waitingText(late)}. Não limpe os dados do navegador.`}{' '}
            <Link to="/sincronizacao" className="whitespace-nowrap underline">
              Ver sincronização
            </Link>
          </p>
        </Notice>
      )}
    </>
  );
}

/** The second line of the header: what this computer can do right now. */
function registerLine(state: RegisterSnapshot['state']): string {
  switch (state.kind) {
    case 'selling':
      return 'Dia já fechado';
    case 'needs-join':
      return 'Caixa aberto · falta entrar';
    case 'closed-today':
      return 'Dia fechado';
    default:
      return 'Caixa fechado';
  }
}

function RegisterTitle({
  register,
  onChangeOperator,
}: {
  register: RegisterSnapshot | undefined;
  onChangeOperator: () => void;
}) {
  if (!register?.identity) return <p className="font-semibold">Caixa do Bazar</p>;
  const { terminal } = register.identity;
  const { state } = register;
  return (
    <>
      <div className="min-w-0 leading-tight">
        <p className="truncate font-semibold">
          {terminal.name}
          {state.kind === 'selling' && (
            <>
              {' · '}
              {/* On a small screen the name matters more than the word before it. */}
              <span className="hidden xl:inline">Operador: </span>
              {state.operator.name}
            </>
          )}
        </p>
        <p className="truncate text-sm text-blue-100">
          {state.kind === 'selling' && !state.operator.late ? (
            <>
              <span className="hidden xl:inline">Dia aberto por {state.day.openedBy} às </span>
              <span className="xl:hidden">Aberto às </span>
              {formatTime(state.day.openedAt)}
            </>
          ) : (
            registerLine(state)
          )}
        </p>
      </div>
      {state.kind === 'selling' && (
        <button
          type="button"
          onClick={onChangeOperator}
          className="inline-flex min-h-10 shrink-0 items-center rounded-lg border border-white/50 px-3 font-semibold hover:bg-white/15"
        >
          Trocar
        </button>
      )}
      <SyncIndicator />
    </>
  );
}

export function Layout() {
  const register = useRegister();
  const anyModalOpen = useAnyModalOpen();
  const { pathname } = useLocation();
  const [helpOpen, setHelpOpen] = useState(false);
  const [operatorOpen, setOperatorOpen] = useState(false);
  const toast = useToast();

  // A label read on a screen that does not sell: say why nothing happened.
  useEffect(() => {
    setFallbackScanHandler(() =>
      toast.show({ kind: 'warn', message: 'Para ler etiquetas, volte para a tela Vender.' }),
    );
    return () => setFallbackScanHandler(null);
  }, [toast]);

  useHotkeys({ F1: () => setHelpOpen(true), '?': () => setHelpOpen(true) }, !anyModalOpen);

  const paired = register?.identity != null;
  const unpaired = register !== undefined && !paired;
  const operatorName = register?.state.kind === 'selling' ? register.state.operator.name : null;

  return (
    <div className="flex h-screen min-h-0 flex-col print:h-auto">
      <header className="no-print flex items-center justify-between gap-3 bg-primary px-3 py-1 text-white">
        <div className="flex min-w-0 items-center gap-2">
          <RegisterTitle register={register} onChangeOperator={() => setOperatorOpen(true)} />
        </div>
        <nav aria-label="Principal" className="flex shrink-0 items-center gap-0.5">
          {paired && (
            <>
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
                Fechar o dia
              </NavLink>
              <NavLink to="/config" className={linkClass}>
                <span aria-hidden="true">⚙&nbsp;</span>Configurações
              </NavLink>
            </>
          )}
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
      {register && paired && <RegisterNotices register={register} />}
      <main className="flex min-h-0 flex-1 flex-col overflow-auto print:overflow-visible">
        {register === undefined ? null : unpaired && !OPEN_PATHS.includes(pathname) ? (
          <PairingPage />
        ) : (
          <Outlet />
        )}
      </main>
      {helpOpen && <HelpModal onClose={() => setHelpOpen(false)} />}
      {operatorOpen && operatorName !== null && (
        <OperatorModal current={operatorName} onClose={() => setOperatorOpen(false)} />
      )}
    </div>
  );
}
