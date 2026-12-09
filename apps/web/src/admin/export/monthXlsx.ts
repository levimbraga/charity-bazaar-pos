// Loaded only when someone asks for the Excel file (it brings the zip library with it).
import type { MonthReport } from '@charity-bazaar-pos/domain/monthReport';
import { buildMonthWorkbook } from '@charity-bazaar-pos/domain/monthWorkbook';
import { MONTH_REPORT_LAYOUT } from '@charity-bazaar-pos/domain/reportLayout';
import type { ISODateTime } from '@charity-bazaar-pos/domain/types';
import { downloadBytes } from '../../lib/download';
import { XLSX_MIME, writeXlsx } from './xlsx';

export function downloadMonthXlsx(report: MonthReport, generatedAt: ISODateTime): void {
  const bytes = writeXlsx(buildMonthWorkbook(report, generatedAt));
  downloadBytes(
    `${MONTH_REPORT_LAYOUT.fileBase(report.month)}.xlsx`,
    new Uint8Array(bytes),
    XLSX_MIME,
  );
}
