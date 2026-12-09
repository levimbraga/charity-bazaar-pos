import type { Payment } from '@charity-bazaar-pos/domain/types';
import { PAYMENT_LABEL, formatBRL } from '../../lib/format';

/**
 * What goes back to the customer when a sale is cancelled, one line per form of
 * payment. `amountCents` already is without the change, so nothing is returned twice.
 */
export function refundLines(
  payments: readonly Pick<Payment, 'method' | 'amountCents'>[],
): string[] {
  return payments.map(({ method, amountCents }) => {
    const amount = formatBRL(amountCents);
    if (method === 'cash') return `devolva ${amount} em dinheiro`;
    if (method === 'pix') return `devolva ${amount} por Pix`;
    return `estorne ${amount} na maquininha (${PAYMENT_LABEL[method].toLowerCase()})`;
  });
}

/** "Se o cliente já pagou: devolva R$ 5,00 em dinheiro e estorne R$ 10,00 na maquininha (débito)." */
export function refundText(payments: readonly Pick<Payment, 'method' | 'amountCents'>[]): string {
  const lines = refundLines(payments);
  const last = lines.at(-1);
  if (last === undefined) return '';
  const list = lines.length === 1 ? last : `${lines.slice(0, -1).join(', ')} e ${last}`;
  return `Se o cliente já pagou: ${list}.`;
}
