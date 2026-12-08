// Formatting used by the screens. The rules live in packages/domain; this is the
// single import point for the UI.
export { formatBRL, formatDecimal } from '@caixa/domain/money';
export { formatDate, formatDateTime, formatTime, localDayKey } from '@caixa/domain/dates';
export { nowIso } from './clock';

import type { PaymentMethod } from '@caixa/domain/types';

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
