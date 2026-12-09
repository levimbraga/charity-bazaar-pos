// What the panel asks the server. Every call goes with the session cookie (same
// origin); the browser keeps it and scripts never see it.
import type {
  AdminTerminal,
  BackupIndexResponse,
  DayHeadResponse,
  MonthPreparing,
  MonthResponse,
  SalesPageResponse,
  TodayResponse,
} from '@charity-bazaar-pos/api/routes/admin';
import type { MonthKey } from '@charity-bazaar-pos/domain/dates';
import type {
  ClosingRequest,
  SettingsUpdateRequest,
  TerminalUpdateRequest,
  TierCreateRequest,
  TierUpdateRequest,
} from '@charity-bazaar-pos/domain/schemas';
import type {
  DaySummaryResponse,
  SaleBundle,
  SharedSettings,
} from '@charity-bazaar-pos/domain/sync';
import type { CashDayId, ISODateTime, PriceTier } from '@charity-bazaar-pos/domain/types';
import { ApiError, apiRequest } from '../sync/api';
import { withServerRetry, type RetryOptions } from '../sync/retry';
import { rememberStoreName } from './storeName';

export type {
  AdminTerminal,
  BackupIndexResponse,
  DayWithSummary,
  MonthResponse,
  TodayResponse,
} from '@charity-bazaar-pos/api/routes/admin';

let onSignedOut: (() => void) | null = null;

/** The panel registers what to do when the server says the session is over. */
export function setSignedOutHandler(handler: (() => void) | null): void {
  onSignedOut = handler;
}

async function call<T>(
  method: 'GET' | 'POST' | 'PUT' | 'PATCH',
  path: string,
  body?: unknown,
): Promise<T> {
  try {
    return await apiRequest<T>(method, `/api/admin${path}`, body === undefined ? {} : { body });
  } catch (error) {
    // The session ended (12 hours, or the password was changed elsewhere): back to the password.
    if (error instanceof ApiError && error.status === 401 && error.code === 'unauthorized') {
      onSignedOut?.();
    }
    throw error;
  }
}

export interface DayDetail extends DayHeadResponse {
  sales: SaleBundle[];
}

/** More pages or rounds than this is a server gone wrong, not a busy bazaar. */
const MAX_ROUNDS = 200;

/** The server answers in small pieces (the free plan gives each request 10 ms); they are put together here. */
async function fetchDay(dayId: CashDayId): Promise<DayDetail> {
  const head = await call<DayHeadResponse>('GET', `/days/${dayId}`);
  const sales: SaleBundle[] = [];
  let query = '';
  for (let round = 0; round < MAX_ROUNDS; round += 1) {
    const page = await call<SalesPageResponse>('GET', `/days/${dayId}/sales${query}`);
    sales.push(...page.sales);
    const last = page.sales.at(-1)?.sale;
    if (!page.hasMore || !last) return { ...head, sales };
    query = `?afterAt=${encodeURIComponent(last.createdAt)}&afterId=${encodeURIComponent(last.id)}`;
  }
  throw new Error('The sales of the day never ended');
}

async function fetchMonth(month: MonthKey): Promise<MonthResponse> {
  for (let round = 0; round < MAX_ROUNDS; round += 1) {
    const answer = await call<MonthResponse | MonthPreparing>('GET', `/month?month=${month}`);
    if (!('preparing' in answer)) return answer;
  }
  throw new Error('The month never got ready');
}

type ClosingCounts = Pick<
  ClosingRequest,
  'countedCashCents' | 'cardMachineTotals' | 'pixCheckedCents'
>;

/** Keeps the bazaar's name for the frame of the panel and the sign-in screen. */
function remembered<T extends { settings: SharedSettings }>(response: T): T {
  rememberStoreName(response.settings.storeName);
  return response;
}

export const adminApi = {
  /** Not through `call`: a wrong password is an answer, not an expired session. */
  login: (password: string) =>
    apiRequest<{ ok: true; expiresAt: ISODateTime }>('POST', '/api/admin/login', {
      body: { password },
    }),
  /** Also not through `call`: this is how the panel finds out whether it is signed in. */
  me: () => apiRequest<{ ok: true; serverTime: ISODateTime }>('GET', '/api/admin/me'),
  logout: () => call<{ ok: true }>('POST', '/logout'),
  /** Two steps: the server only accepts a new password right after the current one was typed. */
  changePassword: async (currentPassword: string, newPassword: string) => {
    await adminApi.login(currentPassword);
    return apiRequest<{ ok: true }>('POST', '/api/admin/password', { body: { newPassword } });
  },

  today: () => call<TodayResponse>('GET', '/today'),
  month: fetchMonth,
  day: fetchDay,

  tiers: () => call<{ tiers: PriceTier[] }>('GET', '/tiers'),
  createTier: (tier: TierCreateRequest) => call<{ tier: PriceTier }>('POST', '/tiers', tier),
  updateTier: (id: string, changes: TierUpdateRequest) =>
    call<{ tier: PriceTier }>('PATCH', `/tiers/${id}`, changes),

  terminals: () =>
    call<{ terminals: AdminTerminal[]; serverTime: ISODateTime }>('GET', '/terminals'),
  updateTerminal: (id: string, changes: TerminalUpdateRequest) =>
    call<{ terminal: AdminTerminal }>('PATCH', `/terminals/${id}`, changes),
  createPairingCode: () => call<{ code: string; expiresAt: ISODateTime }>('POST', '/pairing-codes'),

  settings: () => call<{ settings: SharedSettings }>('GET', '/settings').then(remembered),
  updateSettings: (changes: SettingsUpdateRequest) =>
    call<{ settings: SharedSettings }>('PUT', '/settings', changes).then(remembered),

  backupIndex: () => call<BackupIndexResponse>('GET', '/backup'),

  // Closing a day forgotten open: the same routes the terminals use, with the session cookie.
  previewDay: (dayId: CashDayId, counts: ClosingCounts) =>
    apiRequest<DaySummaryResponse>('POST', `/api/days/${dayId}/preview`, { body: counts }),
  /** Tries again by itself when the server fails (5xx), with one request id for every try. */
  closeDay: (
    dayId: CashDayId,
    closing: ClosingRequest,
    options: Pick<RetryOptions, 'onRetry' | 'wait'> = {},
  ) => {
    const body: ClosingRequest = {
      ...closing,
      requestId: closing.requestId ?? crypto.randomUUID(),
    };
    return withServerRetry(
      () => apiRequest<DaySummaryResponse>('POST', `/api/days/${dayId}/close`, { body }),
      options,
    );
  },
};
