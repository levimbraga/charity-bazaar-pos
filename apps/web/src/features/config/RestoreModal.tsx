import { useId, useState } from 'react';
import { Button } from '../../components/Button';
import { Modal } from '../../components/Modal';
import { restoreBackup } from '../../db/repo/backupRepo';
import { summarizeBackup } from '@caixa/domain/v1/backup';
import type { BackupFile } from '@caixa/domain/v1/types';
import { errorMessage } from '../../lib/errorMessages';
import { formatDateTime } from '../../lib/format';

export const RESTORE_WORD = 'RESTAURAR';

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/**
 * Second confirmation of a restore: shows what is inside the file and asks the
 * operator to type RESTAURAR. Everything on this computer is replaced.
 */
export function RestoreModal({
  backup,
  fileName,
  onClose,
  onRestored,
}: {
  backup: BackupFile;
  fileName: string;
  onClose: () => void;
  onRestored: () => void;
}) {
  const inputId = useId();
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const summary = summarizeBackup(backup);
  const confirmed = typed.trim().toUpperCase() === RESTORE_WORD;

  async function restore() {
    if (!confirmed || busy) return;
    setBusy(true);
    try {
      await restoreBackup(backup);
      onRestored();
    } catch (failure) {
      console.error('Restore failed', failure);
      setError(errorMessage(failure));
      setBusy(false);
    }
  }

  return (
    <Modal
      title="Restaurar este backup?"
      tone="danger"
      onClose={onClose}
      size="md"
      footer={
        <>
          <Button onClick={onClose} size="lg" data-autofocus>
            Voltar
          </Button>
          <Button
            variant="danger"
            size="lg"
            disabled={!confirmed || busy}
            onClick={() => void restore()}
          >
            {busy ? 'Restaurando…' : 'Restaurar backup'}
          </Button>
        </>
      }
    >
      <p className="text-lg">
        Arquivo <strong className="break-all">{fileName}</strong>, feito em{' '}
        <strong>{formatDateTime(summary.exportedAt)}</strong>.
      </p>
      <p className="mt-1 text-lg" data-testid="backup-summary">
        Contém {plural(summary.sessions, 'abertura de caixa', 'aberturas de caixa')},{' '}
        {plural(summary.sales, 'venda', 'vendas')}, {plural(summary.tiers, 'faixa', 'faixas')} de
        preço e {plural(summary.templates, 'modelo', 'modelos')} de etiqueta.
      </p>
      {summary.inconsistentSales > 0 && (
        <p className="mt-2 rounded-lg border-2 border-amber-600 bg-amber-50 px-3 py-2 font-semibold text-amber-950">
          Atenção: {summary.inconsistentSales}{' '}
          {summary.inconsistentSales === 1
            ? 'venda deste arquivo tem valores que não fecham'
            : 'vendas deste arquivo têm valores que não fecham'}
          . Elas serão restauradas como estão; avise a responsável.
        </p>
      )}
      <p className="mt-3 rounded-lg border-2 border-danger bg-red-50 px-3 py-2 text-lg font-semibold text-danger">
        Tudo o que está neste computador agora será apagado e trocado pelo conteúdo deste arquivo.
        Não dá para desfazer.
      </p>
      <label htmlFor={inputId} className="mt-3 mb-1 block font-semibold">
        Para confirmar, digite {RESTORE_WORD}
      </label>
      <input
        id={inputId}
        type="text"
        autoComplete="off"
        autoCapitalize="characters"
        spellCheck={false}
        value={typed}
        onChange={(event) => setTyped(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            void restore();
          }
        }}
        className="min-h-12 w-full rounded-lg border-2 border-slate-400 px-3 text-xl uppercase focus:border-primary"
      />
      {error && (
        <p role="alert" className="mt-2 font-semibold text-danger">
          {error}
        </p>
      )}
    </Modal>
  );
}
