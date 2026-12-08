import { useCallback, useEffect, useRef, useState } from 'react';
import { adminErrorMessage } from './adminText';

export type AdminData<T> =
  | { state: 'loading'; data: null; error: null }
  | { state: 'ready'; data: T; error: string | null }
  | { state: 'failed'; data: null; error: string };

export interface AdminQuery<T> {
  result: AdminData<T>;
  /** Asks the server again (after saving something, or "Tentar de novo"). */
  reload: () => Promise<void>;
}

/**
 * Loads something from the server when the screen opens, again whenever
 * `key` changes, and every `refreshMs` when given. A failed refresh keeps
 * what was on screen and only adds the message.
 */
export function useAdminData<T>(
  key: string,
  load: () => Promise<T>,
  refreshMs?: number,
): AdminQuery<T> {
  const [result, setResult] = useState<AdminData<T>>({ state: 'loading', data: null, error: null });
  const [shownKey, setShownKey] = useState(key);
  const latestLoad = useRef(load);
  const latestKey = useRef(key);
  useEffect(() => {
    latestLoad.current = load;
    latestKey.current = key;
  });

  // Another month, another day: what is on screen no longer answers the question.
  if (shownKey !== key) {
    setShownKey(key);
    setResult({ state: 'loading', data: null, error: null });
  }

  const reload = useCallback(async () => {
    const askedFor = latestKey.current;
    try {
      const data = await latestLoad.current();
      if (latestKey.current === askedFor) setResult({ state: 'ready', data, error: null });
    } catch (error) {
      if (latestKey.current !== askedFor) return;
      const message = adminErrorMessage(error);
      setResult((current) =>
        current.state === 'ready'
          ? { ...current, error: message }
          : { state: 'failed', data: null, error: message },
      );
    }
  }, []);

  useEffect(() => {
    void reload();
    if (refreshMs === undefined) return;
    const id = setInterval(() => void reload(), refreshMs);
    return () => clearInterval(id);
  }, [key, refreshMs, reload]);

  return { result, reload };
}
