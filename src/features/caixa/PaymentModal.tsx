import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Button } from '../../components/Button';
import { applyKeypadKey } from '../../components/keypad';
import { Modal } from '../../components/Modal';
import { MoneyInput } from '../../components/MoneyInput';
import { NumericKeypad } from '../../components/NumericKeypad';
import { cartTotal } from '../../domain/cart';
import { formatDecimal, parseBRLDetailed } from '../../domain/money';
import {
  addPayment,
  canFinalize,
  cashSuggestions,
  previewCash,
  remaining,
  removePayment,
  totalChange,
} from '../../domain/payment';
import { PAYMENT_METHODS, type Cart, type PaymentMethod } from '../../domain/types';
import { useHotkeys } from '../../hooks/useHotkeys';
import { errorMessage } from '../../lib/errorMessages';
import { PAYMENT_LABEL, formatBRL } from '../../lib/format';

const METHOD_KEY: Record<PaymentMethod, string> = { cash: '1', debit: '2', credit: '3', pix: '4' };

export interface PaymentModalProps {
  cart: Cart;
  busy: boolean;
  /** Applies a change to the cart (payments only) and returns the new cart. */
  onChange: (change: (cart: Cart) => Cart) => Cart;
  /** Receives the cart as it will be saved (state may not have re-rendered yet). */
  onFinalize: (cart: Cart) => void;
  onClose: () => void;
}

export function PaymentModal({ cart, busy, onChange, onFinalize, onClose }: PaymentModalProps) {
  const total = cartTotal(cart);
  const left = remaining(cart);
  const ready = canFinalize(cart);

  /** Which amount field is showing: cash received, or a split card/Pix amount. */
  const [entry, setEntry] = useState<PaymentMethod | null>(null);
  const [text, setText] = useState('');
  const [split, setSplit] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (entry === null) return;
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [entry]);

  const parsed = parseBRLDetailed(text);
  const cashPreview =
    entry === 'cash' && left > 0 && parsed.ok && parsed.cents > 0
      ? previewCash(left, parsed.cents)
      : null;
  const willFinalize = ready || (cashPreview !== null && cashPreview.missingCents === 0);
  const lastPayment = cart.payments.at(-1);
  const paidWithCash = cart.payments.some((payment) => payment.method === 'cash');

  function closeEntry() {
    setEntry(null);
    setText('');
    setError(null);
  }

  /** Clicking a method selects it with the remaining amount (spec 10.4). */
  function choose(method: PaymentMethod) {
    if (busy) return;
    setError(null);
    try {
      const next = onChange((current) => {
        // Already fully paid: the click switches the method of the last payment.
        const base =
          remaining(current) === 0 && current.payments.length > 0
            ? removePayment(current, current.payments.length - 1)
            : current;
        if (method === 'cash' || split) return base;
        return addPayment(base, { method });
      });
      if (method === 'cash' || split) {
        setEntry(method);
        setText(method === 'cash' ? '' : formatDecimal(remaining(next)));
      } else {
        closeEntry();
      }
    } catch (failure) {
      setError(errorMessage(failure));
    }
  }

  /** Adds the amount typed in the open field. Returns the new cart, or null if it was refused. */
  function commitEntry(): Cart | null {
    if (entry === null) return null;
    if (!parsed.ok) {
      setError(
        parsed.reason === 'too_large'
          ? 'O valor máximo é R$ 9.999,99.'
          : entry === 'cash'
            ? 'Digite quanto a cliente entregou.'
            : 'Digite o valor.',
      );
      return null;
    }
    if (parsed.cents <= 0) {
      setError('Digite um valor maior que zero.');
      return null;
    }
    if (entry !== 'cash' && parsed.cents > left) {
      setError(`O valor não pode passar de ${formatBRL(left)}, que é o que falta pagar.`);
      return null;
    }
    try {
      const next = onChange((current) =>
        entry === 'cash'
          ? addPayment(current, { method: 'cash', receivedCents: parsed.cents })
          : addPayment(current, { method: entry, amountCents: parsed.cents }),
      );
      closeEntry();
      return next;
    } catch (failure) {
      setError(errorMessage(failure));
      return null;
    }
  }

  /** Enter / FINALIZAR: commit what is typed; finalize when the sale is fully paid. */
  function primaryAction() {
    if (busy) return;
    if (entry !== null && text !== '' && left > 0) {
      const next = commitEntry();
      // Cash is finalized in the same step: the change was already on screen.
      if (next && entry === 'cash' && canFinalize(next)) onFinalize(next);
      return;
    }
    if (ready) onFinalize(cart);
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== 'Enter') return;
    const target = event.target;
    // Enter on ordinary buttons (Voltar, remove, keypad) keeps its normal meaning.
    if (target instanceof HTMLButtonElement && !target.dataset.method) return;
    event.preventDefault();
    primaryAction();
  }

  useHotkeys({
    '1': () => choose('cash'),
    '2': () => choose('debit'),
    '3': () => choose('credit'),
    '4': () => choose('pix'),
  });

  return (
    <Modal
      title="Pagamento"
      titleExtra={
        <p className="text-xl">
          Total <strong className="money text-3xl">{formatBRL(total)}</strong>
        </p>
      }
      onClose={onClose}
      onKeyDown={onKeyDown}
      size="lg"
      footer={
        <>
          <Button onClick={onClose} size="lg" hotkey="Esc">
            Voltar
          </Button>
          <Button
            variant="success"
            size="xl"
            className="min-w-64"
            disabled={!willFinalize || busy}
            onClick={primaryAction}
            hotkey="Enter"
          >
            {busy ? 'Salvando…' : 'FINALIZAR'}
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-4 gap-2">
        {PAYMENT_METHODS.map((method) => {
          const selected =
            entry === method || (entry === null && ready && lastPayment?.method === method);
          return (
            <button
              key={method}
              type="button"
              data-method={method}
              aria-pressed={selected}
              onClick={() => choose(method)}
              className={`flex min-h-16 items-center justify-center gap-2 rounded-lg border-2 text-xl font-bold ${
                selected
                  ? 'border-primary bg-primary text-white'
                  : 'border-slate-400 bg-white hover:bg-slate-100'
              }`}
            >
              {PAYMENT_LABEL[method]}
              <kbd className="rounded border border-current/40 px-1.5 text-sm font-normal opacity-80">
                {METHOD_KEY[method]}
              </kbd>
            </button>
          );
        })}
      </div>

      <div className="mt-1.5 flex min-h-11 items-center justify-between gap-3">
        <p className="text-blue-950">
          {split ? 'Pagamento dividido: escolha a forma e digite o valor.' : ''}
        </p>
        <button
          type="button"
          aria-pressed={split}
          onClick={() => {
            setSplit((current) => !current);
            if (entry !== 'cash') closeEntry();
          }}
          className="min-h-11 shrink-0 rounded px-2 font-semibold text-primary underline"
        >
          {split ? 'Voltar ao pagamento simples' : 'Dividir pagamento'}
        </button>
      </div>

      {entry !== null && left > 0 && (
        <div className="flex flex-wrap items-start gap-4 rounded-lg border border-line bg-slate-50 p-3">
          <div className="min-w-64 flex-1 space-y-2.5">
            <MoneyInput
              ref={inputRef}
              label={
                entry === 'cash'
                  ? 'Dinheiro — valor recebido'
                  : `${PAYMENT_LABEL[entry]} — valor desta parte`
              }
              value={text}
              onChange={(next) => {
                setText(next);
                setError(null);
              }}
              error={error}
              size="lg"
              disabled={busy}
            />
            {entry === 'cash' && (
              <div className="grid grid-cols-5 gap-1.5" role="group" aria-label="Valores rápidos">
                {cashSuggestions(left).map((cents) => (
                  <button
                    key={cents}
                    type="button"
                    disabled={busy}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => {
                      setError(null);
                      onChange((current) =>
                        addPayment(current, { method: 'cash', receivedCents: cents }),
                      );
                      closeEntry();
                    }}
                    className="money min-h-12 rounded-lg border border-slate-400 bg-white px-1 text-lg font-semibold hover:bg-slate-100"
                  >
                    {formatBRL(cents).replace(',00', '')}
                  </button>
                ))}
              </div>
            )}
            <Button
              disabled={busy || !parsed.ok || parsed.cents <= 0}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => commitEntry()}
            >
              {entry === 'cash' ? 'Receber em dinheiro' : `Adicionar ${PAYMENT_LABEL[entry]}`}
            </Button>
          </div>
          <NumericKeypad
            disabled={busy}
            onKey={(key) => {
              setText((current) => applyKeypadKey(current, key));
              setError(null);
            }}
          />
        </div>
      )}
      {entry === null && error && (
        <p role="alert" className="mt-2 font-semibold text-danger">
          {error}
        </p>
      )}

      {cart.payments.length > 0 && (
        <div className="mt-2.5">
          <ul className="flex flex-wrap items-center gap-2" aria-label="Pagamentos">
            <li className="font-semibold" aria-hidden="true">
              Pagamentos:
            </li>
            {cart.payments.map((payment, index) => (
              <li
                key={index}
                className="flex items-center gap-1 rounded-lg border border-slate-400 bg-white pl-3 text-lg"
              >
                <span>
                  {PAYMENT_LABEL[payment.method]}{' '}
                  <strong className="money">{formatBRL(payment.amountCents)}</strong>
                  {payment.method === 'cash' &&
                    payment.receivedCents !== null &&
                    payment.receivedCents !== payment.amountCents && (
                      <span className="money text-base text-muted">
                        {' '}
                        (recebido {formatBRL(payment.receivedCents)})
                      </span>
                    )}
                </span>
                <button
                  type="button"
                  disabled={busy}
                  aria-label={`Remover pagamento em ${PAYMENT_LABEL[payment.method]} de ${formatBRL(payment.amountCents)}`}
                  onClick={() => {
                    setError(null);
                    onChange((current) => removePayment(current, index));
                  }}
                  className="inline-flex size-12 items-center justify-center rounded-lg text-xl text-danger hover:bg-red-50"
                >
                  ✕
                </button>
              </li>
            ))}
          </ul>
          {lastPayment && lastPayment.method !== 'cash' && (
            <p className="mt-1.5 text-lg">
              {lastPayment.method === 'pix'
                ? `Confira o Pix de ${formatBRL(lastPayment.amountCents)} no celular.`
                : `Passe ${formatBRL(lastPayment.amountCents)} na maquininha (${PAYMENT_LABEL[lastPayment.method].toLowerCase()}).`}
            </p>
          )}
        </div>
      )}

      <div
        aria-live="polite"
        className="mt-2.5 flex min-h-22 items-center justify-center rounded-lg border-2 border-dashed border-line px-4 py-2 text-center"
      >
        {ready ? (
          paidWithCash ? (
            totalChange(cart) > 0 ? (
              <ChangeDisplay cents={totalChange(cart)} />
            ) : (
              <p className="text-3xl font-bold text-success-strong">Valor exato — sem troco</p>
            )
          ) : (
            <p className="text-2xl font-bold text-success-strong">Pagamento completo</p>
          )
        ) : cashPreview ? (
          cashPreview.missingCents > 0 ? (
            <p className="text-3xl font-bold text-amber-800">
              Falta <span className="money">{formatBRL(cashPreview.missingCents)}</span>
            </p>
          ) : cashPreview.changeCents > 0 ? (
            <ChangeDisplay cents={cashPreview.changeCents} />
          ) : (
            <p className="text-3xl font-bold text-success-strong">Valor exato — sem troco</p>
          )
        ) : (
          <p className="text-2xl">
            Falta pagar: <strong className="money text-3xl">{formatBRL(left)}</strong>
          </p>
        )}
      </div>
    </Modal>
  );
}

function ChangeDisplay({ cents }: { cents: number }) {
  return (
    <p className="flex items-baseline gap-4 font-bold text-success-strong">
      <span className="text-3xl">TROCO</span>
      <span className="money text-[4.25rem] leading-none">{formatBRL(cents)}</span>
    </p>
  );
}
