import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useCart } from '../../app/cartContext';
import { Button } from '../../components/Button';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { Modal } from '../../components/Modal';
import { useAnyModalOpen } from '../../components/modalStack';
import { useToast } from '../../components/toastContext';
import { tierCodeFromScan } from '@charity-bazaar-pos/domain/barcode';
import {
  addCustom,
  addTier,
  cartItemCount,
  cartTotal,
  clearCart,
  decrementLine,
  incrementLine,
  removeLine,
} from '@charity-bazaar-pos/domain/cart';
import { formatSaleNumber } from '@charity-bazaar-pos/domain/cashDay';
import { CartNotEmptyError } from '@charity-bazaar-pos/domain/errors';
import { remaining, totalChange } from '@charity-bazaar-pos/domain/payment';
import { UNDO_WINDOW_MS } from '@charity-bazaar-pos/domain/sales';
import type { Cart, DraftPayment, PriceTier } from '@charity-bazaar-pos/domain/types';
import { useBeep } from '../../hooks/useBeep';
import { useHotkeys } from '../../hooks/useHotkeys';
import { useScanner } from '../../hooks/useScanner';
import { errorMessage } from '../../lib/errorMessages';
import { PAYMENT_LABEL, formatBRL, nowIso, pieces } from '../../lib/format';
import { refundText } from '../vendas/refundText';
import { SCAN_FIELD_ATTR } from '../../lib/scanGuard';
import { CartList } from './CartList';
import { CustomAmountModal } from './CustomAmountModal';
import { DevScannerPanel } from './DevScannerPanel';
import { LastSaleBanner, type LastSale } from './LastSaleBanner';
import { MovementModal } from './MovementModal';
import { PaymentModal } from './PaymentModal';
import { TierButtons } from './TierButtons';

type Notice = { kind: 'error' | 'warn'; text: string; key: number };
type OpenModal = 'custom' | 'payment' | 'clear' | 'movement' | null;

const SCAN_ERROR_MS = 3000;
const SCAN_WARNING_MS = 4000;
const FLASH_MS = 600;
/** The change stays on screen this long (or until the next sale starts). */
const LAST_SALE_MS = 60_000;

const newLineId = () => crypto.randomUUID();

/** "Pix R$ 10,00 e Dinheiro R$ 5,00": the payments already entered for the sale on screen. */
function describePayments(cart: Cart): string {
  const parts = cart.payments.map(
    (payment) => `${PAYMENT_LABEL[payment.method]} ${formatBRL(payment.amountCents)}`,
  );
  return parts.length <= 1
    ? parts.join('')
    : `${parts.slice(0, -1).join(', ')} e ${parts.at(-1) ?? ''}`;
}

export function SaleScreen({ tiers }: { tiers: PriceTier[] }) {
  const { cart, apply, finalize, undo, recovered, dismissRecovered, draftSaveFailed } = useCart();
  const toast = useToast();
  const beep = useBeep();
  const anyModalOpen = useAnyModalOpen();

  const [modal, setModal] = useState<OpenModal>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [flash, setFlash] = useState<{ lineId: string; key: number } | null>(null);
  const [lastSale, setLastSale] = useState<LastSale | null>(null);
  const [lastPayments, setLastPayments] = useState<readonly DraftPayment[]>([]);
  const [canUndo, setCanUndo] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const busyRef = useRef(false);
  const sequence = useRef(0);
  const timers = useRef<{ notice?: number; flash?: number; undo?: number; lastSale?: number }>({});

  useEffect(() => {
    const pending = timers.current;
    return () => Object.values(pending).forEach((id) => clearTimeout(id));
  }, []);

  const activeTiers = useMemo(() => tiers.filter((tier) => tier.active), [tiers]);
  const tiersByCode = useMemo(() => new Map(tiers.map((tier) => [tier.code, tier])), [tiers]);
  const total = cartTotal(cart);
  const itemCount = cartItemCount(cart);
  const isEmpty = cart.lines.length === 0;

  const showNotice = useCallback((kind: Notice['kind'], text: string, ms: number) => {
    clearTimeout(timers.current.notice);
    setNotice({ kind, text, key: ++sequence.current });
    timers.current.notice = window.setTimeout(() => setNotice(null), ms);
  }, []);

  /** Every change to the lines goes through here: warns when it wipes partial payments. */
  const changeLines = useCallback(
    (change: (cart: Cart) => Cart): Cart | null => {
      try {
        let removed = '';
        const next = apply((current) => {
          removed = describePayments(current);
          return change(current);
        });
        if (removed !== '' && next.payments.length === 0) {
          toast.show({
            kind: 'warn',
            message: `O total mudou. O pagamento já lançado (${removed}) foi removido para você refazer.`,
            durationMs: 8000,
          });
        }
        // The next sale has started: the previous sale's banner has done its job.
        if (next.lines.length > 0) setLastSale(null);
        return next;
      } catch (error) {
        toast.show({ kind: 'error', message: errorMessage(error) });
        return null;
      }
    },
    [apply, toast],
  );

  const addTierToCart = useCallback(
    (tier: PriceTier) => {
      const next = changeLines((current) => addTier(current, tier, newLineId()));
      if (!next) return false;
      const line = next.lines.find((l) => l.tierId === tier.id && l.priceCents === tier.priceCents);
      if (line) {
        clearTimeout(timers.current.flash);
        setFlash({ lineId: line.lineId, key: ++sequence.current });
        timers.current.flash = window.setTimeout(() => setFlash(null), FLASH_MS);
      }
      return true;
    },
    [changeLines],
  );

  const handleScan = useCallback(
    (scan: string) => {
      const code = tierCodeFromScan(scan) ?? scan;
      const tier = tiersByCode.get(code);
      if (!tier) {
        beep.error();
        showNotice('error', `Etiqueta não reconhecida: ${code.slice(0, 30)}`, SCAN_ERROR_MS);
        return;
      }
      if (!addTierToCart(tier)) {
        beep.error();
        return;
      }
      beep.success();
      if (tier.active) {
        setNotice((current) => (current?.kind === 'error' ? null : current));
      } else {
        showNotice(
          'warn',
          `Esta etiqueta é de uma faixa desativada (${formatBRL(tier.priceCents)}). Item adicionado.`,
          SCAN_WARNING_MS,
        );
      }
    },
    [addTierToCart, beep, showNotice, tiersByCode],
  );

  const handleRefusedScan = useCallback(() => {
    beep.error();
    toast.show({ kind: 'warn', message: 'Feche esta janela antes de ler etiquetas.' });
  }, [beep, toast]);

  const scanFieldRef = useRef<HTMLInputElement>(null);
  const onScanFieldKeyDown = useScanner(scanFieldRef, {
    active: !anyModalOpen,
    onScan: handleScan,
    onRefusedScan: handleRefusedScan,
  });

  async function handleFinalize(finalCart: Cart) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    const changeCents = totalChange(finalCart);
    const paidWithCash = finalCart.payments.some((payment) => payment.method === 'cash');
    const startedAt = performance.now();
    try {
      const sale = await finalize(nowIso());
      const elapsed = performance.now() - startedAt;
      // Read by the e2e test to record the "finalize sale" time (spec section 17).
      (window as Window & { __lastFinalizeMs?: number }).__lastFinalizeMs = elapsed;
      setModal(null);
      setSaveError(false);
      // A scan error from the finished sale must not linger over the next customer.
      clearTimeout(timers.current.notice);
      setNotice(null);
      beep.saleDone();
      setLastSale({ saleId: sale.id, label: formatSaleNumber(sale), changeCents, paidWithCash });
      setLastPayments(finalCart.payments);
      setCanUndo(true);
      clearTimeout(timers.current.undo);
      clearTimeout(timers.current.lastSale);
      timers.current.undo = window.setTimeout(() => setCanUndo(false), UNDO_WINDOW_MS);
      timers.current.lastSale = window.setTimeout(() => setLastSale(null), LAST_SALE_MS);
    } catch (error) {
      // Never clear the cart on failure: the sale is still on screen to try again.
      console.error('Could not save the sale', error);
      setSaveError(true);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  async function handleUndo() {
    if (!lastSale || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await undo(lastSale.saleId, nowIso());
      toast.show({
        kind: 'info',
        message: `Venda ${lastSale.label} desfeita. As peças voltaram para a tela. ${refundText(lastPayments)}`,
        durationMs: 10_000,
      });
      setLastSale(null);
      setCanUndo(false);
    } catch (error) {
      console.error('Could not undo the sale', error);
      toast.show({
        kind: 'error',
        message:
          error instanceof CartNotEmptyError
            ? 'Termine ou limpe a venda atual antes de desfazer a anterior.'
            : errorMessage(error),
      });
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  /** Opening the payment window means the operator moved on: an old scan error goes away. */
  function openPayment() {
    if (isEmpty) return;
    clearTimeout(timers.current.notice);
    setNotice(null);
    setModal('payment');
  }

  useHotkeys(
    {
      F2: () => setModal('custom'),
      F4: openPayment,
      F8: () => !isEmpty && setModal('clear'),
      F9: () => setModal('movement'),
    },
    !anyModalOpen,
  );

  return (
    <div className="flex min-h-0 flex-1 text-[18px]">
      <section className="flex min-h-0 min-w-0 flex-1 flex-col border-r border-line bg-white">
        <div className="space-y-2 p-3">
          <label className="sr-only" htmlFor="scan-field">
            Leia a etiqueta ou digite o código
          </label>
          <input
            id="scan-field"
            ref={scanFieldRef}
            onKeyDown={onScanFieldKeyDown}
            type="text"
            // No on-screen keyboard on tablets: a hardware scanner/keyboard still types here.
            inputMode="none"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            maxLength={40}
            placeholder="Leia a etiqueta ou digite o código"
            {...{ [SCAN_FIELD_ATTR]: '' }}
            className="min-h-12 w-full rounded-lg border-2 border-slate-400 bg-white px-3 text-xl uppercase placeholder:normal-case focus:border-primary"
          />
          <div aria-live="assertive">
            {notice?.kind === 'error' && (
              <p
                key={notice.key}
                className="rounded-lg border-2 border-danger bg-danger px-4 py-3 text-2xl font-bold text-white"
              >
                <span aria-hidden="true">✕ </span>
                {notice.text}
              </p>
            )}
          </div>
          <div aria-live="polite" className="space-y-2">
            {notice?.kind === 'warn' && (
              <p
                key={notice.key}
                className="rounded-lg border-2 border-amber-600 bg-amber-100 px-4 py-2 font-semibold text-amber-950"
              >
                <span aria-hidden="true">⚠ </span>
                {notice.text}
              </p>
            )}
            {lastSale && (
              <LastSaleBanner
                sale={lastSale}
                canUndo={canUndo}
                busy={busy}
                onUndo={() => void handleUndo()}
              />
            )}
            {recovered && !isEmpty && (
              <p className="flex items-center justify-between gap-3 rounded-lg border-2 border-primary bg-blue-50 px-4 py-2 text-blue-950">
                <span>
                  <span aria-hidden="true">ℹ </span>Recuperamos uma venda que estava em andamento.
                </span>
                <button
                  type="button"
                  onClick={dismissRecovered}
                  className="min-h-10 rounded px-2 font-semibold underline"
                >
                  Entendi
                </button>
              </p>
            )}
            {draftSaveFailed && (
              <p className="rounded-lg border-2 border-danger bg-red-50 px-4 py-2 font-semibold text-danger">
                Atenção: não foi possível guardar esta venda no computador. Não feche nem recarregue
                a página antes de finalizar.
              </p>
            )}
          </div>
        </div>

        <CartList
          cart={cart}
          flash={flash}
          onIncrement={(lineId) => changeLines((current) => incrementLine(current, lineId))}
          onDecrement={(lineId) => changeLines((current) => decrementLine(current, lineId))}
          onRemove={(lineId) => changeLines((current) => removeLine(current, lineId))}
        />

        <footer className="flex items-end justify-between gap-4 border-t-2 border-slate-400 bg-slate-50 px-4 py-2">
          <div className="pb-2">
            <p className="text-xl text-muted">{isEmpty ? 'Nenhuma peça' : pieces(itemCount)}</p>
            {cart.payments.length > 0 && (
              <p data-testid="already-paid" className="font-semibold text-blue-950">
                Pagamento lançado: {describePayments(cart)}
                {remaining(cart) > 0 && (
                  <>
                    {' '}
                    · falta <span className="money">{formatBRL(remaining(cart))}</span>
                  </>
                )}
              </p>
            )}
          </div>
          <p aria-live="polite" className="flex items-baseline gap-4 font-bold">
            <span className="text-2xl">TOTAL</span>
            <span data-testid="cart-total" className="money text-[3.75rem] leading-none">
              {formatBRL(total)}
            </span>
          </p>
        </footer>
      </section>

      <aside className="flex w-[22rem] shrink-0 flex-col gap-3 bg-surface p-3 xl:w-[27rem]">
        <div className="min-h-0 flex-1 overflow-y-auto">
          {activeTiers.length === 0 && (
            <p className="mb-2 rounded-lg border-2 border-amber-600 bg-amber-50 px-3 py-2 font-semibold text-amber-950">
              As faixas de preço ainda não chegaram a este computador. Confira a internet; elas
              aparecem aqui sozinhas.
            </p>
          )}
          <TierButtons tiers={activeTiers} onPick={(tier) => addTierToCart(tier)}>
            <button
              type="button"
              onClick={() => setModal('custom')}
              className="flex min-h-[4.5rem] flex-col items-center justify-center rounded-lg border-2 border-slate-500 bg-white px-2 text-xl leading-tight font-bold hover:bg-slate-100"
            >
              Valor avulso
              <kbd className="text-sm font-normal text-muted">F2</kbd>
            </button>
          </TierButtons>
        </div>
        <Button onClick={() => setModal('movement')} hotkey="F9">
          Movimentar gaveta
        </Button>
        <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-2">
          <Button
            size="xl"
            disabled={isEmpty}
            onClick={() => setModal('clear')}
            hotkey="F8"
            className="px-3 text-xl"
          >
            Limpar
          </Button>
          <Button
            variant="primary"
            size="xl"
            disabled={isEmpty}
            onClick={openPayment}
            hotkey="F4"
            className="px-3 text-3xl"
          >
            PAGAR
          </Button>
        </div>
      </aside>

      {modal === 'custom' && (
        <CustomAmountModal
          onClose={() => setModal(null)}
          onAdd={(priceCents, label) => {
            if (changeLines((current) => addCustom(current, priceCents, newLineId(), label))) {
              setModal(null);
            }
          }}
        />
      )}
      {modal === 'payment' && !isEmpty && (
        <PaymentModal
          cart={cart}
          busy={busy}
          onChange={apply}
          onFinalize={(finalCart) => void handleFinalize(finalCart)}
          onClose={() => setModal(null)}
        />
      )}
      {modal === 'movement' && <MovementModal onClose={() => setModal(null)} />}
      {modal === 'clear' && (
        <ConfirmDialog
          title="Limpar esta venda?"
          confirmLabel="Limpar venda"
          danger
          onCancel={() => setModal(null)}
          onConfirm={() => {
            apply(() => clearCart());
            dismissRecovered();
            setModal(null);
          }}
        >
          <p>As peças serão removidas da tela.</p>
          {cart.payments.length > 0 && (
            <p className="mt-2 font-semibold text-danger">
              Atenção: esta venda já tem pagamento lançado ({describePayments(cart)}). Se o cliente
              já pagou, devolva o dinheiro ou estorne o cartão/Pix.
            </p>
          )}
        </ConfirmDialog>
      )}
      {saveError && (
        <Modal
          title="Não foi possível salvar a venda"
          tone="danger"
          size="sm"
          onClose={() => setSaveError(false)}
          footer={
            <>
              <Button onClick={() => setSaveError(false)}>Voltar para a venda</Button>
              <Button
                variant="primary"
                data-autofocus
                disabled={busy}
                onClick={() => void handleFinalize(cart)}
              >
                Tentar de novo
              </Button>
            </>
          }
        >
          <p className="text-lg">
            Nada foi perdido: a venda continua na tela. Tente de novo. Se continuar, chame a
            responsável.
          </p>
        </Modal>
      )}

      {import.meta.env.DEV && <DevScannerPanel tiers={tiers} />}
    </div>
  );
}
