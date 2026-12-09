// The API. One Hono app; the database comes in through the environment, so the
// same code runs on Cloudflare (D1) and in Node tests (node:sqlite).
import { DomainError } from '@charity-bazaar-pos/domain/errors';
import type { ISODateTime } from '@charity-bazaar-pos/domain/types';
import { Hono } from 'hono';
import { isTestMode, type AppEnv } from './env';
import { admin } from './routes/admin';
import { days } from './routes/days';
import { pair } from './routes/pair';
import { sync } from './routes/sync';
import { testing } from './routes/testing';

export interface AppOptions {
  /** The server clock. Tests pass their own. */
  now?: () => ISODateTime;
}

export function createApp(options: AppOptions = {}): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.use('*', async (c, next) => {
    let now = options.now?.() ?? new Date().toISOString();
    if (isTestMode(c.env, c.req.url)) {
      // e2e tests run with a fixed date in the browser; the server follows it.
      const forced = Date.parse(c.req.header('x-test-now') ?? '');
      if (!Number.isNaN(forced)) now = new Date(forced).toISOString();
    }
    c.set('now', now);
    c.set('terminal', null);
    c.set('admin', false);
    c.set('seq', 0);
    c.set('configSeq', 0);
    await next();
    // Answers of the API are never stored by the browser or by the service worker.
    c.header('Cache-Control', 'no-store');
    c.header('X-Content-Type-Options', 'nosniff');
  });

  app.get('/api/health', (c) =>
    c.json({ ok: true, serverTime: c.get('now'), environment: c.env.ENVIRONMENT }),
  );
  app.route('/api/pair', pair);
  app.route('/api/sync', sync);
  app.route('/api/days', days);
  app.route('/api/admin', admin);
  app.route('/api/test', testing);

  app.notFound((c) => c.json({ error: 'not_found' }, 404));
  app.onError((error, c) => {
    // A rule of the domain refused the data (a name too short, an amount out of range).
    if (error instanceof DomainError) return c.json({ error: 'invalid', detail: error.code }, 400);
    console.error(error);
    return c.json({ error: 'internal' }, 500);
  });
  return app;
}
