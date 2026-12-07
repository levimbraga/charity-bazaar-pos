import { useEffect, useRef, type KeyboardEvent } from 'react';
import { PIN_LENGTH } from '../lib/pin';

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'backspace'] as const;

/**
 * Four-digit PIN pad for touch, mouse and keyboard. The digits are never shown.
 * Calls `onComplete` as soon as the fourth digit is entered.
 */
export function PinPad({
  label,
  value,
  onChange,
  onComplete,
  error,
  disabled = false,
  autoFocus = false,
}: {
  label: string;
  value: string;
  onChange: (pin: string) => void;
  onComplete?: (pin: string) => void;
  error?: string | null;
  disabled?: boolean;
  autoFocus?: boolean;
}) {
  const padRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (autoFocus) padRef.current?.focus();
  }, [autoFocus]);

  function press(key: string) {
    if (disabled) return;
    if (key === 'backspace') {
      onChange(value.slice(0, -1));
      return;
    }
    if (value.length >= PIN_LENGTH) return;
    const next = value + key;
    onChange(next);
    if (next.length === PIN_LENGTH) onComplete?.(next);
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (/^\d$/.test(event.key)) {
      event.preventDefault();
      press(event.key);
    } else if (event.key === 'Backspace') {
      event.preventDefault();
      press('backspace');
    }
  }

  return (
    <div
      ref={padRef}
      tabIndex={0}
      role="group"
      aria-label={label}
      onKeyDown={onKeyDown}
      className="inline-flex flex-col items-center gap-3 rounded-lg p-2"
    >
      <p className="text-lg font-semibold">{label}</p>
      <p
        className="flex gap-3"
        role="status"
        aria-label={`${value.length} de ${PIN_LENGTH} números digitados`}
      >
        {Array.from({ length: PIN_LENGTH }, (_, index) => (
          <span
            key={index}
            className={`size-5 rounded-full border-2 ${
              index < value.length ? 'border-primary bg-primary' : 'border-slate-500 bg-white'
            }`}
          />
        ))}
      </p>
      <p role="alert" className="min-h-6 font-semibold text-danger">
        {error}
      </p>
      <div className="grid grid-cols-3 gap-2">
        {KEYS.map((key, index) =>
          key === '' ? (
            <span key={index} />
          ) : (
            <button
              key={key}
              type="button"
              tabIndex={-1}
              disabled={disabled}
              aria-label={key === 'backspace' ? 'Apagar' : key}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => press(key)}
              className="size-16 rounded-lg border border-slate-400 bg-white text-3xl font-semibold hover:bg-slate-100 active:bg-slate-200"
            >
              {key === 'backspace' ? '⌫' : key}
            </button>
          ),
        )}
      </div>
    </div>
  );
}
