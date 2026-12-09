import type { LabelJob } from '@charity-bazaar-pos/domain/labels';

/**
 * What the print route has to draw. Kept in sessionStorage so the print page
 * survives a reload and the queue is still there when the operator comes back.
 * (Only tier ids and counts: no personal data.)
 */
export interface PrintJob {
  kind: 'labels' | 'alignment';
  templateId: string;
  startAt: number;
  jobs: LabelJob[];
  cutLines: boolean;
}

const KEY = 'caixa-bazar:label-print-job';

export function savePrintJob(job: PrintJob): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(job));
  } catch {
    // Storage unavailable: the print page will just say there is nothing to print.
  }
}

export function loadPrintJob(): PrintJob | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<PrintJob>;
    if (
      (value.kind !== 'labels' && value.kind !== 'alignment') ||
      typeof value.templateId !== 'string' ||
      typeof value.startAt !== 'number' ||
      !Array.isArray(value.jobs)
    ) {
      return null;
    }
    const jobs = value.jobs.filter(
      (job): job is LabelJob =>
        typeof job === 'object' &&
        job !== null &&
        typeof job.tierId === 'string' &&
        Number.isInteger(job.count) &&
        job.count > 0,
    );
    return {
      kind: value.kind,
      templateId: value.templateId,
      startAt: value.startAt,
      jobs,
      cutLines: value.cutLines === true,
    };
  } catch {
    return null;
  }
}
