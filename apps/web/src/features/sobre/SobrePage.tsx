import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { checkAllSalesIntegrity } from '../../db/repo/salesRepo';
import type { IntegrityIssue } from '@caixa/domain/closing';
import { useAppSettings } from '../../hooks/useAppSettings';
import { useBackupStatus } from '../../hooks/useBackupStatus';
import { formatDateTime } from '../../lib/format';
import { getStorageUsage, type StorageUsage } from '../../lib/storage';

function megabytes(bytes: number): string {
  return `${new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 }).format(bytes / 1_048_576)} MB`;
}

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

export default function SobrePage() {
  const settings = useAppSettings();
  const backup = useBackupStatus();
  const [usage, setUsage] = useState<StorageUsage | null | undefined>(undefined);
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const [integrity, setIntegrity] = useState<{ sales: number; issues: IntegrityIssue[] } | null>(
    null,
  );

  useEffect(() => {
    let alive = true;
    void getStorageUsage().then((value) => alive && setUsage(value));
    void checkAllSalesIntegrity().then((value) => alive && setIntegrity(value));
    void (navigator.storage?.persisted?.() ?? Promise.resolve(null)).then(
      (value) => alive && setPersisted(value),
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, []);

  const granted = persisted ?? settings?.storagePersisted ?? null;
  const problemSales = [
    ...new Set((integrity?.issues ?? []).map((issue) => issue.saleNumber)),
  ].filter((number) => number > 0);

  return (
    <section className="mx-auto w-full max-w-3xl p-4">
      <h1 className="text-3xl font-bold">Sobre o Caixa do Bazar</h1>
      <p className="mt-1 text-lg text-muted">
        Caixa do bazar beneficente da Casa Transitória. Funciona sem internet: cada venda fica
        guardada neste computador e segue para a nuvem do bazar quando há conexão.
      </p>

      <div className="mt-4 rounded-lg border border-line bg-white px-4 py-1">
        <table className="w-full text-lg">
          <tbody>
            <Row label="Versão">{__APP_VERSION__}</Row>
            <Row label="Data desta versão">{formatDateTime(__BUILD_DATE__)}</Row>
            <Row label="Armazenamento protegido">
              {granted === true ? (
                <span className="font-semibold text-success-strong">
                  Sim — o navegador não apaga os dados sozinho.
                </span>
              ) : granted === false ? (
                <span className="font-semibold text-amber-800">
                  Não — instale o aplicativo (ícone “Instalar” na barra de endereço), para o
                  navegador não apagar vendas que ainda não foram enviadas.
                </span>
              ) : (
                'Não foi possível verificar neste navegador.'
              )}
            </Row>
            <Row label="Espaço usado">
              {usage === undefined
                ? '…'
                : usage === null
                  ? 'Não foi possível verificar.'
                  : `${megabytes(usage.usageBytes)} de ${megabytes(usage.quotaBytes)} disponíveis`}
            </Row>
            <Row label="Conferência dos dados">
              {integrity === null ? (
                '…'
              ) : integrity.issues.length === 0 ? (
                <span className="font-semibold text-success-strong" data-testid="integrity-ok">
                  Tudo certo —{' '}
                  {integrity.sales === 1
                    ? '1 venda conferida.'
                    : `${integrity.sales} vendas conferidas.`}
                </span>
              ) : (
                <span className="font-semibold text-danger">
                  {integrity.issues.length === 1
                    ? 'Foi encontrado 1 problema nos dados'
                    : `Foram encontrados ${integrity.issues.length} problemas nos dados`}
                  {problemSales.length > 0 &&
                    ` (${problemSales.length === 1 ? 'venda' : 'vendas'} nº ${problemSales.join(', ')})`}
                  . Faça uma cópia deste computador (em Configurações) e avise a responsável.
                </span>
              )}
            </Row>
            <Row label="Última cópia deste computador">
              {backup === undefined
                ? '…'
                : backup.lastBackupAt
                  ? formatDateTime(backup.lastBackupAt)
                  : 'Nunca'}
            </Row>
          </tbody>
        </table>
      </div>

      <p className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-lg">
        <Link to="/guia" className="text-link">
          Guia do operador (para imprimir)
        </Link>
        <Link to="/config" className="text-link">
          Configurações
        </Link>
        <Link to="/sincronizacao" className="text-link">
          Sincronização
        </Link>
      </p>
      <p className="mt-4 text-muted">
        Não guarda nenhum dado de clientes. O PIN das configurações só evita mudanças sem querer;
        não é proteção de segurança. Software livre (licença MIT).
      </p>
    </section>
  );
}
