import type { ISODateTime } from '@charity-bazaar-pos/domain/types';
import type { D1Like } from './d1';
import type { TerminalRow } from './rows';

export interface Env {
  DB: D1Like;
  /** 'local' | 'staging' | 'production' */
  ENVIRONMENT: string;
  /** '1' only in the local environment: enables the test helpers. */
  ALLOW_TEST_RESET?: string;
  /**
   * Secret of the published environments: the hash of the initial password of
   * the panel (`pnpm admin:set-password --env …`). It is valid until the password
   * is changed in the panel, which stores the new hash in the database.
   */
  ADMIN_PASSWORD_HASH?: string;
}

export interface Variables {
  /** Server clock for this request. */
  now: ISODateTime;
  terminal: TerminalRow | null;
  admin: boolean;
  seq: number;
  configSeq: number;
}

export type AppEnv = { Bindings: Env; Variables: Variables };

export function isLocal(env: Env): boolean {
  return env.ENVIRONMENT === 'local';
}

/** This computer, or the made-up names the test runners use. Never a published address. */
const LOCAL_HOST = /^(localhost|127\.0\.0\.1|\[::1\]|[a-z0-9.-]+\.(localhost|test))$/;

/**
 * Test helpers exist only with both variables set (never in a published
 * environment) and only on a local address: publishing the local configuration
 * by mistake must not open the door to erasing everything.
 */
export function isTestMode(env: Env, url: string): boolean {
  return isLocal(env) && env.ALLOW_TEST_RESET === '1' && LOCAL_HOST.test(new URL(url).hostname);
}
