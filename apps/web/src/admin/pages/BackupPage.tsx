import { fileStamp } from '@charity-bazaar-pos/domain/dates';
import { useState } from 'react';
import { Link } from 'react-router';
import { Button } from '../../components/Button';
import { useToast } from '../../components/toastContext';
import { JSON_MIME, downloadTextFile } from '../../lib/download';
import { adminApi } from '../adminApi';
import { adminErrorMessage } from '../adminText';
import { Card, PageTitle } from '../ui';

/** A full copy: the index (tiers, computers, days) and then every day, one request each. */
async function buildFullCopy(onProgress: (done: number, total: number) => void) {
  const index = await adminApi.backupIndex();
  const records = [];
  for (const [position, day] of index.days.entries()) {
    onProgress(position, index.days.length);
    const detail = await adminApi.day(day.id);
    records.push({ dayId: day.id, sales: detail.sales, movements: detail.movements });
  }
  onProgress(index.days.length, index.days.length);
  return { ...index, format: 1, records };
}

export default function BackupPage() {
  const toast = useToast();
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function download() {
    setProgress({ done: 0, total: 0 });
    setError(null);
    try {
      const copy = await buildFullCopy((done, total) => setProgress({ done, total }));
      downloadTextFile(
        `copia-completa-bazar-${fileStamp(copy.exportedAt)}.json`,
        JSON.stringify(copy),
        JSON_MIME,
      );
      toast.show({
        kind: 'success',
        message: 'Cópia completa baixada. Guarde em um lugar seguro (pendrive ou e-mail do bazar).',
        durationMs: 8000,
      });
    } catch (failure) {
      setError(adminErrorMessage(failure));
    } finally {
      setProgress(null);
    }
  }

  return (
    <>
      <PageTitle title="Cópia de segurança">
        <p>As vendas ficam guardadas na nuvem do bazar. Aqui dá para baixar uma cópia.</p>
      </PageTitle>
      <div className="space-y-3">
        <Card title="Cópia completa">
          <p className="mb-3 text-slate-700">
            Um arquivo com tudo: faixas de preço, computadores, todos os dias, vendas, peças,
            pagamentos, sangrias e reforços. Não tem senha nem segredo dentro. Vale a pena baixar
            uma vez por mês.
          </p>
          <Button
            variant="primary"
            size="lg"
            disabled={progress !== null}
            onClick={() => void download()}
          >
            Baixar cópia completa
          </Button>
          {progress && (
            <p role="status" className="mt-2 text-slate-700">
              {progress.total === 0
                ? 'Preparando…'
                : `Juntando os dias: ${progress.done} de ${progress.total}…`}
            </p>
          )}
          {error && (
            <p role="alert" className="mt-2 font-semibold text-danger">
              {error}
            </p>
          )}
        </Card>
        <Card title="Relatório do mês">
          <p className="text-slate-700">
            A planilha do mês (Excel ou CSV) e a versão para imprimir ficam na tela “Mês”.
          </p>
          <Link
            to="/mes"
            className="inline-flex min-h-11 items-center font-semibold text-primary underline"
          >
            Abrir o relatório do mês
          </Link>
        </Card>
        <Card title="Se algo for apagado por engano">
          <p className="text-slate-700">
            A nuvem guarda sozinha o histórico dos últimos 7 dias e dá para voltar o banco de dados
            a qualquer minuto desse período. Quem faz isso é a pessoa que instalou o sistema; o
            passo a passo está no manual, em “Recuperar dados”.
          </p>
        </Card>
      </div>
    </>
  );
}
