// Small pieces shared by the screens of the panel. Phone first: one column,
// big touch targets, nothing that depends on hovering.
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { Button } from '../components/Button';
import type { DayState } from './adminText';
import { DAY_STATE_LABEL } from './adminText';
import type { AdminQuery } from './useAdminData';

export function PageTitle({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="mb-3">
      <h1 className="text-2xl font-bold md:text-3xl">{title}</h1>
      {children && <div className="text-muted">{children}</div>}
    </div>
  );
}

export function Card({
  title,
  children,
  className = '',
}: {
  title?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`rounded-lg border border-line bg-white p-4 ${className}`}>
      {title && <h2 className="mb-2 text-lg font-bold">{title}</h2>}
      {children}
    </section>
  );
}

/** A number with its name: "Total do mês / R$ 1.250,00". */
export function Figure({
  label,
  value,
  detail,
  strong = false,
}: {
  label: string;
  value: ReactNode;
  detail?: ReactNode;
  strong?: boolean;
}) {
  return (
    <div className="rounded-lg border border-line bg-white px-3 py-2">
      <p className="text-sm font-semibold text-muted">{label}</p>
      <p className={`money font-bold ${strong ? 'text-3xl' : 'text-xl'}`}>{value}</p>
      {detail && <p className="text-sm text-slate-700">{detail}</p>}
    </div>
  );
}

export function Notice({
  tone = 'warn',
  children,
}: {
  tone?: 'warn' | 'danger' | 'info';
  children: ReactNode;
}) {
  const colors = {
    warn: 'border-amber-600 bg-amber-50 text-amber-950',
    danger: 'border-danger bg-red-50 text-red-950',
    info: 'border-line bg-white text-slate-700',
  }[tone];
  return <div className={`rounded-lg border-2 px-3 py-2 ${colors}`}>{children}</div>;
}

const DAY_STATE_STYLE: Record<DayState, string> = {
  open: 'border-amber-600 bg-amber-50 text-amber-950',
  closed: 'border-success bg-green-50 text-success-strong',
  forced: 'border-amber-600 bg-amber-50 text-amber-950',
};

export function DayStateBadge({ state }: { state: DayState }) {
  return (
    <span
      className={`inline-block rounded-full border px-2.5 py-0.5 text-sm font-semibold ${DAY_STATE_STYLE[state]}`}
    >
      {DAY_STATE_LABEL[state]}
    </span>
  );
}

/** A link that looks like a button (same height as the buttons around it). */
export function ButtonLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link
      to={to}
      className="inline-flex min-h-12 items-center justify-center rounded-lg border border-slate-400 bg-white px-4 font-semibold text-ink hover:bg-slate-100"
    >
      {children}
    </Link>
  );
}

/** Loading, failure with "Tentar de novo", or the content; a failed refresh only adds a line. */
export function QueryView<T>({
  query,
  children,
}: {
  query: AdminQuery<T>;
  children: (data: T) => ReactNode;
}) {
  const { result, reload } = query;
  if (result.state === 'loading') {
    return (
      <p role="status" className="py-8 text-center text-lg text-muted">
        Carregando…
      </p>
    );
  }
  if (result.state === 'failed') {
    return (
      <div role="alert" className="rounded-lg border-2 border-amber-600 bg-amber-50 p-4">
        <p className="text-lg font-semibold text-amber-950">{result.error}</p>
        <Button className="mt-3" onClick={() => void reload()}>
          Tentar de novo
        </Button>
      </div>
    );
  }
  return (
    <>
      {result.error && (
        <p
          role="status"
          className="no-print mb-3 rounded-lg border border-amber-600 bg-amber-50 px-3 py-2 text-amber-950"
        >
          Não deu para atualizar agora ({result.error.toLowerCase().replace(/\.$/, '')}). O que está
          na tela pode estar desatualizado.
        </p>
      )}
      {children(result.data)}
    </>
  );
}
