import type { ButtonHTMLAttributes } from 'react';

type Variant = 'primary' | 'secondary' | 'success' | 'danger' | 'ghost';
type Size = 'md' | 'lg' | 'xl';

const VARIANTS: Record<Variant, string> = {
  primary: 'bg-primary text-white hover:bg-primary-strong border-primary',
  secondary: 'bg-white text-ink hover:bg-slate-100 border-slate-400',
  success: 'bg-success text-white hover:bg-success-strong border-success',
  danger: 'bg-danger text-white hover:bg-red-800 border-danger',
  ghost: 'bg-transparent text-primary hover:bg-slate-200 border-transparent underline',
};

const SIZES: Record<Size, string> = {
  md: 'min-h-12 px-4 text-base',
  lg: 'min-h-14 px-6 text-lg',
  xl: 'min-h-[4.5rem] px-6 text-2xl',
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  /** Small keyboard hint shown inside the button, e.g. "F4". */
  hotkey?: string;
}

export function Button({
  variant = 'secondary',
  size = 'md',
  hotkey,
  className = '',
  type = 'button',
  children,
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      className={`inline-flex items-center justify-center gap-2 rounded-lg border font-semibold select-none disabled:cursor-not-allowed disabled:border-slate-300 disabled:bg-slate-200 disabled:text-slate-500 disabled:no-underline ${VARIANTS[variant]} ${SIZES[size]} ${className}`}
      {...rest}
    >
      {children}
      {hotkey && (
        <kbd className="rounded border border-current/50 px-1.5 text-[max(0.7em,0.8125rem)] font-normal">
          {hotkey}
        </kbd>
      )}
    </button>
  );
}
