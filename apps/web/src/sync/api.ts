// Talks to the server (apps/api). Same origin in production; tests plug their own transport.
import type { ClosingRequest } from '@charity-bazaar-pos/domain/schemas';
import type {
  DayStatusResponse,
  DaySummaryResponse,
  PullResponse,
  PushRequest,
  PushResponse,
} from '@charity-bazaar-pos/domain/sync';
import type { CashDayId, Terminal } from '@charity-bazaar-pos/domain/types';

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

/** The server answered, and the answer is a refusal (4xx) or a failure (5xx). */
export class ApiError extends Error {
  readonly status: number;
  /** The `error` field of the answer: 'unauthorized', 'terminal_revoked', 'invalid_code'... */
  readonly code: string;
  readonly body: unknown;
  constructor(status: number, code: string, body: unknown) {
    super(`API ${status} ${code}`);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.body = body;
  }
}

/** No answer at all: no internet, server unreachable or too slow. */
export class NetworkError extends Error {
  constructor(detail: string) {
    super(`Network error: ${detail}`);
    this.name = 'NetworkError';
  }
}

/** The server's database reached the free plan's daily limit: everything goes later. */
export function isDailyLimit(error: unknown): boolean {
  return error instanceof ApiError && error.status === 503 && error.code === 'daily_limit';
}

const REQUEST_TIMEOUT_MS = 20_000;

let transport: FetchLike = (input, init) => fetch(input, init);
let baseUrl = '';

/** Tests only: route the requests somewhere else (for instance straight into the server code). */
export function configureApi(options: { fetch?: FetchLike; baseUrl?: string }): void {
  if (options.fetch) transport = options.fetch;
  if (options.baseUrl !== undefined) baseUrl = options.baseUrl;
}

export interface RequestOptions {
  token?: string;
  body?: unknown;
  /** Let the request finish even if the page is closing. */
  keepalive?: boolean;
}

export async function apiRequest<T>(
  method: 'GET' | 'POST' | 'PUT' | 'PATCH',
  path: string,
  options: RequestOptions = {},
): Promise<T> {
  const headers: Record<string, string> = {};
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  const init: RequestInit = { method, headers, cache: 'no-store' };
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(options.body);
  }
  if (options.keepalive) init.keepalive = true;
  else init.signal = AbortSignal.timeout(REQUEST_TIMEOUT_MS);

  let response: Response;
  try {
    response = await transport(baseUrl + path, init);
  } catch (error) {
    throw new NetworkError(error instanceof Error ? error.message : String(error));
  }
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    // Not JSON: a proxy page, a captive portal ("faça login no Wi-Fi") or an empty answer.
    if (response.ok) throw new NetworkError('the answer is not from the server');
  }
  if (!response.ok) {
    const code = (body as { error?: unknown } | null)?.error;
    throw new ApiError(response.status, typeof code === 'string' ? code : 'unknown', body);
  }
  return body as T;
}

export interface PairResponse {
  terminal: Terminal;
  token: string;
}

export const api = {
  pair: (code: string, name: string, token: string) =>
    apiRequest<PairResponse>('POST', '/api/pair', { body: { code, name, token } }),
  push: (token: string, request: PushRequest) =>
    apiRequest<PushResponse>('POST', '/api/sync/push', { token, body: request }),
  pull: (token: string, since: number, pending: number) =>
    apiRequest<PullResponse>('GET', `/api/sync/pull?since=${since}&pending=${pending}`, { token }),
  dayStatus: (token: string, dayId: CashDayId) =>
    apiRequest<DayStatusResponse>('GET', `/api/days/${dayId}/status`, { token }),
  dayPreview: (
    token: string,
    dayId: CashDayId,
    counts: Pick<ClosingRequest, 'countedCashCents' | 'cardMachineTotals' | 'pixCheckedCents'>,
  ) =>
    apiRequest<DaySummaryResponse>('POST', `/api/days/${dayId}/preview`, { token, body: counts }),
  dayClose: (token: string, dayId: CashDayId, closing: ClosingRequest) =>
    apiRequest<DaySummaryResponse>('POST', `/api/days/${dayId}/close`, { token, body: closing }),
  bye: (token: string, pending: number) =>
    apiRequest<unknown>('POST', '/api/sync/bye', { token, body: { pending }, keepalive: true }),
};
