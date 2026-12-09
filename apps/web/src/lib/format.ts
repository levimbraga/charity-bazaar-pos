// Formatting used by the screens. The rules live in packages/domain; this is the
// single import point for the UI.
export { formatBRL, formatDecimal } from '@charity-bazaar-pos/domain/money';
export {
  formatDate,
  formatDateTime,
  formatTime,
  localDayKey,
} from '@charity-bazaar-pos/domain/dates';
export { nowIso } from './clock';

import type { PaymentMethod } from '@charity-bazaar-pos/domain/types';

export const PAYMENT_LABEL: Record<PaymentMethod, string> = {
  cash: 'Dinheiro',
  debit: 'Débito',
  credit: 'Crédito',
  pix: 'Pix',
};

/** "1 venda ou anotação" / "4 vendas ou anotações": what a computer sends (a movement is an "anotação"). */
export function records(count: number): string {
  return count === 1 ? '1 venda ou anotação' : `${count} vendas ou anotações`;
}

/** "1 peça" / "4 peças" */
export function pieces(count: number): string {
  return `${count} ${count === 1 ? 'peça' : 'peças'}`;
}
