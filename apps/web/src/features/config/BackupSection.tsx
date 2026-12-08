import { useId, useRef, useState, type ChangeEvent } from 'react';
import { useCart } from '../../app/cartContext';
import { RESTORED_FLAG } from '../../app/restoredFlag';
import { Button } from '../../components/Button';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { Modal } from '../../components/Modal';
import { useToast } from '../../components/toastContext';
import { parseBackup } from '@caixa/domain/v1/backup';
import { isDayKey } from '@caixa/domain/dates';
import type { BackupFile } from '@caixa/domain/v1/types';
import { useBackupStatus } from '../../hooks/useBackupStatus';
import { errorMessage } from '../../lib/errorMessages';
import { formatDateTime, localDayKey, nowIso } from '../../lib/format';
import { downloadBackup, downloadPeriodCsv } from '../backup/exportActions';
import { RestoreModal } from './RestoreModal';

const MAX_BACKUP_BYTES = 200 * 1024 * 1024;

export function BackupSection() {
  const toast = useToast();
  const status = useBackupStatus();
  const { cart } = useCart();
  const fromId = useId();
  const toId = useId();
  const fileInput = useRef<HTMLInputElement>(null);
  const [today] = useState(() => localDayKey(nowIso()));
  const [fromDay, setFromDay] = useState(today);
  const [toDay, setToDay] = useState(today);
  const [busy, setBusy] = useState(false);
  const [askRestore, setAskRestore] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const [chosen, setChosen] = useState<{ backup: BackupFile; fileName: string } | null>(null);
  const periodOk = isDayKey(fromDay) && isDayKey(toDay) && fromDay <= toDay;
  const saleInProgress = cart.lines.length > 0;

  async function backupNow() {
    setBusy(true);
    try {
      const fileName = await downloadBackup();
      toast.show({
        kind: 'success',
        message: `Backup salvo na pasta Downloads: ${fileName}`,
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

  async function onFileChosen(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = ''; // choosing the same file again must fire the event again
    setFileError(null);
    if (!file) return;
    try {
      if (file.size > MAX_BACKUP_BYTES) throw new Error('file too large');
      setChosen({ backup: parseBackup(await file.text()), fileName: file.name });
    } catch (error) {
      console.error('Invalid backup file', error);
      setFileError('Este arquivo não é um backup válido do Caixa do Bazar. Nada foi alterado.');
    }
  }

  return (
    <section aria-labelledby="config-backup" className="max-w-3xl space-y-5">
      <h2 id="config-backup" className="text-xl font-bold">
        Backup
      </h2>

      <div className="rounded-lg border border-line bg-white p-4">
        <p className="text-lg">
          Último backup:{' '}
          <strong data-testid="last-backup">
            {status === undefined
              ? '…'
              : status.lastBackupAt
                ? formatDateTime(status.lastBackupAt)
                : 'Nunca'}
          </strong>
        </p>
        {status?.overdue && (
          <p className="mt-2 rounded-lg border-2 border-amber-600 bg-amber-50 px-3 py-2 font-semibold text-amber-950">
            Faz mais de 7 dias sem backup. Faça um agora.
          </p>
        )}
        <p className="mt-2 text-muted">
          Os dados ficam só neste computador. O backup é um arquivo com tudo (vendas, caixas, faixas
          e modelos) para guardar num pen drive ou enviar por e-mail.
        </p>
        <div className="mt-3 flex flex-wrap gap-3">
          <Button variant="primary" size="lg" disabled={busy} onClick={() => void backupNow()}>
            Fazer backup agora
          </Button>
          <Button size="lg" disabled={busy} onClick={() => setAskRestore(true)}>
            Restaurar backup
          </Button>
          <input
            ref={fileInput}
            type="file"
            accept=".json,application/json"
            hidden
            onChange={(event) => void onFileChosen(event)}
          />
        </div>
        {fileError && (
          <p role="alert" className="mt-2 font-semibold text-danger">
            {fileError}
          </p>
        )}
      </div>

      <div className="rounded-lg border border-line bg-white p-4">
        <h3 className="text-lg font-bold">Vendas em planilha (CSV)</h3>
        <p className="text-muted">
          Planilha para abrir no Excel: um arquivo com as vendas e outro com os itens.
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

      {askRestore &&
        (saleInProgress ? (
          <Modal
            title="Há uma venda em andamento"
            size="sm"
            onClose={() => setAskRestore(false)}
            footer={
              <Button variant="primary" data-autofocus onClick={() => setAskRestore(false)}>
                Entendi
              </Button>
            }
          >
            <p className="text-lg">
              Termine ou limpe a venda em andamento antes de restaurar um backup.
            </p>
          </Modal>
        ) : (
          <ConfirmDialog
            title="Restaurar um backup?"
            confirmLabel="Escolher o arquivo"
            danger
            onConfirm={() => {
              setAskRestore(false);
              fileInput.current?.click();
            }}
            onCancel={() => setAskRestore(false)}
          >
            <p>
              Restaurar troca <strong>todos</strong> os dados deste computador pelos do arquivo. Use
              só para recuperar os dados num computador novo ou depois de um problema.
            </p>
            <p className="mt-2">
              Se houver vendas aqui que você quer guardar, faça um backup antes.
            </p>
          </ConfirmDialog>
        ))}

      {chosen && (
        <RestoreModal
          backup={chosen.backup}
          fileName={chosen.fileName}
          onClose={() => setChosen(null)}
          onRestored={() => {
            // Start again from a clean page so no screen keeps old data in memory.
            sessionStorage.setItem(RESTORED_FLAG, '1');
            window.location.assign('/');
          }}
        />
      )}
    </section>
  );
}
