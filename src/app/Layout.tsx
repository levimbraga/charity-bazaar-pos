import { NavLink, Outlet } from 'react-router';
import { usePwaUpdate } from './pwa';

const linkClass = ({ isActive }: { isActive: boolean }) =>
  `inline-flex min-h-12 items-center rounded-lg px-3 font-semibold ${
    isActive ? 'bg-white text-primary' : 'text-white hover:bg-white/15'
  }`;

export function LoadingScreen() {
  return <p className="p-8 text-center text-lg text-muted">Carregando…</p>;
}

export function Layout() {
  usePwaUpdate();
  return (
    <div className="flex min-h-screen flex-col">
      <header className="no-print flex items-center justify-between gap-4 bg-primary px-4 py-1 text-white">
        <p className="font-semibold">Caixa fechado</p>
        <nav aria-label="Principal" className="flex items-center gap-1">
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
            ⚙ Configurações
          </NavLink>
        </nav>
      </header>
      <main className="flex min-h-0 flex-1 flex-col">
        <Outlet />
      </main>
    </div>
  );
}
