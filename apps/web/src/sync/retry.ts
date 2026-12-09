// Trying again by itself when the server fails (5xx), for the requests that are
// safe to repeat: closing the day and pairing. The server makes them atomic and
// idempotent (apps/api/src/routes/days.ts and pair.ts), so a repeat never
// duplicates anything. A refusal (4xx) or no internet is shown at once.
import { ApiError } from './api';

/** Waits before each new try: 1 s, 2 s, 4 s. Three new tries after the first. */
export const SERVER_RETRY_DELAYS_MS: readonly number[] = [1_000, 2_000, 4_000];

export interface RetryOptions {
  /** Called before each new try (1, 2, 3): the screen says "Tentando de novo…". */
  onRetry?: (retry: number) => void;
  delaysMs?: readonly number[];
  /** Tests replace the clock. */
  wait?: (ms: number) => Promise<void>;
}

export function isServerError(error: unknown): boolean {
  return error instanceof ApiError && error.status >= 500;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export async function withServerRetry<T>(
  run: () => Promise<T>,
  options: RetryOptions = {},
): Promise<T> {
  const delays = options.delaysMs ?? SERVER_RETRY_DELAYS_MS;
  const wait = options.wait ?? sleep;
  for (let retry = 0; ; retry += 1) {
    try {
      return await run();
    } catch (error) {
      const delay = delays[retry];
      if (!isServerError(error) || delay === undefined) throw error;
      options.onRetry?.(retry + 1);
      await wait(delay);
    }
  }
}

/** 256 random bits, URL-safe: the same shape as the server's tokens. */
export function randomToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
