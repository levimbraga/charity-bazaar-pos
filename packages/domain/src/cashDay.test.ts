import { describe, expect, it } from 'vitest';
import {
  buildCashDay,
  buildMovement,
  dayAttention,
  formatSaleNumber,
  isDayOpen,
  nextShortCode,
  openingConflicts,
  validateClosingInput,
  validateDrawerAmount,
  validateTerminalName,
} from './cashDay';
import {
  addDays,
  cashDayIdFor,
  dayKeyDiff,
  dayKeyOfCashDay,
  formatDayKey,
  formatMonth,
  isCashDayId,
  isMonthKey,
  monthOfDay,
  nextMonth,
  previousMonth,
  weekdayName,
  weekdayOf,
} from './dates';
import {
  InvalidAmountError,
  InvalidClosingError,
  InvalidMovementError,
  InvalidOperatorNameError,
} from './errors';
import { MAX_DRAWER_CENTS } from './money';
import { T0, makeDay } from './test/factories';

describe('cash day id', () => {
  it('is the São Paulo calendar day, whatever the UTC date is', () => {
    expect(cashDayIdFor('2026-12-07T16:02:00.000Z')).toBe('day-2026-12-07');
    // 23:30 in São Paulo is already the next day in UTC
    expect(cashDayIdFor('2026-12-08T02:30:00.000Z')).toBe('day-2026-12-07');
    // 00:10 in São Paulo
    expect(cashDayIdFor('2026-12-08T03:10:00.000Z')).toBe('day-2026-12-08');
    // month and year boundaries
    expect(cashDayIdFor('2027-01-01T01:00:00.000Z')).toBe('day-2026-12-31');
  });

  it('two terminals that open the same day offline get the same id', () => {
    expect(cashDayIdFor('2026-12-07T15:00:00.000Z')).toBe(cashDayIdFor('2026-12-07T21:59:59.000Z'));
  });

  it('recognises valid ids only', () => {
    expect(isCashDayId('day-2026-12-07')).toBe(true);
    expect(isCashDayId('day-2026-02-30')).toBe(false);
    expect(isCashDayId('2026-12-07')).toBe(false);
    expect(isCashDayId('day-2026-12-7')).toBe(false);
    expect(isCashDayId(20261207)).toBe(false);
    expect(dayKeyOfCashDay('day-2026-12-07')).toBe('2026-12-07');
  });

  it('calendar helpers', () => {
    expect(monthOfDay('2026-12-07')).toBe('2026-12');
    expect(previousMonth('2026-01')).toBe('2025-12');
    expect(previousMonth('2026-12')).toBe('2026-11');
    expect(nextMonth('2026-12')).toBe('2027-01');
    expect(nextMonth('2026-09')).toBe('2026-10');
    expect(isMonthKey('2026-12')).toBe(true);
    expect(isMonthKey('2026-13')).toBe(false);
    expect(isMonthKey('2026-1')).toBe(false);
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(dayKeyDiff('2026-12-07', '2026-12-09')).toBe(2);
    expect(dayKeyDiff('2026-12-07', '2026-12-06')).toBe(-1);
    expect(weekdayOf('2026-12-07')).toBe(1);
    expect(weekdayName('2026-12-07')).toBe('segunda-feira');
    expect(weekdayName('2026-12-12')).toBe('sábado');
    expect(formatDayKey('2026-12-07')).toBe('07/12/2026');
    expect(formatMonth('2026-12')).toBe('dezembro de 2026');
    expect(formatMonth('2026-03')).toBe('março de 2026');
  });
});

describe('buildCashDay', () => {
  it('starts open, with the float and who opened it', () => {
    const day = buildCashDay({
      id: 'day-2026-12-15',
      openingFloatCents: 5000,
      openedBy: '  Maria ',
      openedAt: T0,
      terminalId: 'term-a',
    });
    expect(day).toMatchObject({
      id: 'day-2026-12-15',
      openingFloatCents: 5000,
      openedBy: 'Maria',
      openedAt: T0,
      openedByTerminalId: 'term-a',
      closedAt: null,
      countedCashCents: null,
      cardMachineTotals: [],
      pixCheckedCents: null,
      recounts: 0,
      forcedClose: false,
      syncedAt: null,
    });
    expect(isDayOpen(day)).toBe(true);
    expect(isDayOpen({ closedAt: T0 })).toBe(false);
  });

  it('refuses a bad float or operator name', () => {
    const base = { id: 'day-2026-12-15', openedBy: 'Maria', openedAt: T0, terminalId: 'term-a' };
    expect(() => buildCashDay({ ...base, openingFloatCents: -1 })).toThrow(InvalidAmountError);
    expect(() => buildCashDay({ ...base, openingFloatCents: 10.5 })).toThrow(InvalidAmountError);
    expect(() => buildCashDay({ ...base, openingFloatCents: MAX_DRAWER_CENTS + 1 })).toThrow(
      InvalidAmountError,
    );
    expect(() => buildCashDay({ ...base, openingFloatCents: 0, openedBy: ' ' })).toThrow(
      InvalidOperatorNameError,
    );
    expect(validateDrawerAmount(0)).toBe(0);
  });
});

describe('buildMovement', () => {
  const ctx = {
    id: 'mov-1',
    cashDayId: 'day-2026-12-15',
    terminalId: 'term-b',
    terminalCode: 'B',
    operatorName: 'Ana',
    now: T0,
  };

  it('records a withdrawal or a deposit with a reason', () => {
    const movement = buildMovement(
      { type: 'withdrawal', amountCents: 20000, reason: '  Levar ao banco ' },
      ctx,
    );
    expect(movement).toEqual({
      id: 'mov-1',
      cashDayId: 'day-2026-12-15',
      terminalId: 'term-b',
      terminalCode: 'B',
      type: 'withdrawal',
      amountCents: 20000,
      reason: 'Levar ao banco',
      operatorName: 'Ana',
      lateAfterClose: false,
      createdAt: T0,
      updatedAt: T0,
      syncedAt: null,
    });
    expect(buildMovement({ type: 'deposit', amountCents: 1, reason: 'Troco' }, ctx).type).toBe(
      'deposit',
    );
  });

  it('refuses zero, negative, fractional or absurd amounts and a missing reason', () => {
    const bad =
      (amountCents: number, reason = 'Troco') =>
      () =>
        buildMovement({ type: 'deposit', amountCents, reason }, ctx);
    expect(bad(0)).toThrow(InvalidMovementError);
    expect(bad(-100)).toThrow(InvalidMovementError);
    expect(bad(10.5)).toThrow(InvalidMovementError);
    expect(bad(MAX_DRAWER_CENTS + 1)).toThrow(InvalidMovementError);
    expect(bad(100, ' a ')).toThrow(InvalidMovementError);
    expect(bad(100, 'x'.repeat(121))).toThrow(InvalidMovementError);
    expect(() =>
      // @ts-expect-error -- a type that does not exist
      buildMovement({ type: 'gift', amountCents: 100, reason: 'Troco' }, ctx),
    ).toThrow(InvalidMovementError);
  });
});

describe('sale number', () => {
  it('is shown with the terminal code', () => {
    expect(formatSaleNumber({ terminalCode: 'B', number: 17 })).toBe('B-17');
  });
});

describe('validateClosingInput', () => {
  const input = {
    countedCashCents: 12345,
    cardMachineTotals: [
      { label: ' Azul ', totalCents: 1000 },
      { label: '', totalCents: 0 },
    ],
    pixCheckedCents: null,
    closingNotes: '  tudo certo ',
    closedBy: ' Maria ',
    recounts: 1,
  };

  it('cleans the text and names unnamed machines', () => {
    expect(validateClosingInput(input)).toEqual({
      countedCashCents: 12345,
      cardMachineTotals: [
        { label: 'Azul', totalCents: 1000 },
        { label: 'Maquininha 2', totalCents: 0 },
      ],
      pixCheckedCents: null,
      closingNotes: 'tudo certo',
      closedBy: 'Maria',
      recounts: 1,
    });
  });

  it('a forgotten day may be closed without counting the drawer', () => {
    expect(validateClosingInput({ ...input, countedCashCents: null }).countedCashCents).toBeNull();
  });

  it('refuses bad money, too many machines, bad recount and missing name', () => {
    expect(() => validateClosingInput({ ...input, countedCashCents: -1 })).toThrow(
      InvalidAmountError,
    );
    expect(() => validateClosingInput({ ...input, pixCheckedCents: 1.5 })).toThrow(
      InvalidAmountError,
    );
    expect(() =>
      validateClosingInput({ ...input, cardMachineTotals: [{ label: 'x', totalCents: -5 }] }),
    ).toThrow(InvalidAmountError);
    expect(() =>
      validateClosingInput({
        ...input,
        cardMachineTotals: Array.from({ length: 7 }, () => ({ label: 'm', totalCents: 1 })),
      }),
    ).toThrow(InvalidClosingError);
    expect(() => validateClosingInput({ ...input, recounts: -1 })).toThrow(InvalidClosingError);
    expect(() => validateClosingInput({ ...input, closedBy: '' })).toThrow(
      InvalidOperatorNameError,
    );
  });
});

describe('openingConflicts', () => {
  it('lists the openings whose float disagrees with the day', () => {
    const openings = [
      {
        terminalId: 'a',
        terminalCode: 'A',
        openedBy: 'Maria',
        openedAt: T0,
        openingFloatCents: 5000,
      },
      {
        terminalId: 'b',
        terminalCode: 'B',
        openedBy: 'Ana',
        openedAt: T0,
        openingFloatCents: 3000,
      },
    ];
    expect(openingConflicts({ openingFloatCents: 5000 }, openings)).toEqual([openings[1]]);
    expect(openingConflicts({ openingFloatCents: 5000 }, [])).toEqual([]);
  });
});

describe('nextShortCode', () => {
  it('gives A, B, C... and never reuses a code', () => {
    expect(nextShortCode([])).toBe('A');
    expect(nextShortCode(['A'])).toBe('B');
    expect(nextShortCode(['A', 'C'])).toBe('D');
    expect(nextShortCode(['Z'])).toBe('AA');
    expect(nextShortCode(['AZ'])).toBe('BA');
    expect(nextShortCode(['A', 'b', '1'])).toBe('B');
  });
});

describe('validateTerminalName', () => {
  it('trims, collapses spaces and needs at least two characters', () => {
    expect(validateTerminalName('  Caixa   2 ')).toBe('Caixa 2');
    expect(() => validateTerminalName(' x ')).toThrow(InvalidClosingError);
  });
});

describe('dayAttention', () => {
  const open = (id: string) => makeDay({ id });
  const closed = (id: string) => makeDay({ id, closedAt: T0 });

  it("today's open day is the current one", () => {
    const today = open('day-2026-12-15');
    expect(dayAttention([today], 'day-2026-12-15')).toEqual({ today, forgotten: [] });
  });

  it('a day left open before today must be closed first; nothing is moved between days', () => {
    const result = dayAttention(
      [open('day-2026-12-14'), open('day-2026-12-12'), closed('day-2026-12-13')],
      'day-2026-12-15',
    );
    expect(result.today).toBeNull();
    expect(result.forgotten.map((day) => day.id)).toEqual(['day-2026-12-12', 'day-2026-12-14']);
  });

  it('a closed day is never the current one', () => {
    expect(dayAttention([closed('day-2026-12-15')], 'day-2026-12-15')).toEqual({
      today: null,
      forgotten: [],
    });
  });
});
