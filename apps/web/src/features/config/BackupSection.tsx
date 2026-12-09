import { useId, useState } from 'react';
import { Button } from '../../components/Button';
import { useToast } from '../../components/toastContext';
import { isDayKey } from '@charity-bazaar-pos/domain/dates';
import { useBackupStatus } from '../../hooks/useBackupStatus';
import { useSyncInfo } from '../../hooks/useSync';
import { nowMs } from '../../lib/clock';
import { errorMessage } from '../../lib/errorMessages';
import { formatDateTime, localDayKey, nowIso } from '../../lib/format';
import { cloudText } from '../backup/cloudText';
import { downloadBackup, downloadPeriodCsv } from '../backup/exportActions';

export function BackupSection() {
  const toast = useToast();
  const status = useBackupStatus();
  const sync = useSyncInfo();
  const cloud = sync && cloudText(sync, nowMs());
  const fromId = useId();
  const toId = useId();
  const [today] = useState(() => localDayKey(nowIso()));
  const [fromDay, setFromDay] = useState(today);
  const [toDay, setToDay] = useState(today);
  const [busy, setBusy] = useState(false);
  const periodOk = isDayKey(fromDay) && isDayKey(toDay) && fromDay <= toDay;

  async function backupNow() {
    setBusy(true);
    try {
      const fileName = await downloadBackup();
      toast.show({
        kind: 'success',
        message: `Cópia salva na pasta Downloads: ${fileName}`,
        durationMs: 8000,
      });
    } catch (error) {
      console.error('Backup failed', error);
      toast.show({ kind: 'error', message: errorMessage(error) });
    } finally {
      setBusy(false);
    }
  }

  async function exportCsv() {
    setBusy(true);
    try {
      const count = await downloadPeriodCsv(fromDay, toDay);
      toast.show(
        count === 0
          ? { kind: 'warn', message: 'Nenhuma venda nesse período. Nada foi baixado.' }
          : {
              kind: 'success',
              message: `Dois arquivos baixados (vendas e itens) com ${count} ${count === 1 ? 'venda' : 'vendas'}.`,
            },
      );
    } catch (error) {
      console.error('CSV export failed', error);
      toast.show({ kind: 'error', message: errorMessage(error) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="config-backup" className="max-w-3xl space-y-5">
      <h2 id="config-backup" className="text-xl font-bold">
        Cópia e planilhas
      </h2>

      <div className="rounded-lg border border-line bg-white p-4">
        {cloud && (
          <p
            data-testid="cloud-state"
            className={`mb-2 text-lg font-semibold ${cloud.safe ? 'text-success-strong' : 'text-amber-900'}`}
          >
            {cloud.safe && <span aria-hidden="true">✓ </span>}
            {cloud.text}
          </p>
        )}
        <p className="text-lg">
          Última cópia feita aqui:{' '}
          <strong data-testid="last-backup">
            {status === undefined
              ? '…'
              : status.lastBackupAt
                ? formatDateTime(status.lastBackupAt)
                : 'Nunca'}
          </strong>
        </p>
        <p className="mt-2 text-muted">
          A responsável tem a cópia completa no painel. Este botão faz uma{' '}
          <strong>cópia extra do que está neste computador</strong>, para guardar num pen drive:
          útil se ele ficou muito tempo sem internet.
        </p>
        <div className="mt-3 flex flex-wrap gap-3">
          <Button variant="primary" size="lg" disabled={busy} onClick={() => void backupNow()}>
            Fazer cópia deste computador
          </Button>
        </div>
      </div>

      <div className="rounded-lg border border-line bg-white p-4">
        <h3 className="text-lg font-bold">Vendas em planilha (CSV)</h3>
        <p className="text-muted">
          Planilha para abrir no Excel: um arquivo com as vendas e outro com os itens, de todos os
          computadores (o que já chegou aqui).
        </p>
        <div className="mt-2 flex flex-wrap items-end gap-3">
          <div>
            <label htmlFor={fromId} className="mb-1 block font-semibold">
              De
            </label>
            <input
              id={fromId}
              type="date"
              value={fromDay}
              max={toDay}
              onChange={(event) => setFromDay(event.target.value)}
              className="min-h-12 rounded-lg border-2 border-slate-400 px-3 text-lg"
            />
          </div>
          <div>
            <label htmlFor={toId} className="mb-1 block font-semibold">
              Até
            </label>
            <input
              id={toId}
              type="date"
              value={toDay}
              min={fromDay}
              onChange={(event) => setToDay(event.target.value)}
              className="min-h-12 rounded-lg border-2 border-slate-400 px-3 text-lg"
            />
          </div>
          <Button size="lg" disabled={busy || !periodOk} onClick={() => void exportCsv()}>
            Baixar vendas (CSV)
          </Button>
        </div>
        {!periodOk && (
          <p role="alert" className="mt-2 font-semibold text-danger">
            Escolha as duas datas; a primeira não pode ser depois da segunda.
          </p>
        )}
      </div>
    </section>
  );
}
