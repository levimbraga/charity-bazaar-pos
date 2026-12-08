import type { ISODateTime } from '@caixa/domain/types';
import type { D1Like } from './d1';
import type { TerminalRow } from './rows';

export interface Env {
  DB: D1Like;
  /** 'local' | 'staging' | 'production' */
  ENVIRONMENT: string;
  /** '1' only in the local environment: enables the test helpers. */
  ALLOW_TEST_RESET?: string;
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

/** Test helpers exist only when both are set, which never happens in a published environment. */
export function isTestMode(env: Env): boolean {
  return isLocal(env) && env.ALLOW_TEST_RESET === '1';
}
