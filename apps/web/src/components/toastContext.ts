import { createContext, useContext } from 'react';

export type ToastKind = 'success' | 'info' | 'warn' | 'error';

export interface ToastInput {
  kind: ToastKind;
  message: string;
  /** Default: 4 s (errors: 6 s). */
  durationMs?: number;
}

export interface ToastApi {
  show: (toast: ToastInput) => void;
}

export const ToastContext = createContext<ToastApi | null>(null);

export function useToast(): ToastApi {
  const api = useContext(ToastContext);
  if (!api) throw new Error('useToast must be used inside <ToastProvider>');
  return api;
}
