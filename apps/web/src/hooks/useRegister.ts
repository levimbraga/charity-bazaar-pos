import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { getDayView, listDays, type DayView } from '../db/repo/cashDaysRepo';
import { checkDayIntegrity } from '../db/repo/salesRepo';
import { getRegisterSnapshot, listTerminals, type RegisterSnapshot } from '../db/repo/terminalRepo';
import type { IntegrityIssue } from '@charity-bazaar-pos/domain/closing';
import type { ServerCashDay } from '@charity-bazaar-pos/domain/sync';
import type { CashDayId, Terminal } from '@charity-bazaar-pos/domain/types';
import { nowIso } from '../lib/format';

const MINUTE_MS = 60_000;

/** Changes once a minute, so screens that depend on "today" notice midnight. */
function useMinuteTick(): number {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setTick((value) => value + 1), MINUTE_MS);
    return () => clearInterval(id);
  }, []);
  return tick;
}

/**
 * Who this computer is and what the register screen must show, kept live.
 * Undefined until the first read.
 */
export function useRegister(): RegisterSnapshot | undefined {
  const tick = useMinuteTick();
  return useLiveQuery(() => getRegisterSnapshot(nowIso()), [tick]);
}

/** Every cash day this computer knows, newest first. Undefined until loaded. */
export function useDays(): ServerCashDay[] | undefined {
  return useLiveQuery(listDays, []);
}

/**
 * One cash day with its totals and records (all terminals), kept live.
 * Undefined while loading; null when the day does not exist here.
 */
export function useDayView(dayId: CashDayId | null | undefined): DayView | null | undefined {
  return useLiveQuery(async () => (dayId ? ((await getDayView(dayId)) ?? null) : null), [dayId]);
}

/** Every terminal of the bazaar, by short code. */
export function useTerminals(): Terminal[] | undefined {
  return useLiveQuery(listTerminals, []);
}

/** Sales of a day whose numbers do not add up (should always be empty). */
export function useDayIntegrity(dayId: CashDayId | null | undefined): IntegrityIssue[] | undefined {
  return useLiveQuery(async () => (dayId ? checkDayIntegrity(dayId) : []), [dayId]);
}
