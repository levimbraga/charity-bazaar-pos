// Limits on wrong passwords and wrong pairing codes.
import type { D1Like, D1Statement } from './d1';

export const ATTEMPT_WINDOW_MS = 15 * 60 * 1000;
export const LOGIN_MAX_FAILS_PER_IP = 5;
/** Above this, nobody can try for a while: slows down an attack from many addresses. */
export const LOGIN_MAX_FAILS_GLOBAL = 50;
export const PAIR_MAX_FAILS_PER_IP = 10;
export const PAIR_MAX_FAILS_GLOBAL = 30;

export type AttemptKind = 'login' | 'pair';

export interface AttemptCounts {
  mine: number;
  everyone: number;
}

export function windowStart(now: string): string {
  return new Date(Date.parse(now) - ATTEMPT_WINDOW_MS).toISOString();
}

export function countAttemptsStatement(
  db: D1Like,
  kind: AttemptKind,
  ip: string,
  now: string,
): D1Statement {
  return db
    .prepare(
      `SELECT COALESCE(SUM(ip = ?1), 0) AS mine, COUNT(*) AS everyone
       FROM login_attempts WHERE kind = ?2 AND at > ?3`,
    )
    .bind(ip, kind, windowStart(now));
}

export function recordAttemptStatement(
  db: D1Like,
  kind: AttemptKind,
  ip: string,
  now: string,
): D1Statement {
  return db
    .prepare('INSERT INTO login_attempts (kind, ip, at) VALUES (?1, ?2, ?3)')
    .bind(kind, ip, now);
}

export function isLimited(kind: AttemptKind, counts: AttemptCounts): boolean {
  return kind === 'login'
    ? counts.mine >= LOGIN_MAX_FAILS_PER_IP || counts.everyone >= LOGIN_MAX_FAILS_GLOBAL
    : counts.mine >= PAIR_MAX_FAILS_PER_IP || counts.everyone >= PAIR_MAX_FAILS_GLOBAL;
}
