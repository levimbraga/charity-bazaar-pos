import { useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { useCart } from '../../app/cartContext';
import { LockIcon } from '../../components/icons';
import { joinDay } from '../../db/repo/cashDaysRepo';
import { getOperator, type RegisterState } from '../../db/repo/terminalRepo';
import { cartTotal } from '@charity-bazaar-pos/domain/cart';
import { dayKeyOfCashDay, formatDayKey } from '@charity-bazaar-pos/domain/dates';
import { useOnline } from '../../hooks/useOnline';
import { useRegister } from '../../hooks/useRegister';
import { useSyncStatus } from '../../hooks/useSync';
import { useTiers } from '../../hooks/useTiers';
import type { ServerCashDay } from '@charity-bazaar-pos/domain/sync';
import { formatBRL, formatTime } from '../../lib/format';
import { SaleScreen } from './SaleScreen';

const PRIMARY_LINK =
  'inline-flex min-h-[4.5rem] w-full items-center justify-center rounded-lg bg-primary px-6 text-2xl font-bold text-white hover:bg-primary-strong';
const SECONDARY_LINK =
  'inline-flex min-h-14 w-full items-center justify-center rounded-lg border border-slate-400 bg-white px-6 text-xl font-semibold hover:bg-slate-100';

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-1 items-center justify-center p-6">
      <div className="flex w-full max-w-lg flex-col items-center gap-4 rounded-lg border border-slate-400 bg-white p-8 text-center">
        <div className="text-slate-400">
          <LockIcon />
        </div>
        <h1 className="text-3xl font-bold">{title}</h1>
        {children}
      </div>
    </section>
  );
}

/**
 * Another computer closed the day while this one had a sale on the screen. The
 * customer is still there, so finishing that sale is the first thing offered.
 */
function FinishSale({ day, totalCents }: { day: ServerCashDay; totalCents: number }) {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);

  async function finish() {
    setBusy(true);
    try {
      const operator = await getOperator();
      if (operator?.dayId !== day.id) {
        await navigate('/abrir');
        return;
      }
      await joinDay(day.id, operator.name, { late: true });
    } catch (error) {
      console.error('Could not go back to the sale', error);
      await navigate('/abrir');
    }
  }

  return (
    <>
      <p
        className="w-full rounded-lg border-2 border-amber-600 bg-amber-50 px-4 py-3 text-lg text-amber-950"
        data-testid="sale-kept"
      >
        A venda de <strong className="money">{formatBRL(totalCents)}</strong> que estava na tela
        está guardada. Se terminar agora, ela entra no dia de hoje como “após o fechamento”.
      </p>
      <button type="button" disabled={busy} onClick={() => void finish()} className={PRIMARY_LINK}>
        Terminar esta venda
      </button>
    </>
  );
}

/** The register is not selling: say why and offer the one thing to do next. */
function ClosedRegister({ state }: { state: Exclude<RegisterState, { kind: 'selling' }> }) {
  const online = useOnline();
  const sync = useSyncStatus();
  const { cart } = useCart();
  const serverReachable = online && sync.state !== 'offline' && sync.state !== 'error';

  if (state.kind === 'needs-join') {
    return (
      <Card title="O caixa de hoje já está aberto">
        <p className="text-lg text-slate-700">
          Aberto por {state.day.openedBy} às {formatTime(state.day.openedAt)}. Este computador usa o
          mesmo caixa.
        </p>
        <Link to="/abrir" className={PRIMARY_LINK}>
          Entrar no caixa
        </Link>
      </Card>
    );
  }

  if (state.kind === 'closed-today') {
    const { day } = state;
    return (
      <Card title="O caixa de hoje já foi fechado">
        <p className="text-lg text-slate-700">
          Fechado{day.closedBy ? ` por ${day.closedBy}` : ''}
          {day.closedAt ? ` às ${formatTime(day.closedAt)}` : ''}.
        </p>
        {cart.lines.length > 0 ? (
          <>
            <FinishSale day={day} totalCents={cartTotal(cart)} />
            <Link to={`/resumo/${day.id}`} className={SECONDARY_LINK}>
              Ver o resumo do dia
            </Link>
          </>
        ) : (
          <>
            <Link to={`/resumo/${day.id}`} className={PRIMARY_LINK}>
              Ver o resumo do dia
            </Link>
            <Link to="/abrir" className={SECONDARY_LINK}>
              Continuar vendendo hoje
            </Link>
          </>
        )}
      </Card>
    );
  }

  if (state.kind === 'needs-open' && state.forgotten.length > 0) {
    const [first] = state.forgotten;
    const label = first ? formatDayKey(dayKeyOfCashDay(first.id)) : '';
    return (
      <Card title={`O caixa do dia ${label} ficou aberto`}>
        <p className="text-lg text-slate-700">
          Feche esse dia antes de abrir o caixa de hoje, para as vendas de um dia não se misturarem
          com as do outro.
        </p>
        <Link to={`/fechar/${first?.id ?? ''}`} className={PRIMARY_LINK}>
          Fechar o dia {label}
        </Link>
        {serverReachable ? (
          <p className="text-muted">Fechar o dia precisa de internet.</p>
        ) : (
          <>
            <p className="font-semibold text-amber-900">
              Sem internet não dá para fechar o dia agora.
            </p>
            <Link to="/abrir" className={SECONDARY_LINK}>
              Abrir o caixa de hoje mesmo assim
            </Link>
          </>
        )}
      </Card>
    );
  }

  return (
    <Card title="O caixa está fechado">
      <p className="text-lg text-slate-700">O caixa de hoje ainda não foi aberto.</p>
      <Link to="/abrir" className={PRIMARY_LINK}>
        Abrir caixa
      </Link>
    </Card>
  );
}

export function CaixaPage() {
  const register = useRegister();
  const { ready } = useCart();
  const tiers = useTiers();

  if (!register || !ready || !tiers) return null;
  const { state } = register;
  if (state.kind === 'selling') return <SaleScreen tiers={tiers} />;
  // Unpaired is handled by the layout (it shows the pairing screen instead).
  if (state.kind === 'unpaired') return null;
  return <ClosedRegister state={state} />;
}
