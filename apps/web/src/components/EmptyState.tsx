import type { ReactNode } from 'react';

export function EmptyState({
  icon,
  title,
  children,
}: {
  icon?: ReactNode;
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center text-muted">
      {icon && (
        <div aria-hidden="true" className="text-slate-400">
          {icon}
        </div>
      )}
      <p className="text-xl font-semibold text-slate-700">{title}</p>
      {children && <div className="max-w-md">{children}</div>}
    </div>
  );
}
