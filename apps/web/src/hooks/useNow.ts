import { useEffect, useState } from 'react';
import { nowMs } from '../lib/clock';

/** The current time, read again every `everyMs`: for texts that change just by waiting. */
export function useNow(everyMs = 15_000): number {
  const [now, setNow] = useState(nowMs);
  useEffect(() => {
    const timer = setInterval(() => setNow(nowMs()), everyMs);
    return () => clearInterval(timer);
  }, [everyMs]);
  return now;
}
