// Words of the "Fechar o dia" screen that depend on numbers: how each computer
// stands and what was typed for the card machines. Pure, so they are tested alone.
import type { DaySummary } from '@charity-bazaar-pos/domain/closing';
import { MAX_DRAWER_CENTS, parseBRLDetailed } from '@charity-bazaar-pos/domain/money';
import type { ClosingRequest } from '@charity-bazaar-pos/domain/schemas';
import { terminalReadiness, type TerminalStatus } from '@charity-bazaar-pos/domain/sync';
import type { CardMachineTotal, Cents, ISODateTime } from '@charity-bazaar-pos/domain/types';
import { formatDate, formatTime, records } from '../../lib/format';

/** "agora", "há 20 s", "há 6 min", "há 3 h": how long ago something happened. */
export function agoText(from: ISODateTime, now: ISODateTime): string {
  const seconds = Math.max(0, Math.round((Date.parse(now) - Date.parse(from)) / 1000));
  if (seconds < 10) return 'agora';
  if (seconds < 60) return `há ${Math.min(55, Math.round(seconds / 5) * 5)} s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `há ${minutes} min`;
  return `há ${Math.floor(minutes / 60)} h`;
}

export interface TerminalLine {
  /** Nothing of this computer is missing on the server, as far as anybody can know. */
  ok: boolean;
  text: string;
}

/** One line of the list of computers: "em dia · agora", "4 vendas ou anotações para enviar · sem contato há 6 min". */
export function describeTerminal(status: TerminalStatus, now: ISODateTime): TerminalLine {
  const readiness = terminalReadiness(status, now);
  const contact = status.lastSeenAt ? agoText(status.lastSeenAt, now) : null;
  if (readiness === 'ready') {
    const leftCleanly =
      status.leftAt !== null && status.lastSeenAt !== null && status.leftAt >= status.lastSeenAt;
    return {
      ok: true,
      text: leftCleanly
        ? `em dia · fechou o aplicativo às ${formatTime(status.leftAt as ISODateTime)}`
        : `em dia · ${contact ?? 'agora'}`,
    };
  }
  if (readiness === 'pending') {
    const count = `${records(status.pendingCount)} para enviar`;
    if (!status.active) {
      return {
        ok: false,
        text: `foi retirado do bazar com ${count}. Só chegam se ele for ligado de novo com um código.`,
      };
    }
    return {
      ok: false,
      text:
        contact === null
          ? count
          : contact === 'agora'
            ? `${count} · em contato agora`
            : `${count} · sem contato ${contact}`,
    };
  }
  if (readiness === 'checking') {
    // Asked a moment ago to report: it answers within one cycle (10 s).
    return { ok: false, text: 'conferindo se está em dia…' };
  }
  if (readiness === 'absent' && status.lastSeenAt) {
    return {
      ok: false,
      text: `sem contato desde ${formatDate(status.lastSeenAt)} às ${formatTime(status.lastSeenAt)}`,
    };
  }
  return {
    ok: false,
    text: contact
      ? `sem contato ${contact}. Veja se ele está com internet.`
      : 'ainda não fez contato',
  };
}

/** The totals on the screen when the person confirms: the server refuses if they changed meanwhile. */
export function seenTotals(summary: DaySummary): NonNullable<ClosingRequest['seen']> {
  return {
    grossCents: summary.grossCents,
    expectedCashCents: summary.cash.expectedCents,
    salesCount: summary.salesCount,
  };
}

export const TOTALS_CHANGED =
  'Entrou uma venda ou anotação enquanto você conferia. Veja os valores de novo antes de fechar.';

/** "Caixa 2", "Caixa 2 e Caixa 3", "Caixa 1, Caixa 2 e Caixa 3". */
export function joinNames(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} e ${names[names.length - 1]}`;
}

export type MachinesResult =
  { ok: true; totals: CardMachineTotal[] } | { ok: false; index: number; message: string };

/**
 * What was typed for the card machines. A blank field means "not checked" and
 * is left out; with every field blank the card total was simply not informed.
 */
export function parseMachines(texts: readonly string[]): MachinesResult {
  const totals: CardMachineTotal[] = [];
  for (const [index, text] of texts.entries()) {
    if (text.trim() === '') continue;
    const parsed = parseBRLDetailed(text, MAX_DRAWER_CENTS);
    if (!parsed.ok) {
      return {
        ok: false,
        index,
        message:
          parsed.reason === 'too_large'
            ? 'O valor máximo é R$ 99.999,99.'
            : 'Digite o total da maquininha, por exemplo 350,00. Sem conferir, deixe em branco.',
      };
    }
    totals.push({ label: `Maquininha ${index + 1}`, totalCents: parsed.cents });
  }
  return { ok: true, totals };
}

export type OptionalAmount = { ok: true; cents: Cents | null } | { ok: false; message: string };

/** An amount that may be left blank (the Pix check). */
export function parseOptionalAmount(text: string): OptionalAmount {
  if (text.trim() === '') return { ok: true, cents: null };
  const parsed = parseBRLDetailed(text, MAX_DRAWER_CENTS);
  if (parsed.ok) return { ok: true, cents: parsed.cents };
  return {
    ok: false,
    message:
      parsed.reason === 'too_large'
        ? 'O valor máximo é R$ 99.999,99.'
        : 'Digite o valor, por exemplo 120,00. Sem conferir, deixe em branco.',
  };
}
