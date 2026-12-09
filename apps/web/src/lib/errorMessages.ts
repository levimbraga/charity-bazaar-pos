import {
  CartLimitError,
  DomainError,
  InvalidTemplateError,
} from '@charity-bazaar-pos/domain/errors';

const MESSAGES: Record<DomainError['code'], string> = {
  NO_OPEN_SESSION: 'O caixa está fechado. Abra ou entre no caixa para continuar.',
  SESSION_ALREADY_OPEN: 'O caixa de hoje já está aberto.',
  SESSION_CLOSED: 'Este dia já foi fechado. Não dá para alterar as vendas dele.',
  CART_NOT_EMPTY: 'Termine ou limpe a venda em andamento antes de continuar.',
  CART_EMPTY: 'Não há peças nesta venda.',
  CART_LIMIT: 'Limite de itens atingido nesta venda.',
  INVALID_AMOUNT: 'Valor inválido.',
  ALREADY_PAID: 'Esta venda já está paga.',
  INVALID_PAYMENT: 'Valor de pagamento inválido.',
  PAYMENT_MISMATCH: 'Os pagamentos não fecham com o total da venda.',
  SALE_NOT_FOUND: 'Venda não encontrada.',
  SALE_ALREADY_CANCELLED: 'Esta venda já foi cancelada.',
  INVALID_CANCEL_REASON: 'Escreva o motivo do cancelamento (de 3 a 120 letras).',
  UNDO_NOT_ALLOWED: 'Não dá mais para desfazer. Para cancelar esta venda, vá em Vendas.',
  INVALID_OPERATOR_NAME: 'Escreva o seu nome (pelo menos 2 letras).',
  INVALID_TIER: 'Faixa de preço inválida.',
  INVALID_TEMPLATE: 'As medidas do modelo de etiqueta não fecham.',
  INVALID_BACKUP: 'Este arquivo não é um backup válido do Caixa do Bazar. Nada foi alterado.',
  INVALID_PIN: 'O PIN precisa ter 4 números.',
  INVALID_MOVEMENT: 'Confira o valor e o motivo do movimento.',
  INVALID_CLOSING: 'Confira os valores do fechamento.',
  NOT_PAIRED: 'Este computador ainda não está ligado ao bazar.',
};

/** Portuguese message for any error thrown by the domain or the repositories. */
export function errorMessage(error: unknown): string {
  if (error instanceof CartLimitError) {
    return error.limit === 'qty'
      ? 'Limite de 999 peças por linha.'
      : 'Esta venda chegou ao limite de 200 linhas.';
  }
  if (error instanceof InvalidTemplateError) return error.problems.join(' ');
  if (error instanceof DomainError) return MESSAGES[error.code];
  return 'Algo deu errado. Tente de novo. Se continuar, chame a responsável.';
}
