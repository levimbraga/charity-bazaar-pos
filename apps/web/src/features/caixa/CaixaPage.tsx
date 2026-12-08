import { Link } from 'react-router';
import { useCart } from '../../app/cartContext';
import { LockIcon } from '../../components/icons';
import { useCurrentSession } from '../../hooks/useCurrentSession';
import { useTiers } from '../../hooks/useTiers';
import { SaleScreen } from './SaleScreen';

export function CaixaPage() {
  const { loading, session } = useCurrentSession();
  const { ready } = useCart();
  const tiers = useTiers();

  if (loading || !ready || !tiers) return null;

  if (!session) {
    return (
      <section className="flex flex-1 items-center justify-center p-6">
        <div className="flex w-full max-w-md flex-col items-center gap-5 rounded-lg border border-slate-400 bg-white p-8 text-center">
          <div className="text-slate-400">
            <LockIcon />
          </div>
          <h1 className="text-3xl font-bold">O caixa está fechado</h1>
          <Link
            to="/abrir"
            className="inline-flex min-h-[4.5rem] w-full items-center justify-center rounded-lg bg-primary px-6 text-2xl font-bold text-white hover:bg-primary-strong"
          >
            Abrir caixa
          </Link>
        </div>
      </section>
    );
  }

  return <SaleScreen tiers={tiers} />;
}
