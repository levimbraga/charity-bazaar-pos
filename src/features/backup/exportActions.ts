// Downloads offered by the closing summary and by Configurações.
import { exportBackup } from '../../db/repo/backupRepo';
import { buildCsvFiles } from '../../db/repo/exportRepo';
import { getSalesDataForPeriod, getSessionSalesData } from '../../db/repo/salesRepo';
import { markBackupDone } from '../../db/repo/settingsRepo';
import { backupFileName } from '../../domain/backup';
import { csvFileName } from '../../domain/csv';
import type { CashSession, DayKey } from '../../domain/types';
import { CSV_MIME, JSON_MIME, downloadTextFile } from '../../lib/download';
import { localDayKey, nowIso } from '../../lib/format';

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function downloadBoth(
  files: { salesCsv: string; itemsCsv: string },
  fromDay: DayKey,
  toDay?: DayKey,
): Promise<void> {
  downloadTextFile(csvFileName('vendas', fromDay, toDay), files.salesCsv, CSV_MIME);
  // Browsers drop a second download started in the very same instant.
  await wait(400);
  downloadTextFile(csvFileName('itens', fromDay, toDay), files.itemsCsv, CSV_MIME);
}

/** Both CSV files (vendas + itens) of one cash session. */
export async function downloadSessionCsv(session: CashSession): Promise<void> {
  const files = await buildCsvFiles(await getSessionSalesData(session.id));
  await downloadBoth(files, localDayKey(session.openedAt));
}

/** Both CSV files for every sale made between two days (inclusive). Returns how many sales. */
export async function downloadPeriodCsv(fromDay: DayKey, toDay: DayKey): Promise<number> {
  const data = await getSalesDataForPeriod(fromDay, toDay);
  await downloadBoth(await buildCsvFiles(data), fromDay, toDay);
  return data.sales.length;
}

/** Full backup as a .json file. Records the time so the "último backup" reminder resets. */
export async function downloadBackup(): Promise<string> {
  const now = nowIso();
  const backup = await exportBackup(now, __APP_VERSION__);
  const fileName = backupFileName(now);
  downloadTextFile(fileName, JSON.stringify(backup), JSON_MIME);
  await markBackupDone(now);
  return fileName;
}
