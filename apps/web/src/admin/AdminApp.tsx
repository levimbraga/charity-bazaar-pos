// The panel of the person in charge (/admin). It is a separate little app: it
// needs the internet and the password, and it does not touch the data kept on
// this device. A phone that never sold anything can use it.
import { useEffect, useMemo, useState } from 'react';
import { RouterProvider, createBrowserRouter } from 'react-router';
import { Button } from '../components/Button';
import { ToastProvider } from '../components/Toast';
import { ApiError } from '../sync/api';
import { adminApi, setSignedOutHandler } from './adminApi';
import { AdminLayout } from './AdminLayout';
import { NO_INTERNET } from './adminText';
import { LoginPage } from './pages/LoginPage';
import TodayPage from './pages/TodayPage';
import { AdminSessionContext } from './sessionContext';

function NotFound() {
  return (
    <p className="rounded-lg border border-line bg-white px-4 py-6 text-center text-lg">
      Esta página não existe no painel.
    </p>
  );
}

/** Made when the person signs in, so it starts at the address that is in the browser. */
const createAdminRouter = () =>
  createBrowserRouter(
    [
      {
        path: '/',
        Component: AdminLayout,
        children: [
          { index: true, Component: TodayPage },
          {
            path: 'mes',
            lazy: async () => ({ Component: (await import('./pages/MonthPage')).default }),
          },
          {
            path: 'dias',
            lazy: async () => ({ Component: (await import('./pages/DaysPage')).default }),
          },
          {
            path: 'dias/:dayId',
            lazy: async () => ({ Component: (await import('./pages/DayPage')).default }),
          },
          {
            path: 'faixas',
            lazy: async () => ({ Component: (await import('./pages/TiersPage')).default }),
          },
          {
            path: 'tags',
            lazy: async () => ({ Component: (await import('./pages/TagsPage')).default }),
          },
          {
            path: 'computadores',
            lazy: async () => ({ Component: (await import('./pages/TerminalsPage')).default }),
          },
          {
            path: 'config',
            lazy: async () => ({ Component: (await import('./pages/SettingsPage')).default }),
          },
          {
            path: 'copia',
            lazy: async () => ({ Component: (await import('./pages/BackupPage')).default }),
          },
          {
            path: 'mais',
            lazy: async () => ({ Component: (await import('./pages/MorePage')).default }),
          },
          { path: '*', Component: NotFound },
        ],
      },
    ],
    { basename: '/admin' },
  );

function SignedIn() {
  const [router] = useState(createAdminRouter);
  return <RouterProvider router={router} />;
}

type Gate =
  | { state: 'checking' }
  | { state: 'unreachable' }
  | { state: 'out'; expired: boolean }
  | { state: 'in' };

function AdminGate() {
  const [gate, setGate] = useState<Gate>({ state: 'checking' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    adminApi.me().then(
      () => {
        if (current) setGate({ state: 'in' });
      },
      (error: unknown) => {
        if (!current) return;
        setGate(
          error instanceof ApiError && error.status === 401
            ? { state: 'out', expired: false }
            : { state: 'unreachable' },
        );
      },
    );
    return () => {
      current = false;
    };
  }, [attempt]);

  useEffect(() => {
    document.title = 'Painel do Bazar';
    setSignedOutHandler(() => setGate({ state: 'out', expired: true }));
    return () => setSignedOutHandler(null);
  }, []);

  const session = useMemo(
    () => ({
      async signOut() {
        try {
          await adminApi.logout();
        } catch {
          // Without internet the cookie stays until it expires; the screen still leaves the panel.
        }
        setGate({ state: 'out', expired: false });
      },
    }),
    [],
  );

  if (gate.state === 'checking') {
    return <p className="p-8 text-center text-lg text-muted">Carregando…</p>;
  }
  if (gate.state === 'unreachable') {
    return (
      <main className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-center p-5">
        <h1 className="text-3xl font-bold">Painel do Bazar</h1>
        <p role="alert" className="mt-3 text-lg font-semibold text-amber-950">
          {NO_INTERNET}
        </p>
        <p className="mt-1 text-slate-700">O painel só funciona com internet.</p>
        <Button
          variant="primary"
          size="lg"
          className="mt-4"
          onClick={() => {
            setGate({ state: 'checking' });
            setAttempt((count) => count + 1);
          }}
        >
          Tentar de novo
        </Button>
      </main>
    );
  }
  if (gate.state === 'out') {
    return <LoginPage expired={gate.expired} onSignedIn={() => setGate({ state: 'in' })} />;
  }
  return (
    <AdminSessionContext.Provider value={session}>
      <SignedIn />
    </AdminSessionContext.Provider>
  );
}

export default function AdminApp() {
  return (
    <ToastProvider>
      <AdminGate />
    </ToastProvider>
  );
}
