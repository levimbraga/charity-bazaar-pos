// Words of the panel that depend on an answer of the server. Pure, tested alone.
import type { DaySummary } from '@charity-bazaar-pos/domain/closing';
import { formatBRL } from '@charity-bazaar-pos/domain/money';
import type { CashDay } from '@charity-bazaar-pos/domain/types';
import { ApiError, NetworkError } from '../sync/api';

export const NO_INTERNET = 'Sem internet. Confira a conexão e tente de novo.';
export const GENERIC_FAILURE =
  'Algo deu errado. Tente de novo. Se continuar, avise quem instalou o sistema.';

/** What to say when a request of the panel fails. */
export function adminErrorMessage(error: unknown): string {
  if (error instanceof NetworkError) return NO_INTERNET;
  if (error instanceof ApiError) {
    if (error.status === 401) return 'A sua entrada no painel venceu. Digite a senha de novo.';
    if (error.code === 'invalid') return 'Algum valor não foi aceito. Confira e tente de novo.';
    if (error.code === 'already_closed') return 'Este dia já foi fechado.';
    if (error.code === 'unknown_day') return 'Este dia não existe.';
    if (error.code === 'count_required') {
      return 'Para fechar o dia de hoje é preciso contar o dinheiro da gaveta.';
    }
  }
  return GENERIC_FAILURE;
}

/** The login screen has its own cases: a wrong password, too many tries, no password yet. */
export function loginErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === 'wrong_password') {
      const left = (error.body as { attemptsLeft?: unknown } | null)?.attemptsLeft;
      if (left === 0) return 'Senha errada. Agora é preciso esperar 1 hora para tentar de novo.';
      if (typeof left === 'number' && left <= 2) {
        return `Senha errada. ${left === 1 ? 'Resta 1 tentativa' : `Restam ${left} tentativas`} antes de uma espera de 1 hora.`;
      }
      return 'Senha errada. Confira e tente de novo.';
    }
    if (error.code === 'too_many_attempts') {
      const wait = (error.body as { waitMinutes?: unknown } | null)?.waitMinutes;
      const minutes = typeof wait === 'number' ? wait : 60;
      return `Muitas tentativas com a senha errada. Espere ${
        minutes === 1 ? '1 minuto' : `${minutes} minutos`
      } e tente de novo. As vendas continuam normalmente.`;
    }
    if (error.code === 'admin_not_configured') {
      return 'A senha do painel ainda não foi criada. Peça a quem instalou o sistema para criar (está no manual, em “Publicar”).';
    }
  }
  return adminErrorMessage(error);
}

export type DayState = 'open' | 'closed' | 'forced';

export function dayState(day: Pick<CashDay, 'closedAt' | 'forcedClose'>): DayState {
  if (day.closedAt === null) return 'open';
  return day.forcedClose ? 'forced' : 'closed';
}

export const DAY_STATE_LABEL: Record<DayState, string> = {
  open: 'Aberto',
  closed: 'Fechado',
  forced: 'Fechado com computador pendente',
};

/** "confere", "sobrou R$ 2,00", "faltou R$ 5,00", "—" (not counted or still open). */
export function differenceText(differenceCents: number | null): string {
  if (differenceCents === null) return '—';
  if (differenceCents === 0) return 'confere';
  return differenceCents > 0
    ? `sobrou ${formatBRL(differenceCents)}`
    : `faltou ${formatBRL(-differenceCents)}`;
}

/** "+12,5%" / "-3,0%" against the previous month. */
export function changeText(pct: number | null): string {
  if (pct === null) return 'sem mês anterior para comparar';
  const text = Math.abs(pct).toFixed(1).replace('.', ',');
  if (pct === 0) return 'igual ao mês anterior';
  return pct > 0 ? `${text}% a mais que no mês anterior` : `${text}% a menos que no mês anterior`;
}

/** "4 vendas · 9 peças" */
export function salesAndPieces(summary: Pick<DaySummary, 'salesCount' | 'itemsCount'>): string {
  const sales = `${summary.salesCount} ${summary.salesCount === 1 ? 'venda' : 'vendas'}`;
  const pieces = `${summary.itemsCount} ${summary.itemsCount === 1 ? 'peça' : 'peças'}`;
  return `${sales} · ${pieces}`;
}
