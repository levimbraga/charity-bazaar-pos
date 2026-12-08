import { useEffect, useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { isAnyModalOpen, isTopModal, popModal, pushModal } from './modalStack';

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
  /** Keys other than Esc and Tab, wherever the focus is while this modal is on top. */
  onKeyDown?: (event: KeyboardEvent) => void;
}

/**
 * Accessible modal: focus is trapped inside, Esc closes, the page behind is
 * inert and focus returns to where it was. Initial focus goes to the element
 * marked with `data-autofocus`, or to the dialog itself.
 *
 * The keyboard is heard on the whole document, not on the dialog: when the
 * focused element disappears (a field that closes, a button that becomes
 * disabled) the browser moves the focus to the page body, and Enter/Esc must
 * keep working there. The focus is also brought back into the dialog.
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

  const latest = useRef({ onClose, onKeyDown });
  useEffect(() => {
    latest.current = { onClose, onKeyDown };
  });

  useEffect(() => {
    const previouslyFocused = document.activeElement;
    const root = document.getElementById('root');
    const token = pushModal();
    if (root) root.inert = true;
    const dialog = dialogRef.current;
    (dialog?.querySelector<HTMLElement>('[data-autofocus]') ?? dialog)?.focus();

    function handleKeyDown(event: KeyboardEvent) {
      if (!dialog || !isTopModal(token) || event.defaultPrevented) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        latest.current.onClose();
        return;
      }
      if (event.key === 'Tab') {
        const focusable = [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE)];
        const first = focusable[0];
        const last = focusable.at(-1);
        if (!first || !last) {
          event.preventDefault();
          return;
        }
        const active = document.activeElement;
        if (!dialog.contains(active)) {
          event.preventDefault();
          (event.shiftKey ? last : first).focus();
        } else if (event.shiftKey && (active === first || active === dialog)) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && active === last) {
          event.preventDefault();
          first.focus();
        }
        return;
      }
      latest.current.onKeyDown?.(event);
    }
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      popModal(token);
      if (!isAnyModalOpen()) {
        if (root) root.inert = false;
        if (previouslyFocused instanceof HTMLElement && previouslyFocused.isConnected) {
          previouslyFocused.focus();
        }
      }
    };
  }, []);

  // After every render: if the focused element was removed, the focus fell to
  // the page body. Bring it back so the next Tab starts inside the dialog.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.contains(document.activeElement) && isAnyModalOpen()) {
      const top = [...document.querySelectorAll('[role="dialog"]')].at(-1);
      if (top === dialog) dialog.focus();
    }
  });

  return createPortal(
    <div className="no-print fixed inset-0 z-40 flex items-center justify-center bg-slate-900/60 p-3">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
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
