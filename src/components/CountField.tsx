import { useId } from 'react';

const stepClass =
  'inline-flex size-12 shrink-0 items-center justify-center rounded-lg border border-slate-400 bg-white text-2xl font-bold hover:bg-slate-100 active:bg-slate-200 disabled:text-slate-400';

/** Whole-number field with big − / + buttons. The value is kept as text so it can be empty while typing. */
export function CountField({
  label,
  value,
  onChange,
  min,
  max,
  hint,
}: {
  label: string;
  value: string;
  onChange: (text: string) => void;
  min: number;
  max: number;
  hint?: string;
}) {
  const id = useId();
  const number = Number.parseInt(value, 10);
  const current = Number.isNaN(number) ? min - 1 : number;
  const clamp = (next: number) => String(Math.min(max, Math.max(min, next)));
  return (
    <div>
      <label htmlFor={id} className="mb-1 block font-semibold">
        {label}
      </label>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          className={stepClass}
          aria-label={`Diminuir: ${label}`}
          disabled={current <= min}
          onClick={() => onChange(clamp(current - 1))}
        >
          −
        </button>
        <input
          id={id}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          value={value}
          aria-describedby={hint ? `${id}-hint` : undefined}
          onChange={(event) => onChange(event.target.value.replace(/\D/g, '').slice(0, 3))}
          onBlur={() => onChange(clamp(Number.isNaN(number) ? min : number))}
          className="min-h-12 w-20 rounded-lg border-2 border-slate-400 px-2 text-center text-2xl font-bold focus:border-primary"
        />
        <button
          type="button"
          className={stepClass}
          aria-label={`Aumentar: ${label}`}
          disabled={current >= max}
          onClick={() => onChange(clamp(current + 1))}
        >
          +
        </button>
      </div>
      {hint && (
        <p id={`${id}-hint`} className="mt-1 text-sm text-muted">
          {hint}
        </p>
      )}
    </div>
  );
}
