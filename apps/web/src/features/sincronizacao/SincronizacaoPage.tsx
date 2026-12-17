import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { syncSummary } from '../../app/syncSummary';
import { Button } from '../../components/Button';
import { StorageProtection } from '../../components/StorageProtection';
import { useToast } from '../../components/toastContext';
import { retryProblem } from '../../db/repo/outboxRepo';
import { useNow } from '../../hooks/useNow';
import { useOnline } from '../../hooks/useOnline';
import { useRegister } from '../../hooks/useRegister';
import { useSyncInfo, useSyncStatus } from '../../hooks/useSync';
import { formatDateTime, nowIso, records } from '../../lib/format';
import { syncEngine } from '../../sync/engine';
import { describeOp, describeProblem } from './problemText';

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <tr className="border-b border-line last:border-0">
      <th scope="row" className="py-2 pr-6 text-left align-top font-semibold whitespace-nowrap">
        {label}
      </th>
      <td className="py-2">{children}</td>
    </tr>
  );
}

const TONE_BOX = {
  ok: 'border-success bg-green-50 text-success-strong',
  busy: 'border-primary bg-blue-50 text-blue-950',
  offline: 'border-amber-600 bg-amber-50 text-amber-950',
  problem: 'border-danger bg-red-50 text-danger',
  late: 'border-danger bg-red-50 text-danger',
} as const;

/** What this computer still has to send, when it last talked to the server, and what went wrong. */
export default function SincronizacaoPage() {
  const status = useSyncStatus();
  const info = useSyncInfo();
  const register = useRegister();
  const online = useOnline();
  const now = useNow();
  const toast = useToast();
  const [busy, setBusy] = useState(false);

  if (!info || !register) return null;
  const summary = syncSummary(status, info, online, now);
  const terminal = register.identity?.terminal ?? null;

  async function syncNow() {
    setBusy(true);
    const after = await syncEngine.request();
    setBusy(false);
    toast.show(
      after.state === 'idle'
        ? { kind: 'success', message: 'Sincronizado.' }
        : {
            kind: 'warn',
            message:
              after.state === 'offline'
                ? 'Sem internet agora. As vendas continuam guardadas neste computador.'
                : after.state === 'later'
                  ? 'Os dados vão ser enviados mais tarde. Pode continuar vendendo normalmente.'
                  : 'Não foi possível sincronizar agora. O sistema continua tentando sozinho.',
          },
    );
  }

  async function retry(opId: string) {
    await retryProblem(opId, nowIso());
    void syncEngine.request();
    toast.show({ kind: 'info', message: 'Voltou para a fila de envio.' });
  }

  return (
    <section className="mx-auto w-full max-w-3xl space-y-4 p-4">
      <h1 className="text-3xl font-bold">Sincronização</h1>

      <div
        role="status"
        data-testid="sync-status"
        className={`rounded-lg border-2 px-4 py-3 text-2xl font-bold ${TONE_BOX[summary.tone]}`}
      >
        {summary.text}
        {summary.since}
      </div>

      <p className="text-lg text-slate-700">
        Cada venda fica guardada neste computador na hora e é enviada sozinha para a nuvem do bazar
        quando há internet. <strong>Sem internet, pode continuar vendendo.</strong>
      </p>

      <div className="rounded-lg border border-line bg-white px-4 py-1">
        <table className="w-full text-lg">
          <tbody>
            <Row label="Este computador">
              {terminal ? `${terminal.name} (letra ${terminal.shortCode})` : 'Ainda não ligado'}
            </Row>
            <Row label="A enviar">
              <span data-testid="sync-pending">
                {info.pending === 0 ? 'Nada: está tudo enviado' : records(info.pending)}
              </span>
              {info.pending > 0 && (
                <span className="text-muted">
                  {' '}
                  (uma venda espera 15 segundos antes de ir, para o “Desfazer” funcionar)
                </span>
              )}
            </Row>
            <Row label="Última sincronização">
              {info.lastSyncAt ? formatDateTime(info.lastSyncAt) : 'Ainda não houve'}
            </Row>
            <Row label="Armazenamento protegido">
              <StorageProtection />
            </Row>
            {status.lastError && (
              <Row label="Detalhe técnico">
                <span className="text-base break-words text-muted">{status.lastError}</span>
              </Row>
            )}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Button
          variant="primary"
          size="lg"
          disabled={busy || !terminal}
          onClick={() => void syncNow()}
        >
          {busy ? 'Sincronizando…' : 'Sincronizar agora'}
        </Button>
        {info.blocked && (
          <Link to="/parear" className="text-link">
            Ligar este computador de novo
          </Link>
        )}
      </div>

      {info.blocked && (
        <p className="rounded-lg border-2 border-danger bg-red-50 px-4 py-3 text-lg text-red-950">
          Este computador foi retirado do bazar no painel. Nada foi apagado: as vendas feitas aqui
          continuam guardadas e serão enviadas assim que ele for ligado de novo com um código novo.
        </p>
      )}

      {info.problems.length > 0 && (
        <div className="rounded-lg border-2 border-amber-600 bg-white p-4">
          <h2 className="text-xl font-bold">Vendas ou anotações que precisam de atenção</h2>
          <p className="text-slate-700">
            O servidor não aceitou o que está nesta lista. Nada foi apagado: continua guardado neste
            computador. Avise a responsável.
          </p>
          <ul className="mt-2 divide-y divide-line">
            {info.problems.map((problem) => (
              <li
                key={problem.opId}
                className="flex flex-wrap items-center justify-between gap-3 py-2"
              >
                <div className="min-w-0">
                  <p className="text-lg font-semibold">
                    {describeOp(problem.op, terminal?.shortCode ?? '?')}
                  </p>
                  <p>
                    {describeProblem(problem)}{' '}
                    <span className="text-muted">({formatDateTime(problem.at)})</span>
                  </p>
                  {problem.detail && (
                    <p className="text-sm break-words text-muted">
                      Detalhe técnico, para quem instalou o sistema: {problem.detail}
                    </p>
                  )}
                </div>
                <Button onClick={() => void retry(problem.opId)}>Tentar enviar de novo</Button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
