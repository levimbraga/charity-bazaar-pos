import { useEffect, useId, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { isAnyModalOpen, popModal, pushModal } from './modalStack';

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const WIDTHS = { sm: 'max-w-md', md: 'max-w-xl', lg: 'max-w-3xl', xl: 'max-w-5xl' } as const;

export interface ModalProps {
  title: string;
  /** Extra content on the right side of the title bar (e.g. the sale total). */
  titleExtra?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  size?: keyof typeof WIDTHS;
  /** Red title bar for errors. */
  tone?: 'default' | 'danger';
  onKeyDown?: (event: KeyboardEvent<HTMLDivElement>) => void;
}

/**
 * Accessible modal: focus is trapped inside, Esc closes, the page behind is
 * inert and focus returns to where it was. Initial focus goes to the element
 * marked with `data-autofocus`, or to the dialog itself.
 */
export function Modal({
  title,
  titleExtra,
  onClose,
  children,
  footer,
  size = 'md',
  tone = 'default',
  onKeyDown,
}: ModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleId = useId();

  useEffect(() => {
    const previouslyFocused = document.activeElement;
    const root = document.getElementById('root');
    pushModal();
    if (root) root.inert = true;
    const dialog = dialogRef.current;
    (dialog?.querySelector<HTMLElement>('[data-autofocus]') ?? dialog)?.focus();
    return () => {
      popModal();
      if (!isAnyModalOpen()) {
        if (root) root.inert = false;
        if (previouslyFocused instanceof HTMLElement && previouslyFocused.isConnected) {
          previouslyFocused.focus();
        }
      }
    };
  }, []);

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key === 'Tab') {
      const dialog = dialogRef.current;
      if (!dialog) return;
      const focusable = [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE)];
      const first = focusable[0];
      const last = focusable.at(-1);
      if (!first || !last) {
        event.preventDefault();
        return;
      }
      const active = document.activeElement;
      if (event.shiftKey && (active === first || active === dialog)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
      return;
    }
    onKeyDown?.(event);
  }

  return createPortal(
    <div className="no-print fixed inset-0 z-40 flex items-center justify-center bg-slate-900/60 p-3">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={handleKeyDown}
        className={`flex max-h-full w-full flex-col ${WIDTHS[size]} rounded-lg border border-slate-400 bg-white text-ink outline-none`}
      >
        <header
          className={`flex shrink-0 items-center justify-between gap-4 rounded-t-lg px-5 py-2.5 ${
            tone === 'danger' ? 'bg-danger text-white' : 'bg-slate-100'
          }`}
        >
          <h2 id={titleId} className="text-xl font-bold">
            {title}
          </h2>
          {titleExtra}
        </header>
        {/* Only the body scrolls: title and action buttons never leave the screen. */}
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-3">{children}</div>
        {footer && (
          <footer className="flex shrink-0 flex-wrap items-center justify-between gap-3 rounded-b-lg border-t border-line bg-slate-50 px-5 py-2.5">
            {footer}
          </footer>
        )}
      </div>
    </div>,
    document.body,
  );
}
