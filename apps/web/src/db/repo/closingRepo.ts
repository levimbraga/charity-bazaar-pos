// Closing a cash day. It happens on the server, with the internet: only there
// the sales of every terminal are together.
import type { ClosingRequest } from '@caixa/domain/schemas';
import type { DayStatusResponse, DaySummaryResponse } from '@caixa/domain/sync';
import type { CashDayId } from '@caixa/domain/types';
import { ApiError, api } from '../../sync/api';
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
 * Closes the day on the server and records the result here.
 * Throws ApiError 409 `terminals_pending` (ask to confirm and send `force`),
 * 409 `already_closed` (someone closed it first: the closed day is stored here) or NetworkError.
 */
export async function closeDay(
  dayId: CashDayId,
  closing: ClosingRequest,
): Promise<DaySummaryResponse> {
  const { token } = await requireIdentity();
  try {
    const result = await api.dayClose(token, dayId, closing);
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
