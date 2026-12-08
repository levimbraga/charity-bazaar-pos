import { Link } from 'react-router';
import { useNow } from '../hooks/useNow';
import { useOnline } from '../hooks/useOnline';
import { useSyncInfo, useSyncStatus } from '../hooks/useSync';
import { syncSummary, type SyncTone } from './syncSummary';

const TONE_CLASS: Record<SyncTone, string> = {
  ok: 'border-white/30 text-blue-100',
  busy: 'border-white/30 text-blue-100',
  offline: 'border-amber-200 text-amber-200',
  problem: 'border-amber-200 bg-amber-200 text-amber-950',
  late: 'border-amber-300 bg-amber-300 text-lg font-bold text-black',
};

/** The synchronisation state in the header; it opens the "Sincronização" screen. */
export function SyncIndicator() {
  const status = useSyncStatus();
  const info = useSyncInfo();
  const online = useOnline();
  const now = useNow();
  if (!info) return null;
  const summary = syncSummary(status, info, online, now);
  return (
    <Link
      to="/sincronizacao"
      data-testid="sync-indicator"
      data-sync={summary.tone}
      className={`inline-flex min-h-10 shrink-0 items-center rounded-lg border px-2.5 whitespace-nowrap hover:underline ${summary.tone === 'late' ? '' : 'text-sm font-semibold'} ${TONE_CLASS[summary.tone]}`}
    >
      {summary.compact ? (
        <>
          <span className="hidden xl:inline">{summary.text}</span>
          <span className="xl:hidden">{summary.compact}</span>
        </>
      ) : (
        summary.text
      )}
      {summary.since && <span className="hidden whitespace-pre xl:inline">{summary.since}</span>}
    </Link>
  );
}
