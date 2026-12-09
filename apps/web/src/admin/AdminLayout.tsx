import { useEffect } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router';
import { adminApi } from './adminApi';
import { useAdminSession } from './sessionContext';
import { useRememberedStoreName } from './storeName';

interface NavItem {
  to: string;
  label: string;
  end?: boolean;
  /** On a phone only the first four fit in the bar at the bottom; the rest is under "Mais". */
  secondary?: boolean;
}

const NAV: readonly NavItem[] = [
  { to: '/', label: 'Hoje', end: true },
  { to: '/mes', label: 'Mês' },
  { to: '/dias', label: 'Dias' },
  { to: '/faixas', label: 'Faixas' },
  { to: '/tags', label: 'Tags', secondary: true },
  { to: '/computadores', label: 'Computadores', secondary: true },
  { to: '/config', label: 'Configurações', secondary: true },
  { to: '/copia', label: 'Cópia', secondary: true },
];

const itemClass = ({ isActive }: { isActive: boolean }) =>
  `min-h-14 items-center justify-center px-2 text-center font-semibold md:min-h-11 md:rounded-lg md:px-3 ${
    isActive
      ? 'border-t-4 border-primary bg-blue-50 text-primary md:border-0 md:bg-white'
      : 'border-t-4 border-transparent text-slate-700 md:border-0 md:text-white md:hover:bg-white/15'
  }`;

/**
 * The frame of the panel. On a phone the sections sit in a bar at the bottom
 * (thumb reach); from a tablet up they go to the top bar.
 */
export function AdminLayout() {
  const { signOut } = useAdminSession();
  const { pathname } = useLocation();
  const storeName = useRememberedStoreName();
  // Reading the settings refreshes the remembered name (changed on another phone, say).
  useEffect(() => {
    adminApi.settings().catch(() => undefined);
  }, []);
  // On a phone the other sections are reached through "Mais", so that is where the person is.
  const underMore = NAV.some((item) => item.secondary && pathname.startsWith(item.to));
  return (
    <div className="flex min-h-screen flex-col">
      <header className="no-print bg-primary text-white">
        <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center gap-x-4 px-4 py-2">
          <p className="mr-auto leading-tight">
            <span className="block text-lg font-bold">Painel do Bazar</span>
            <span className="block text-sm text-blue-100">{storeName}</span>
          </p>
          <nav
            aria-label="Seções do painel"
            className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-slate-400 bg-white pb-[env(safe-area-inset-bottom)] md:static md:flex md:flex-wrap md:gap-1 md:border-0 md:bg-transparent md:pb-0"
          >
            {NAV.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end ?? false}
                className={(state) =>
                  `${item.secondary ? 'hidden md:inline-flex' : 'inline-flex'} ${itemClass(state)}`
                }
              >
                {item.label}
              </NavLink>
            ))}
            <NavLink
              to="/mais"
              className={({ isActive }) =>
                `inline-flex md:hidden ${itemClass({ isActive: isActive || underMore })}`
              }
            >
              Mais
            </NavLink>
          </nav>
          <button
            type="button"
            onClick={() => void signOut()}
            className="hidden min-h-11 rounded-lg border border-white/60 px-3 font-semibold hover:bg-white/15 md:inline-flex md:items-center"
          >
            Sair
          </button>
        </div>
      </header>
      {/* Room at the bottom so the last line is never under the phone's bar. */}
      <main className="mx-auto w-full max-w-5xl flex-1 px-3 pt-4 pb-24 md:px-4 md:pb-8 print:max-w-none print:p-0">
        <Outlet />
      </main>
    </div>
  );
}
