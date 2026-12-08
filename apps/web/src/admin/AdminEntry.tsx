import { Suspense, lazy } from 'react';

// /admin is the panel of the person in charge: another app, loaded only there. It does
// not open the local database, so it also works next to the cash register's own tab.
const AdminApp = lazy(() => import('./AdminApp'));

export function AdminEntry() {
  return (
    <Suspense fallback={<p className="p-8 text-center text-lg text-muted">Carregando…</p>}>
      <AdminApp />
    </Suspense>
  );
}
