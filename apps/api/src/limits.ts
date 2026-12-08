// Limits on wrong passwords and wrong pairing codes.
//
// The password hash is cheap on purpose (the free plan allows 10 ms of CPU per
// request, see crypto.ts), so what protects the panel is how few guesses fit in
// an hour: per address and for the whole account, whatever the address.
import { rowsOf, type D1Like, type D1Result, type D1Statement } from './d1';

export type AttemptKind = 'login' | 'pair';

interface AttemptRule {
  windowMs: number;
  perIp: number;
  /** Above this nobody can try for a while: an attack from many addresses. */
  everyone: number;
}

const MINUTE_MS = 60 * 1000;

export const ATTEMPT_RULES: Record<AttemptKind, AttemptRule> = {
  login: { windowMs: 60 * MINUTE_MS, perIp: 5, everyone: 15 },
  pair: { windowMs: 15 * MINUTE_MS, perIp: 10, everyone: 30 },
};

/**
 * Whoever has an IPv6 connection has a whole /64 of addresses to pick from, so
 * the limit counts the /64. IPv4 counts the address.
 */
export function addressKey(ip: string): string {
  if (!ip.includes(':') || ip.includes('.')) return ip.replace(/^::ffff:/i, '');
  const [head = '', tail] = ip.toLowerCase().split('::');
  const left = head === '' ? [] : head.split(':');
  const right = tail === undefined || tail === '' ? [] : tail.split(':');
  const zeros = tail === undefined ? 0 : Math.max(0, 8 - left.length - right.length);
  const groups = [...left, ...Array<string>(zeros).fill('0'), ...right];
  return `${groups
    .slice(0, 4)
    .map((group) => group.replace(/^0+(?=.)/, ''))
    .join(':')}::/64`;
}

export type Attempt =
  | { allowed: true; id: number; attemptsLeft: number; everyone: number; along: D1Result[] }
  | { allowed: false; waitMinutes: number };

interface CountRow {
  mine: number;
  everyone: number;
  my_oldest: string | null;
  oldest: string | null;
}

/**
 * Takes one attempt BEFORE the secret is checked, in a single statement:
 * requests sent all at once cannot pass together. Give it back with
 * `releaseAttempt` when the secret was right. `along`: what else to read in the
 * same trip to the database (each trip costs processor time).
 */
export async function takeAttempt(
  db: D1Like,
  kind: AttemptKind,
  ip: string,
  now: string,
  along: D1Statement[] = [],
): Promise<Attempt> {
  const rule = ATTEMPT_RULES[kind];
  const key = addressKey(ip);
  const since = new Date(Date.parse(now) - rule.windowMs).toISOString();
  const [taken, counted, ...read] = (await db.batch([
    db
      .prepare(
        `INSERT INTO login_attempts (kind, ip, at)
         SELECT ?1, ?2, ?3
         WHERE (SELECT COUNT(*) FROM login_attempts WHERE kind = ?1 AND at > ?4 AND ip = ?2) < ?5
           AND (SELECT COUNT(*) FROM login_attempts WHERE kind = ?1 AND at > ?4) < ?6
         RETURNING id`,
      )
      .bind(kind, key, now, since, rule.perIp, rule.everyone),
    db
      .prepare(
        `SELECT COALESCE(SUM(ip = ?1), 0) AS mine, COUNT(*) AS everyone,
                MIN(CASE WHEN ip = ?1 THEN at END) AS my_oldest, MIN(at) AS oldest
         FROM login_attempts WHERE kind = ?2 AND at > ?3`,
      )
      .bind(key, kind, since),
    ...along,
  ])) as [D1Result, D1Result, ...D1Result[]];
  const counts = rowsOf<CountRow>(counted)[0] as CountRow;
  const id = rowsOf<{ id: number }>(taken)[0]?.id;
  if (id !== undefined) {
    return {
      allowed: true,
      id,
      attemptsLeft: Math.min(rule.perIp - counts.mine, rule.everyone - counts.everyone),
      everyone: counts.everyone,
      along: read,
    };
  }
  // Free again when the oldest attempt that counts leaves the window.
  const blockers = [
    counts.mine >= rule.perIp ? counts.my_oldest : null,
    counts.everyone >= rule.everyone ? counts.oldest : null,
  ].map((at) => (at === null ? 0 : Date.parse(at) + rule.windowMs));
  const waitMs = Math.max(...blockers) - Date.parse(now);
  return { allowed: false, waitMinutes: Math.max(1, Math.ceil(waitMs / MINUTE_MS)) };
}

export async function releaseAttempt(db: D1Like, id: number): Promise<void> {
  await db.prepare('DELETE FROM login_attempts WHERE id = ?1').bind(id).run();
}
