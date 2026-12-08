// Formatting used by the screens. The rules live in src/domain; this is the
// single import point for the UI.
export { formatBRL, formatDecimal } from '@caixa/domain/money';
export { formatDate, formatDateTime, formatTime, localDayKey } from '@caixa/domain/dates';

import type { PaymentMethod } from '@caixa/domain/v1/types';

export const PAYMENT_LABEL: Record<PaymentMethod, string> = {
  cash: 'Dinheiro',
  debit: 'Débito',
  credit: 'Crédito',
  pix: 'Pix',
};

/** "1 peça" / "4 peças" */
export function pieces(count: number): string {
  return `${count} ${count === 1 ? 'peça' : 'peças'}`;
}

export const nowIso = (): string => new Date().toISOString();
