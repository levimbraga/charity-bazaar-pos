import type { KeypadKey } from './keypad';

const KEYS: KeypadKey[] = ['7', '8', '9', '4', '5', '6', '1', '2', '3', ',', '0', 'backspace'];

/**
 * On-screen keypad for tablets and for people who prefer the mouse.
 * The buttons never take focus, so the money field keeps it.
 */
export function NumericKeypad({
  onKey,
  disabled = false,
}: {
  onKey: (key: KeypadKey) => void;
  disabled?: boolean;
}) {
  return (
    <div
      className="grid w-full max-w-[15rem] grid-cols-3 gap-1.5"
      role="group"
      aria-label="Teclado numérico"
    >
      {KEYS.map((key) => (
        <button
          key={key}
          type="button"
          tabIndex={-1}
          disabled={disabled}
          aria-label={key === 'backspace' ? 'Apagar' : key === ',' ? 'Vírgula' : key}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => onKey(key)}
          className="min-h-12 rounded-lg border border-slate-400 bg-white text-2xl font-semibold hover:bg-slate-100 active:bg-slate-200 disabled:text-slate-400"
        >
          {key === 'backspace' ? '⌫' : key}
        </button>
      ))}
    </div>
  );
}
