// Pairing: a 6-digit code made in the admin panel turns into a terminal token.
//
// Safe to cut and to repeat. Everything that pairing writes goes in ONE batch
// (one transaction): if Cloudflare stops the Worker before it, the code is still
// unused; after it, the terminal exists whole. The terminal sends the token it
// will use, so the same code and token again answer with the same terminal.
import { nextShortCode, validateTerminalName } from '@charity-bazaar-pos/domain/cashDay';
import { PairRequestSchema } from '@charity-bazaar-pos/domain/schemas';
import type { Terminal } from '@charity-bazaar-pos/domain/types';
import { Hono } from 'hono';
import { randomToken, sha256Hex } from '../crypto';
import { SEQ, rowsOf } from '../d1';
import type { AppEnv } from '../env';
import { clientIp, fail, readBody } from '../http';
import { ATTEMPT_RULES, releaseAttempt, takeAttempt } from '../limits';
import { TERMINAL_COLUMNS, terminalFromRow, type TerminalRow } from '../rows';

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
  const name = validateTerminalName(body.value.name);
  const token = body.value.token ?? randomToken();
  const [codeHash, tokenHash] = await Promise.all([
    pairingCodeHash(body.value.code),
    sha256Hex(token),
  ]);

  // One trip: count the attempt, read the letters in use and look for this same
  // pairing already done.
  const attempt = await takeAttempt(db, 'pair', ip, now, [
    db.prepare('SELECT short_code FROM terminals'),
    db
      .prepare(
        `SELECT ${TERMINAL_COLUMNS.split(', ')
          .map((column) => `t.${column}`)
          .join(', ')}
         FROM terminals t JOIN pairing_codes p ON p.used_by_terminal_id = t.id
         WHERE p.code_hash = ?1 AND t.token_hash = ?2`,
      )
      .bind(codeHash, tokenHash),
  ]);
  if (!attempt.allowed) {
    return fail(c, 429, 'too_many_attempts', { waitMinutes: attempt.waitMinutes });
  }
  const [codes, repeated] = attempt.along;

  const already = rowsOf<TerminalRow>(repeated)[0];
  if (already) {
    await releaseAttempt(db, attempt.id);
    // Switched off in the panel since then: the code no longer gives access.
    if (already.active !== 1) return fail(c, 400, 'invalid_code');
    return c.json({ terminal: terminalFromRow(already), token });
  }

  const terminalId = crypto.randomUUID();
  const shortCode = nextShortCode(
    rowsOf<{ short_code: string }>(codes).map((row) => row.short_code),
  );
  // Every statement after the first only acts if the first one took the code.
  const tookCode = `EXISTS (SELECT 1 FROM pairing_codes
                            WHERE code_hash = ?1 AND used_by_terminal_id = ?2)`;
  const [consumed] = await db.batch([
    // Single use: only one request can flip `used_at`.
    db
      .prepare(
        `UPDATE pairing_codes SET used_at = ?1, used_by_terminal_id = ?2
         WHERE code_hash = ?3 AND used_at IS NULL AND expires_at > ?1
         RETURNING code_hash`,
      )
      .bind(now, terminalId, codeHash),
    db
      .prepare(`UPDATE meta SET value = value + 1 WHERE key = 'seq' AND ${tookCode}`)
      .bind(codeHash, terminalId),
    // A letter taken meanwhile by another pairing breaks the UNIQUE rule: the
    // whole batch is undone, the code stays unused and the retry picks another.
    db
      .prepare(
        `INSERT INTO terminals (id, name, short_code, token_hash, active, paired_at, last_seen_at)
         SELECT ?2, ?3, ?4, ?5, 1, ?6, ?6 WHERE ${tookCode}`,
      )
      .bind(codeHash, terminalId, name, shortCode, tokenHash, now),
    db
      .prepare(`UPDATE meta SET value = ${SEQ} WHERE key = 'config_seq' AND ${tookCode}`)
      .bind(codeHash, terminalId),
    db
      .prepare(
        `INSERT INTO audit_log (at, actor, action, detail)
         SELECT ?3, ?2, 'terminal.paired', ?4 WHERE ${tookCode}`,
      )
      .bind(codeHash, terminalId, now, JSON.stringify({ name, shortCode, ip })),
    // The right code gives the attempt back.
    db
      .prepare(`DELETE FROM login_attempts WHERE id = ?3 AND ${tookCode}`)
      .bind(codeHash, terminalId, attempt.id),
  ]);

  if (rowsOf(consumed).length === 0) {
    if (attempt.everyone >= ATTEMPT_RULES.pair.everyone) {
      // Someone is guessing: the codes still valid stop working.
      await db
        .prepare(
          'UPDATE pairing_codes SET expires_at = ?1 WHERE used_at IS NULL AND expires_at > ?1',
        )
        .bind(now)
        .run();
    }
    return fail(c, 400, 'invalid_code');
  }

  const terminal: Terminal = { id: terminalId, name, shortCode, active: true, pairedAt: now };
  // The token only leaves the server when the server made it; only its hash is stored.
  return c.json({ terminal, token });
});
