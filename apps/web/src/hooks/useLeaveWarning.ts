import { useEffect } from 'react';
import { useToast } from '../components/toastContext';
import { records } from '../lib/format';
import { isLeavingOnPurpose } from '../lib/leaving';

/**
 * Asks before the window is closed while something was not sent yet. The
 * browser writes the question itself and does not let us choose the words, so
 * whoever decides to stay gets the explanation right after.
 */
export function useLeaveWarning(pending: number): void {
  const toast = useToast();
  useEffect(() => {
    if (pending === 0) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (isLeavingOnPurpose()) return;
      event.preventDefault();
      // Runs only if the person stayed: the page is frozen while the question is open.
      setTimeout(() => {
        toast.show({
          kind: 'warn',
          message: `${
            pending === 1 ? 'Falta' : 'Faltam'
          } enviar ${records(pending)}. Espere aparecer “✓ Sincronizado” antes de fechar. Sem internet, pode fechar: fica guardado aqui e vai quando o caixa abrir de novo.`,
          durationMs: 12_000,
        });
      }, 300);
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [pending, toast]);
}
