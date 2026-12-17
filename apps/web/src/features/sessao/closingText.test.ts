import { describe, expect, it } from 'vitest';
import type { TerminalStatus } from '@charity-bazaar-pos/domain/sync';
import { T0 } from '@charity-bazaar-pos/domain/test/factories';
import {
  agoText,
  describeTerminal,
  joinNames,
  parseMachines,
  parseOptionalAmount,
} from './closingText';

const after = (seconds: number) => new Date(Date.parse(T0) + seconds * 1000).toISOString();

const status = (overrides: Partial<TerminalStatus> = {}): TerminalStatus => ({
  terminalId: 'terminal-1',
  name: 'Caixa 1',
  shortCode: 'A',
  lastSeenAt: T0,
  pendingCount: 0,
  leftAt: null,
  active: true,
  absent: false,
  ...overrides,
});

describe('agoText', () => {
  it('speaks in round, short words', () => {
    expect(agoText(T0, after(0))).toBe('agora');
    expect(agoText(T0, after(9))).toBe('agora');
    expect(agoText(T0, after(22))).toBe('há 20 s');
    expect(agoText(T0, after(59))).toBe('há 55 s');
    expect(agoText(T0, after(60))).toBe('há 1 min');
    expect(agoText(T0, after(6 * 60 + 40))).toBe('há 6 min');
    expect(agoText(T0, after(3 * 3600 + 5))).toBe('há 3 h');
  });

  it('a clock slightly behind never gives a negative time', () => {
    expect(agoText(after(5), T0)).toBe('agora');
  });
});

describe('describeTerminal', () => {
  it('in contact and with nothing to send: em dia', () => {
    expect(describeTerminal(status(), after(3))).toEqual({ ok: true, text: 'em dia · agora' });
    expect(describeTerminal(status(), after(20))).toEqual({ ok: true, text: 'em dia · há 20 s' });
  });

  it('closed the app cleanly: still em dia, however long ago', () => {
    const line = describeTerminal(status({ leftAt: after(1) }), after(3 * 3600));
    expect(line.ok).toBe(true);
    expect(line.text).toMatch(/^em dia · fechou o aplicativo às \d{2}:\d{2}$/);
  });

  it('something still to send: says how many and since when it is silent', () => {
    expect(describeTerminal(status({ pendingCount: 1 }), after(2))).toEqual({
      ok: false,
      text: '1 venda ou anotação para enviar · em contato agora',
    });
    expect(describeTerminal(status({ pendingCount: 4 }), after(6 * 60))).toEqual({
      ok: false,
      text: '4 vendas ou anotações para enviar · sem contato há 6 min',
    });
  });

  it('silent for a long time: nobody knows what it holds', () => {
    expect(describeTerminal(status(), after(10 * 60))).toEqual({
      ok: false,
      text: 'sem contato há 10 min. Veja se ele está com internet.',
    });
    expect(describeTerminal(status({ lastSeenAt: null }), after(0))).toEqual({
      ok: false,
      text: 'ainda não fez contato',
    });
  });
});

describe('a computer asked a moment ago to report', () => {
  it('is being checked, not out of contact, even if it was silent for hours', () => {
    expect(describeTerminal(status({ checking: true }), after(3 * 3600))).toEqual({
      ok: false,
      text: 'conferindo se está em dia…',
    });
    // Unless it still has something to send: that is what matters.
    expect(describeTerminal(status({ checking: true, pendingCount: 1 }), after(5)).text).toMatch(
      /^1 venda ou anotação para enviar/,
    );
  });
});

describe('computers that were not part of the day', () => {
  it('without contact since before the opening: says since when', () => {
    const line = describeTerminal(status({ absent: true }), after(3 * 24 * 3600));
    expect(line.ok).toBe(false);
    expect(line.text).toMatch(/^sem contato desde \d{2}\/\d{2}\/\d{4} às \d{2}:\d{2}$/);
  });

  it('removed with something to send: it only arrives after a new code', () => {
    const line = describeTerminal(status({ active: false, pendingCount: 2 }), after(5));
    expect(line).toEqual({
      ok: false,
      text: 'foi retirado do bazar com 2 vendas ou anotações para enviar. Só chegam se ele for ligado de novo com um código.',
    });
  });
});

describe('joinNames', () => {
  it('lists the computers the way a person would say it', () => {
    expect(joinNames([])).toBe('');
    expect(joinNames(['Caixa 2'])).toBe('Caixa 2');
    expect(joinNames(['Caixa 2', 'Caixa 3'])).toBe('Caixa 2 e Caixa 3');
    expect(joinNames(['Caixa 1', 'Caixa 2', 'Caixa 3'])).toBe('Caixa 1, Caixa 2 e Caixa 3');
  });
});

describe('parseMachines', () => {
  it('blank fields are left out; nothing typed means "not checked"', () => {
    expect(parseMachines([''])).toEqual({ ok: true, totals: [] });
    expect(parseMachines(['', '  '])).toEqual({ ok: true, totals: [] });
  });

  it('each machine keeps its number, even with a blank one before it', () => {
    expect(parseMachines(['350,00', '', '12,5'])).toEqual({
      ok: true,
      totals: [
        { label: 'Maquininha 1', totalCents: 35000 },
        { label: 'Maquininha 3', totalCents: 1250 },
      ],
    });
    expect(parseMachines(['0'])).toEqual({
      ok: true,
      totals: [{ label: 'Maquininha 1', totalCents: 0 }],
    });
  });

  it('points at the field that cannot be read', () => {
    expect(parseMachines(['100', 'abc'])).toMatchObject({ ok: false, index: 1 });
    expect(parseMachines(['-5'])).toMatchObject({ ok: false, index: 0 });
    expect(parseMachines(['9999999'])).toEqual({
      ok: false,
      index: 0,
      message: 'O valor máximo é R$ 99.999,99.',
    });
  });
});

describe('parseOptionalAmount', () => {
  it('blank is allowed, a wrong text is not', () => {
    expect(parseOptionalAmount('')).toEqual({ ok: true, cents: null });
    expect(parseOptionalAmount('120')).toEqual({ ok: true, cents: 12000 });
    expect(parseOptionalAmount('1,2,3')).toMatchObject({ ok: false });
  });
});
