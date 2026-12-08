import { Link } from 'react-router';
import { useOnline } from '../hooks/useOnline';
import { useSyncInfo, useSyncStatus } from '../hooks/useSync';
import { syncSummary, type SyncTone } from './syncSummary';

const TONE_CLASS: Record<SyncTone, string> = {
  ok: 'border-white/30 text-blue-100',
  busy: 'border-white/30 text-blue-100',
  offline: 'border-amber-200 text-amber-200',
  problem: 'border-amber-200 bg-amber-200 text-amber-950',
};

/** The synchronisation state in the header; it opens the "Sincronização" screen. */
export function SyncIndicator() {
  const status = useSyncStatus();
  const info = useSyncInfo();
  const online = useOnline();
  if (!info) return null;
  const summary = syncSummary(status, info, online);
  return (
    <Link
      to="/sincronizacao"
      data-testid="sync-indicator"
      data-sync={summary.tone}
      className={`inline-flex min-h-10 shrink-0 items-center rounded-lg border px-2.5 text-sm font-semibold whitespace-nowrap hover:underline ${TONE_CLASS[summary.tone]}`}
    >
      {summary.text}
    </Link>
  );
}
