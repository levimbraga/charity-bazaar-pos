import { useEffect, useState } from 'react';

export type TabStatus = 'checking' | 'active' | 'blocked';

const LOCK_NAME = 'caixa-bazar-single-tab';
const CHANNEL_NAME = 'caixa-bazar-single-tab';
/** How long we wait for the lock / an answer before deciding another tab owns the app. */
const DECISION_MS = 400;

/**
 * Only one tab may operate the register. Uses Web Locks (the lock is released
 * by the browser when the owning tab closes, and this tab then takes over);
 * falls back to BroadcastChannel on browsers without Web Locks.
 */
export function useSingleTab(): TabStatus {
  const [status, setStatus] = useState<TabStatus>('checking');

  useEffect(() => {
    let done = false;

    if (typeof navigator !== 'undefined' && navigator.locks) {
      const abort = new AbortController();
      let release: (() => void) | undefined;
      const timer = setTimeout(() => {
        if (!done) setStatus((current) => (current === 'checking' ? 'blocked' : current));
      }, DECISION_MS);
      navigator.locks
        .request(LOCK_NAME, { signal: abort.signal }, () => {
          if (done) return undefined;
          setStatus('active');
          return new Promise<void>((resolve) => {
            release = resolve; // hold the lock until this tab goes away
          });
        })
        .catch(() => {
          /* aborted on unmount */
        });
      return () => {
        done = true;
        clearTimeout(timer);
        abort.abort();
        release?.();
      };
    }

    if (typeof BroadcastChannel !== 'undefined') {
      const channel = new BroadcastChannel(CHANNEL_NAME);
      let owner = false;
      channel.onmessage = (event: MessageEvent<string>) => {
        if (event.data === 'ping' && owner) channel.postMessage('taken');
        if (event.data === 'taken' && !owner && !done) setStatus('blocked');
      };
      channel.postMessage('ping');
      const timer = setTimeout(() => {
        if (done) return;
        setStatus((current) => {
          if (current !== 'checking') return current;
          owner = true;
          return 'active';
        });
      }, DECISION_MS);
      return () => {
        done = true;
        clearTimeout(timer);
        channel.close();
      };
    }

    const timer = setTimeout(() => setStatus('active'), 0);
    return () => clearTimeout(timer);
  }, []);

  return status;
}
