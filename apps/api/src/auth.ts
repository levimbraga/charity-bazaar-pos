// Who is calling: a paired terminal (bearer token) or the admin (session cookie).
import { CONTACT_REFRESH_MS } from '@charity-bazaar-pos/domain/sync';
import { getCookie } from 'hono/cookie';
import { createMiddleware } from 'hono/factory';
import { sha256Hex } from './crypto';
import { rowsOf } from './d1';
import { isLocal, type AppEnv, type Env } from './env';
import { fail, type Ctx } from './http';
import { metaFrom, type MetaRow } from './repo';
import { TERMINAL_COLUMNS, type TerminalRow } from './rows';

export const ADMIN_SESSION_MS = 12 * 60 * 60 * 1000;

/**
 * `__Host-` makes the browser refuse the cookie unless it is Secure, has no
 * Domain and Path=/. On http://localhost (wrangler dev) that prefix cannot be
 * used, so the local environment has a plain name.
 */
export function adminCookieName(env: Env): string {
  return isLocal(env) ? 'caixa_admin' : '__Host-caixa_admin';
}

function bearerToken(header: string | undefined): string | null {
  const match = /^Bearer ([A-Za-z0-9_-]{20,200})$/.exec(header ?? '');
  return match ? (match[1] as string) : null;
}

/** Sets `terminal`, `seq` and `configSeq`, and records the contact when asked to. Returns the refusal, if any. */
export async function authenticateTerminal(c: Ctx): Promise<Response | null> {
  const token = bearerToken(c.req.header('Authorization'));
  if (token === null) return fail(c, 401, 'unauthorized');
  const hash = await sha256Hex(token);
  const db = c.env.DB;
  const now = c.get('now');
  const nowMs = Date.parse(now);
  const [, found, meta] = await db.batch([
    // The contact is written only while somebody looks at how the terminals stand
    // (the contact window, repo.ts), and then at most every CONTACT_REFRESH_MS.
    // A sync cycle with nothing new writes nothing: the free plan counts every row.
    db
      .prepare(
        `UPDATE terminals SET last_seen_at = ?1
         WHERE token_hash = ?2 AND active = 1
           AND (last_seen_at IS NULL OR last_seen_at < ?3)
           AND (SELECT value FROM meta WHERE key = 'contact_until') > ?4`,
      )
      .bind(now, hash, new Date(nowMs - CONTACT_REFRESH_MS).toISOString(), nowMs),
    db
      .prepare(`SELECT ${TERMINAL_COLUMNS} FROM terminals WHERE token_hash = ?1 AND active = 1`)
      .bind(hash),
    db.prepare('SELECT key, value FROM meta'),
  ]);
  const terminal = rowsOf<TerminalRow>(found)[0];
  if (!terminal) {
    const known = await db
      .prepare('SELECT active FROM terminals WHERE token_hash = ?1')
      .bind(hash)
      .first<{ active: number }>();
    // The terminal shows a different message when it was switched off in the panel.
    return fail(c, 401, known ? 'terminal_revoked' : 'unauthorized');
  }
  const { seq, configSeq } = metaFrom(rowsOf<MetaRow>(meta));
  c.set('terminal', terminal);
  c.set('seq', seq);
  c.set('configSeq', configSeq);
  return null;
}

/** Requests that change something must come from the app's own pages. */
export function sameOrigin(c: Ctx): boolean {
  if (isLocal(c.env)) return true;
  const origin = c.req.header('Origin');
  return origin !== undefined && origin === new URL(c.req.url).origin;
}

export async function authenticateAdmin(c: Ctx): Promise<Response | null> {
  const token = getCookie(c, adminCookieName(c.env));
  if (!token) return fail(c, 401, 'unauthorized');
  if (c.req.method !== 'GET' && !sameOrigin(c)) return fail(c, 403, 'bad_origin');
  const session = await c.env.DB.prepare(
    'SELECT expires_at FROM admin_sessions WHERE token_hash = ?1 AND expires_at > ?2',
  )
    .bind(await sha256Hex(token), c.get('now'))
    .first<{ expires_at: string }>();
  if (!session) return fail(c, 401, 'unauthorized');
  c.set('admin', true);
  return null;
}

export const requireTerminal = createMiddleware<AppEnv>(async (c, next) => {
  const refusal = await authenticateTerminal(c);
  if (refusal) return refusal;
  await next();
});

export const requireAdmin = createMiddleware<AppEnv>(async (c, next) => {
  const refusal = await authenticateAdmin(c);
  if (refusal) return refusal;
  await next();
});

/** The day's status, preview and closing serve both the terminals and the admin panel. */
export const requireTerminalOrAdmin = createMiddleware<AppEnv>(async (c, next) => {
  const refusal =
    c.req.header('Authorization') !== undefined
      ? await authenticateTerminal(c)
      : await authenticateAdmin(c);
  if (refusal) return refusal;
  await next();
});

/** Who did it, for the audit log. */
export function actorOf(c: Ctx): string {
  return c.get('terminal')?.id ?? (c.get('admin') ? 'admin' : 'system');
}
