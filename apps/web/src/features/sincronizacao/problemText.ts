import { MOVEMENT_LABEL } from '@caixa/domain/cashDay';
import { dayKeyOfCashDay, formatDayKey } from '@caixa/domain/dates';
import { formatBRL } from '@caixa/domain/money';
import type { SyncOp } from '@caixa/domain/sync';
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
  invalid: 'O servidor não aceitou os dados deste registro.',
  unknown_day: 'O servidor não conhece o dia de caixa deste registro.',
  unknown_sale: 'O servidor não conhece a venda que este registro cancela.',
  future_day: 'O dia deste registro está no futuro: confira a data e a hora deste computador.',
  conflict: 'O servidor já tem um registro diferente com a mesma identificação.',
  server_error: 'O servidor falhou várias vezes ao receber este registro.',
};

/** Why the operation is on the problems list. */
export function describeProblem(problem: SyncProblem): string {
  return REASONS[problem.reason] ?? 'O servidor não aceitou este registro.';
}
