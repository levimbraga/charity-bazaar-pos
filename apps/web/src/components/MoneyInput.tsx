import { useId, type KeyboardEvent, type Ref } from 'react';
import { normalizeMoneyText, sanitizeMoneyText } from './keypad';

export interface MoneyInputProps {
  label: string;
  /** Text in reais as typed, e.g. "15,5". Parse with parseBRL. */
  value: string;
  onChange: (text: string) => void;
  hint?: string;
  error?: string | null;
  autoFocus?: boolean;
  disabled?: boolean;
  size?: 'md' | 'lg';
  onKeyDown?: (event: KeyboardEvent<HTMLInputElement>) => void;
  ref?: Ref<HTMLInputElement>;
}

/**
 * Text field for an amount in reais. Only digits and one decimal comma get in,
 * so letters from a barcode scanner or a slip of the finger are dropped.
 */
export function MoneyInput({
  label,
  value,
  onChange,
  hint,
  error,
  autoFocus,
  disabled,
  size = 'md',
  onKeyDown,
  ref,
}: MoneyInputProps) {
  const id = useId();
  const describedBy = [hint ? `${id}-hint` : '', error ? `${id}-error` : ''].join(' ').trim();
  return (
    <div>
      <label htmlFor={id} className="mb-1 block font-semibold">
        {label}
      </label>
      <div
        className={`flex items-center rounded-lg border-2 bg-white focus-within:border-primary ${
          error ? 'border-danger' : 'border-slate-400'
        } ${disabled ? 'bg-slate-100' : ''}`}
      >
        <span className="pl-3 text-slate-600" aria-hidden="true">
          R$
        </span>
        <input
          ref={ref}
          id={id}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          enterKeyHint="done"
          placeholder="0,00"
          value={value}
          disabled={disabled}
          // The one field of the screen: typing must work at once.
          autoFocus={autoFocus}
          data-autofocus={autoFocus ? '' : undefined}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy || undefined}
          onChange={(event) => onChange(sanitizeMoneyText(event.target.value))}
          onBlur={() => {
            const shown = normalizeMoneyText(value);
            if (shown !== value) onChange(shown);
          }}
          onKeyDown={onKeyDown}
          className={`money w-full min-w-0 rounded-lg bg-transparent px-2 font-bold outline-none ${
            size === 'lg' ? 'min-h-16 text-4xl' : 'min-h-12 text-2xl'
          }`}
        />
      </div>
      {hint && (
        <p id={`${id}-hint`} className="mt-1 text-sm text-muted">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} role="alert" className="mt-1 font-semibold text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
