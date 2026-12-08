// What the panel asks the server. Every call goes with the session cookie (same
// origin); the browser keeps it and scripts never see it.
import type {
  AdminTerminal,
  BackupIndexResponse,
  DayDetailResponse,
  MonthResponse,
  TodayResponse,
} from '@caixa/api/routes/admin';
import type { MonthKey } from '@caixa/domain/dates';
import type {
  ClosingRequest,
  SettingsUpdateRequest,
  TerminalUpdateRequest,
  TierCreateRequest,
  TierUpdateRequest,
} from '@caixa/domain/schemas';
import type { DaySummaryResponse, SharedSettings } from '@caixa/domain/sync';
import type { CashDayId, ISODateTime, PriceTier } from '@caixa/domain/types';
import { ApiError, apiRequest } from '../sync/api';

export type {
  AdminTerminal,
  BackupIndexResponse,
  DayDetailResponse,
  DayWithSummary,
  MonthResponse,
  TodayResponse,
} from '@caixa/api/routes/admin';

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

type ClosingCounts = Pick<
  ClosingRequest,
  'countedCashCents' | 'cardMachineTotals' | 'pixCheckedCents'
>;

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
  month: (month: MonthKey) => call<MonthResponse>('GET', `/month?month=${month}`),
  day: (dayId: CashDayId) => call<DayDetailResponse>('GET', `/days/${dayId}`),

  tiers: () => call<{ tiers: PriceTier[] }>('GET', '/tiers'),
  createTier: (tier: TierCreateRequest) => call<{ tier: PriceTier }>('POST', '/tiers', tier),
  updateTier: (id: string, changes: TierUpdateRequest) =>
    call<{ tier: PriceTier }>('PATCH', `/tiers/${id}`, changes),

  terminals: () =>
    call<{ terminals: AdminTerminal[]; serverTime: ISODateTime }>('GET', '/terminals'),
  updateTerminal: (id: string, changes: TerminalUpdateRequest) =>
    call<{ terminal: AdminTerminal }>('PATCH', `/terminals/${id}`, changes),
  createPairingCode: () => call<{ code: string; expiresAt: ISODateTime }>('POST', '/pairing-codes'),

  settings: () => call<{ settings: SharedSettings }>('GET', '/settings'),
  updateSettings: (changes: SettingsUpdateRequest) =>
    call<{ settings: SharedSettings }>('PUT', '/settings', changes),

  backupIndex: () => call<BackupIndexResponse>('GET', '/backup'),

  // Closing a day forgotten open: the same routes the terminals use, with the session cookie.
  previewDay: (dayId: CashDayId, counts: ClosingCounts) =>
    apiRequest<DaySummaryResponse>('POST', `/api/days/${dayId}/preview`, { body: counts }),
  closeDay: (dayId: CashDayId, closing: ClosingRequest) =>
    apiRequest<DaySummaryResponse>('POST', `/api/days/${dayId}/close`, { body: closing }),
};
