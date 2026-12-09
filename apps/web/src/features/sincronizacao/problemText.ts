import { MOVEMENT_LABEL } from '@charity-bazaar-pos/domain/cashDay';
import { dayKeyOfCashDay, formatDayKey } from '@charity-bazaar-pos/domain/dates';
import { formatBRL } from '@charity-bazaar-pos/domain/money';
import type { SyncOp } from '@charity-bazaar-pos/domain/sync';
import type { SyncProblem } from '../../db/repo/outboxRepo';

/** What the operation is, in the operator's words. `code` is this terminal's letter. */
export function describeOp(op: SyncOp, code: string): string {
  switch (op.type) {
    case 'sale.create':
      return `Venda ${code}-${op.sale.number} de ${formatBRL(op.sale.totalCents)}`;
    case 'sale.cancel':
      return `Cancelamento de venda (motivo: ${op.reason})`;
    case 'movement.create':
      return `${MOVEMENT_LABEL[op.movement.type]} de ${formatBRL(op.movement.amountCents)}`;
    case 'day.open':
      return `Abertura do caixa do dia ${formatDayKey(dayKeyOfCashDay(op.dayId))}`;
  }
}

const REASONS: Record<string, string> = {
  invalid: 'O servidor não aceitou estes dados.',
  unknown_day: 'O servidor não conhece este dia de caixa.',
  unknown_sale: 'O servidor não conhece a venda que foi cancelada.',
  future_day: 'A data está no futuro: confira a data e a hora deste computador.',
  old_day:
    'A data é antiga demais para entrar sozinha: confira a data e a hora deste computador e avise a responsável.',
  conflict: 'O servidor já tem outros dados com a mesma identificação.',
  server_error: 'O servidor falhou várias vezes ao receber.',
};

/** Why the operation is on the problems list. */
export function describeProblem(problem: SyncProblem): string {
  return REASONS[problem.reason] ?? 'O servidor não aceitou.';
}
