import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { Button } from '../../components/Button';
import { EmptyState } from '../../components/EmptyState';
import { useToast } from '../../components/toastContext';
import { useSessionView } from '../../hooks/useSessions';
import { errorMessage } from '../../lib/errorMessages';
import { formatBRL, formatDate, formatDateTime, formatTime } from '../../lib/format';
import { downloadBackup, downloadSessionCsv } from '../backup/exportActions';
import { DifferenceMessage, SessionSummaryTable } from './SessionSummaryTable';

/** Printable summary of a closed cash session (spec 11.5). */
export default function ResumoPage() {
  const { sessionId } = useParams();
  const view = useSessionView(sessionId);
  const toast = useToast();
  const [busy, setBusy] = useState<'csv' | 'backup' | null>(null);

  if (view === undefined) return null;
  if (view === null) {
    return (
      <EmptyState title="Resumo não encontrado">
        <Link to="/vendas" className="font-semibold text-primary underline">
          Ir para Vendas
        </Link>
      </EmptyState>
    );
  }

  const { session, summary } = view;
  if (session.closedAt === null) {
    return (
      <EmptyState title="Este caixa ainda está aberto">
        <p>O resumo fica pronto depois de fechar o caixa.</p>
        <Link to="/fechar" className="mt-3 inline-block font-semibold text-primary underline">
          Fechar caixa
        </Link>
      </EmptyState>
    );
  }

  async function run(kind: 'csv' | 'backup') {
    setBusy(kind);
    try {
      if (kind === 'csv') {
        await downloadSessionCsv(session);
        toast.show({
          kind: 'success',
          message: 'Dois arquivos baixados: vendas e itens. Veja na pasta Downloads.',
        });
      } else {
        const fileName = await downloadBackup();
        toast.show({ kind: 'success', message: `Backup salvo na pasta Downloads: ${fileName}` });
      }
    } catch (error) {
      console.error('Export failed', error);
      toast.show({ kind: 'error', message: errorMessage(error) });
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="mx-auto grid w-full max-w-5xl items-start gap-4 p-4 lg:grid-cols-[minmax(0,1fr)_17rem] print:block print:max-w-none print:p-0">
      <div className="rounded-lg border border-line bg-white p-5 print:border-0 print:p-0">
        <p className="text-sm font-semibold tracking-wide text-muted uppercase">
          Bazar Casa Transitória — Fechamento de caixa
        </p>
        <h1 className="text-3xl font-bold">Resumo do caixa</h1>
        <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-1 text-lg">
          <div>
            <dt className="inline font-semibold">Caixa: </dt>
            <dd className="inline">{session.registerName}</dd>
          </div>
          <div>
            <dt className="inline font-semibold">Operador: </dt>
            <dd className="inline">{session.operatorName}</dd>
          </div>
          <div>
            <dt className="inline font-semibold">Aberto: </dt>
            <dd className="inline">{formatDateTime(session.openedAt)}</dd>
          </div>
          <div>
            <dt className="inline font-semibold">Fechado: </dt>
            <dd className="inline">
              {formatDate(session.closedAt) === formatDate(session.openedAt)
                ? `às ${formatTime(session.closedAt)}`
                : formatDateTime(session.closedAt)}
            </dd>
          </div>
        </dl>

        <div className="mt-4">
          <SessionSummaryTable summary={summary} />
        </div>

        <table className="mt-1 w-full border-collapse text-lg">
          <tbody>
            <tr className="border-b border-line text-xl font-bold">
              <th scope="row" className="py-1.5 pr-4 text-left">
                Dinheiro contado na gaveta
              </th>
              <td className="money py-1.5 text-right">
                {formatBRL(summary.countedCashCents ?? 0)}
              </td>
            </tr>
          </tbody>
        </table>

        {summary.differenceCents !== null && (
          <div className="mt-3">
            <DifferenceMessage differenceCents={summary.differenceCents} />
          </div>
        )}

        {session.closingNotes && (
          <p className="mt-3 text-lg whitespace-pre-wrap">
            <strong>Observações:</strong> {session.closingNotes}
          </p>
        )}

        <p className="mt-10 hidden text-lg print:block">
          Conferido por: ______________________________________
        </p>
      </div>

      <div className="no-print space-y-3">
        <Button variant="primary" size="lg" className="w-full" onClick={() => window.print()}>
          Imprimir resumo
        </Button>
        <Button
          size="lg"
          className="w-full"
          disabled={busy !== null}
          onClick={() => void run('csv')}
        >
          Baixar vendas (CSV)
        </Button>
        <Button
          size="lg"
          className="w-full"
          disabled={busy !== null}
          onClick={() => void run('backup')}
        >
          Fazer backup agora
        </Button>
        <p className="rounded-lg border border-amber-600 bg-amber-50 px-3 py-2 text-amber-950">
          Recomendado: faça o backup e guarde o arquivo num pen drive ou envie para o seu e-mail.
        </p>
        <p className="flex flex-col gap-2 pt-1">
          <Link to="/abrir" className="font-semibold text-primary underline">
            Abrir o caixa de novo
          </Link>
          <Link to="/vendas" className="font-semibold text-primary underline">
            Ver as vendas
          </Link>
        </p>
      </div>
    </section>
  );
}
