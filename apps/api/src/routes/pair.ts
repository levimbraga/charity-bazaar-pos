// Pairing: a 6-digit code made in the admin panel turns into a terminal token.
import { nextShortCode, validateTerminalName } from '@caixa/domain/cashDay';
import { PairRequestSchema } from '@caixa/domain/schemas';
import type { Terminal } from '@caixa/domain/types';
import { Hono } from 'hono';
import { randomToken, sha256Hex } from '../crypto';
import { auditStatement, bumpConfigSeq, bumpSeq, rowsOf } from '../d1';
import type { AppEnv } from '../env';
import { clientIp, fail, readBody } from '../http';
import {
  PAIR_MAX_FAILS_GLOBAL,
  countAttemptsStatement,
  isLimited,
  recordAttemptStatement,
  type AttemptCounts,
} from '../limits';

export const PAIRING_CODE_MS = 10 * 60 * 1000;

export function pairingCodeHash(code: string): Promise<string> {
  return sha256Hex(`pair:${code}`);
}

export const pair = new Hono<AppEnv>();

pair.post('/', async (c) => {
  const body = await readBody(c, PairRequestSchema);
  if (!body.ok) return body.response;
  const db = c.env.DB;
  const now = c.get('now');
  const ip = clientIp(c);

  const counts = await countAttemptsStatement(db, 'pair', ip, now).first<AttemptCounts>();
  if (counts && isLimited('pair', counts)) return fail(c, 429, 'too_many_attempts');

  const name = validateTerminalName(body.value.name);
  const terminalId = crypto.randomUUID();
  const token = randomToken();
  const [consumed, codes] = await db.batch([
    // Single use: only one request can flip `used_at`.
    db
      .prepare(
        `UPDATE pairing_codes SET used_at = ?1, used_by_terminal_id = ?2
         WHERE code_hash = ?3 AND used_at IS NULL AND expires_at > ?1
         RETURNING code_hash`,
      )
      .bind(now, terminalId, await pairingCodeHash(body.value.code)),
    db.prepare('SELECT short_code FROM terminals'),
  ]);

  if (rowsOf(consumed).length === 0) {
    const statements = [recordAttemptStatement(db, 'pair', ip, now)];
    if ((counts?.everyone ?? 0) + 1 >= PAIR_MAX_FAILS_GLOBAL) {
      // Someone is guessing: the codes still valid stop working.
      statements.push(
        db
          .prepare(
            'UPDATE pairing_codes SET expires_at = ?1 WHERE used_at IS NULL AND expires_at > ?1',
          )
          .bind(now),
      );
    }
    await db.batch(statements);
    return fail(c, 400, 'invalid_code');
  }

  const shortCode = nextShortCode(
    rowsOf<{ short_code: string }>(codes).map((row) => row.short_code),
  );
  await db.batch([
    bumpSeq(db),
    db
      .prepare(
        `INSERT INTO terminals (id, name, short_code, token_hash, active, paired_at, last_seen_at)
         VALUES (?1, ?2, ?3, ?4, 1, ?5, ?5)`,
      )
      .bind(terminalId, name, shortCode, await sha256Hex(token), now),
    bumpConfigSeq(db),
    auditStatement(db, now, terminalId, 'terminal.paired', { name, shortCode, ip }),
  ]);

  const terminal: Terminal = { id: terminalId, name, shortCode, active: true, pairedAt: now };
  // The only time the token leaves the server; only its hash is stored.
  return c.json({ terminal, token });
});
