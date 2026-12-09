// Downloads offered by the day summary and by Configurações.
import { backupFileName } from '@charity-bazaar-pos/domain/backup';
import { csvFileName } from '@charity-bazaar-pos/domain/csv';
import { dayKeyOfCashDay } from '@charity-bazaar-pos/domain/dates';
import type { CashDayId, DayKey } from '@charity-bazaar-pos/domain/types';
import { exportBackup } from '../../db/repo/backupRepo';
import { getDayData } from '../../db/repo/cashDaysRepo';
import { buildCsvFiles, buildMovementsCsvFile } from '../../db/repo/exportRepo';
import { getSalesDataForPeriod } from '../../db/repo/salesRepo';
import {
  SETTING_KEYS,
  getAppSettings,
  markBackupDone,
  setSetting,
} from '../../db/repo/settingsRepo';
import { CSV_MIME, JSON_MIME, downloadTextFile } from '../../lib/download';
import { nowIso } from '../../lib/format';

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

/** The CSV files of one cash day, all terminals: vendas, itens and (if any) movimentos. Returns how many files. */
export async function downloadDayCsv(dayId: CashDayId): Promise<number> {
  const data = await getDayData(dayId);
  const day = dayKeyOfCashDay(dayId);
  await downloadBoth(await buildCsvFiles(data), day);
  if (data.movements.length === 0) return 2;
  await wait(400);
  downloadTextFile(
    csvFileName('movimentos', day),
    await buildMovementsCsvFile(data.movements),
    CSV_MIME,
  );
  return 3;
}

/** Both CSV files for every sale made between two days (inclusive). Returns how many sales. */
export async function downloadPeriodCsv(fromDay: DayKey, toDay: DayKey): Promise<number> {
  const data = await getSalesDataForPeriod(fromDay, toDay);
  if (data.sales.length === 0) return 0; // nothing to download: the screen says so
  await downloadBoth(await buildCsvFiles(data), fromDay, toDay);
  return data.sales.length;
}

/** Safety copy of this computer as a .json file. The time is recorded before exporting so the file carries its own date. */
export async function downloadBackup(): Promise<string> {
  const now = nowIso();
  const previous = (await getAppSettings()).lastBackupAt;
  await markBackupDone(now);
  try {
    const backup = await exportBackup(now, __APP_VERSION__);
    const fileName = backupFileName(now);
    downloadTextFile(fileName, JSON.stringify(backup), JSON_MIME);
    return fileName;
  } catch (error) {
    await setSetting(SETTING_KEYS.lastBackupAt, previous);
    throw error;
  }
}
