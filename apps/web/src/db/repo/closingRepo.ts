// Closing a cash day. It happens on the server, with the internet: only there
// the sales of every terminal are together.
import type { ClosingRequest } from '@charity-bazaar-pos/domain/schemas';
import type { DayStatusResponse, DaySummaryResponse } from '@charity-bazaar-pos/domain/sync';
import type { CashDayId } from '@charity-bazaar-pos/domain/types';
import { ApiError, api } from '../../sync/api';
import { withServerRetry, type RetryOptions } from '../../sync/retry';
import { storeServerDay } from './cashDaysRepo';
import { requireIdentity } from './terminalRepo';

/** How each terminal stands on the server right now. Throws NetworkError without internet. */
export async function fetchDayStatus(dayId: CashDayId): Promise<DayStatusResponse> {
  const { token } = await requireIdentity();
  const status = await api.dayStatus(token, dayId);
  await storeServerDay(status.day);
  return status;
}

/** The totals of the day on the server, with the differences for what was typed. */
export async function previewDay(
  dayId: CashDayId,
  counts: Pick<ClosingRequest, 'countedCashCents' | 'cardMachineTotals' | 'pixCheckedCents'>,
): Promise<DaySummaryResponse> {
  const { token } = await requireIdentity();
  return api.dayPreview(token, dayId, counts);
}

/**
 * Closes the day on the server and records the result here. Tries again by
 * itself when the server fails (5xx), always with the same request id, so the
 * server closes the day once and answers every try with that closing.
 * Throws ApiError 409 `terminals_pending` (ask to confirm and send `force`),
 * 409 `already_closed` (someone closed it first: the closed day is stored here) or NetworkError.
 */
export async function closeDay(
  dayId: CashDayId,
  closing: ClosingRequest,
  options: Pick<RetryOptions, 'onRetry' | 'wait'> = {},
): Promise<DaySummaryResponse> {
  const { token } = await requireIdentity();
  const request: ClosingRequest = {
    ...closing,
    requestId: closing.requestId ?? crypto.randomUUID(),
  };
  try {
    const result = await withServerRetry(() => api.dayClose(token, dayId, request), options);
    await storeServerDay(result.day);
    return result;
  } catch (error) {
    if (error instanceof ApiError && error.code === 'already_closed') {
      const day = (error.body as { day?: DaySummaryResponse['day'] } | null)?.day;
      if (day) await storeServerDay(day);
    }
    throw error;
  }
}
