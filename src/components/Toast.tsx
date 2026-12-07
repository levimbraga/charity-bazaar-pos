import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ToastContext, type ToastInput, type ToastKind } from './toastContext';

interface ToastItem extends ToastInput {
  id: number;
}

const STYLES: Record<ToastKind, string> = {
  success: 'bg-success-strong text-white border-success-strong',
  info: 'bg-primary text-white border-primary',
  warn: 'bg-amber-100 text-amber-950 border-amber-600',
  error: 'bg-danger text-white border-danger',
};

const ICONS: Record<ToastKind, string> = { success: '✓', info: 'ℹ', warn: '⚠', error: '✕' };

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const nextId = useRef(1);

  const show = useCallback((toast: ToastInput) => {
    const id = nextId.current++;
    // Same message again: replace instead of stacking copies.
    setToasts((current) =>
      [...current.filter((t) => t.message !== toast.message), { ...toast, id }].slice(-2),
    );
    const duration = toast.durationMs ?? (toast.kind === 'error' ? 6000 : 4000);
    setTimeout(() => setToasts((current) => current.filter((t) => t.id !== id)), duration);
  }, []);

  const api = useMemo(() => ({ show }), [show]);
  const polite = toasts.filter((t) => t.kind !== 'error');
  const assertive = toasts.filter((t) => t.kind === 'error');

  const render = (items: ToastItem[]) =>
    items.map((toast) => (
      <p
        key={toast.id}
        className={`flex items-center gap-3 rounded-lg border-2 px-5 py-2 text-lg font-semibold ${STYLES[toast.kind]}`}
      >
        <span aria-hidden="true" className="text-2xl">
          {ICONS[toast.kind]}
        </span>
        {toast.message}
      </p>
    ));

  return (
    <ToastContext.Provider value={api}>
      {children}
      {createPortal(
        // Over the top bar, never over the scan field or the price buttons, and
        // clicks go through: a message must not swallow a click meant for a button.
        <div className="no-print pointer-events-none fixed inset-x-0 top-1 z-50 flex flex-col items-center gap-1 px-4">
          <div aria-live="polite" role="status" className="flex flex-col items-center gap-2">
            {render(polite)}
          </div>
          <div aria-live="assertive" role="alert" className="flex flex-col items-center gap-2">
            {render(assertive)}
          </div>
        </div>,
        document.body,
      )}
    </ToastContext.Provider>
  );
}
