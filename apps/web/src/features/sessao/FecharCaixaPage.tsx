import { useId, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useCart } from '../../app/cartContext';
import { Button } from '../../components/Button';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { EmptyState } from '../../components/EmptyState';
import { LockIcon } from '../../components/icons';
import { MoneyInput } from '../../components/MoneyInput';
import { CLOSING_NOTES_MAX, closeSession } from '../../db/repo/sessionsRepo';
import { MAX_DRAWER_CENTS, parseBRLDetailed } from '@caixa/domain/money';
import type { CashSession } from '@caixa/domain/v1/types';
import { useCurrentSession } from '../../hooks/useCurrentSession';
import { useOpenSessionIntegrity, useSessions, useSessionView } from '../../hooks/useSessions';
import { errorMessage } from '../../lib/errorMessages';
import { formatBRL, formatTime, nowIso } from '../../lib/format';
import { DifferenceMessage, SessionSummaryTable } from './SessionSummaryTable';

function ClosedRegister() {
  const lastClosed = useSessions()?.find((session) => session.closedAt !== null);
  return (
    <EmptyState icon={<LockIcon />} title="O caixa já está fechado">
      <p>Não há caixa aberto para fechar.</p>
      <p className="mt-3 flex flex-wrap justify-center gap-x-6 gap-y-2">
        <Link to="/abrir" className="text-link">
          Abrir caixa
        </Link>
        {lastClosed && (
          <Link to={`/resumo/${lastClosed.id}`} className="text-link">
            Ver o resumo do último fechamento
          </Link>
        )}
      </p>
    </EmptyState>
  );
}

function CloseForm({ session }: { session: CashSession }) {
  const navigate = useNavigate();
  const notesId = useId();
  const view = useSessionView(session.id);
  const issues = useOpenSessionIntegrity();
  const [countedText, setCountedText] = useState('');
  const [notes, setNotes] = useState('');
  const [countError, setCountError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  if (!view) return null;
  const { summary } = view;
  const counted = parseBRLDetailed(countedText, MAX_DRAWER_CENTS);
  const difference = counted.ok ? counted.cents - summary.expectedCashCents : null;

  function askToClose() {
    setFormError(null);
    if (!counted.ok) {
      setCountError(
        counted.reason === 'too_large'
          ? 'O valor máximo é R$ 99.999,99.'
          : 'Conte o dinheiro da gaveta e digite o valor. Se não tiver nada, digite 0.',
      );
      return;
    }
    setConfirming(true);
  }

  async function close() {
    if (!counted.ok || busy) return;
    setBusy(true);
    try {
      await closeSession({ countedCashCents: counted.cents, closingNotes: notes }, nowIso());
      await navigate(`/resumo/${session.id}`);
    } catch (error) {
      console.error('Could not close the cash session', error);
      setFormError(errorMessage(error));
      setConfirming(false);
      setBusy(false);
    }
  }

  return (
    <section className="mx-auto w-full max-w-5xl p-4">
      <h1 className="text-3xl font-bold">Fechar caixa</h1>
      <p className="mb-3 text-muted">
        {session.registerName} · Operador: {session.operatorName} · Aberto às{' '}
        {formatTime(session.openedAt)}
      </p>

      {issues && issues.length > 0 && (
        <p
          role="alert"
          className="mb-3 rounded-lg border-2 border-amber-600 bg-amber-50 px-4 py-3 text-lg text-amber-950"
        >
          <strong>Atenção:</strong> {issues.length === 1 ? 'a venda' : 'as vendas'} nº{' '}
          {[...new Set(issues.map((issue) => issue.saleNumber))].join(', ')}{' '}
          {issues.length === 1 ? 'tem valores que não fecham' : 'têm valores que não fecham'}. Anote
          e avise a responsável. O caixa pode ser fechado mesmo assim.
        </p>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-lg border border-line bg-white p-4">
          <h2 className="mb-2 text-xl font-bold">Vendas deste caixa</h2>
          <SessionSummaryTable summary={summary} />
        </div>

        <div className="space-y-4 rounded-lg border border-line bg-white p-4">
          <MoneyInput
            label="Quanto dinheiro tem na gaveta agora? (conte tudo, inclusive o fundo de troco)"
            value={countedText}
            onChange={(text) => {
              setCountedText(text);
              setCountError(null);
            }}
            error={countError}
            hint={`O sistema espera ${formatBRL(summary.expectedCashCents)} em dinheiro.`}
            size="lg"
            autoFocus
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                askToClose();
              }
            }}
          />
          <div aria-live="polite" className="min-h-[5.5rem]">
            {difference !== null && <DifferenceMessage differenceCents={difference} />}
          </div>
          <div>
            <label htmlFor={notesId} className="mb-1 block font-semibold">
              Observações (opcional)
            </label>
            <textarea
              id={notesId}
              rows={2}
              maxLength={CLOSING_NOTES_MAX}
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              className="w-full rounded-lg border-2 border-slate-400 px-3 py-2 text-lg focus:border-primary"
            />
          </div>
          {formError && (
            <p role="alert" className="font-semibold text-danger">
              {formError}
            </p>
          )}
          <Button variant="primary" size="xl" className="w-full" onClick={askToClose}>
            Fechar caixa
          </Button>
        </div>
      </div>

      {confirming && (
        <ConfirmDialog
          title="Fechar o caixa?"
          confirmLabel={busy ? 'Fechando…' : 'Fechar caixa'}
          busy={busy}
          onConfirm={() => void close()}
          onCancel={() => setConfirming(false)}
        >
          <p>Depois de fechado, não dá para vender nem cancelar vendas deste caixa.</p>
          {difference !== null && difference !== 0 && (
            <p className="mt-2 font-semibold">
              {difference > 0 ? 'Sobrou' : 'Faltou'}{' '}
              <span className="money">{formatBRL(Math.abs(difference))}</span> na contagem.
            </p>
          )}
        </ConfirmDialog>
      )}
    </section>
  );
}

export default function FecharCaixaPage() {
  const { loading, session } = useCurrentSession();
  const { ready, cart } = useCart();

  if (loading || !ready) return null;
  if (!session) return <ClosedRegister />;

  if (cart.lines.length > 0) {
    return (
      <section className="flex flex-1 items-center justify-center p-6">
        <div className="w-full max-w-xl rounded-lg border-2 border-amber-600 bg-amber-50 p-6 text-center">
          <h1 className="text-2xl font-bold text-amber-950">
            Termine ou limpe a venda em andamento antes de fechar o caixa.
          </h1>
          <Link
            to="/"
            className="mt-5 inline-flex min-h-14 items-center justify-center rounded-lg bg-primary px-6 text-xl font-bold text-white hover:bg-primary-strong"
          >
            Voltar para a venda
          </Link>
        </div>
      </section>
    );
  }

  return <CloseForm session={session} />;
}
