import { describe, expect, it } from 'vitest';
import { ApiError, NetworkError } from '../sync/api';
import {
  GENERIC_FAILURE,
  NO_INTERNET,
  adminErrorMessage,
  changeText,
  dayState,
  differenceText,
  loginErrorMessage,
  salesAndPieces,
} from './adminText';

const nbsp = (text: string) => text.replaceAll('\u00a0', ' ');

describe('what the panel says when a request fails', () => {
  it('tells no internet from a refusal of the server', () => {
    expect(adminErrorMessage(new NetworkError('offline'))).toBe(NO_INTERNET);
    expect(adminErrorMessage(new ApiError(500, 'internal', null))).toBe(GENERIC_FAILURE);
    expect(adminErrorMessage(new Error('anything'))).toBe(GENERIC_FAILURE);
  });

  it('explains the refusals a person can do something about', () => {
    expect(adminErrorMessage(new ApiError(401, 'unauthorized', null))).toMatch(/venceu/);
    expect(adminErrorMessage(new ApiError(400, 'invalid', null))).toMatch(/não foi aceito/);
    expect(adminErrorMessage(new ApiError(409, 'already_closed', null))).toBe(
      'Este dia já foi fechado.',
    );
    expect(adminErrorMessage(new ApiError(404, 'unknown_day', null))).toBe('Este dia não existe.');
    expect(adminErrorMessage(new ApiError(400, 'count_required', null))).toMatch(/contar/);
  });

  it('never shows a technical word', () => {
    for (const code of ['unauthorized', 'invalid', 'internal', 'too_many_attempts', 'whatever']) {
      const text = `${adminErrorMessage(new ApiError(400, code, null))} ${loginErrorMessage(new ApiError(400, code, null))}`;
      expect(text).not.toMatch(/token|sync|servidor|cookie|sess[aã]o|API|\b\d{3}\b/i);
    }
  });
});

describe('what the login screen says', () => {
  const wrong = (attemptsLeft: number) => new ApiError(401, 'wrong_password', { attemptsLeft });

  it('only counts the tries when few are left', () => {
    expect(loginErrorMessage(wrong(4))).toBe('Senha errada. Confira e tente de novo.');
    expect(loginErrorMessage(wrong(2))).toBe(
      'Senha errada. Restam 2 tentativas antes de uma espera de 1 hora.',
    );
    expect(loginErrorMessage(wrong(1))).toBe(
      'Senha errada. Resta 1 tentativa antes de uma espera de 1 hora.',
    );
    expect(loginErrorMessage(wrong(0))).toMatch(/esperar 1 hora/);
  });

  it('explains the wait and the password that was never created', () => {
    expect(loginErrorMessage(new ApiError(429, 'too_many_attempts', { waitMinutes: 42 }))).toMatch(
      /Espere 42 minutos/,
    );
    expect(loginErrorMessage(new ApiError(503, 'admin_not_configured', null))).toMatch(
      /ainda não foi criada/,
    );
    expect(loginErrorMessage(new NetworkError('offline'))).toBe(NO_INTERNET);
  });
});

describe('small texts', () => {
  it('names the state of a day', () => {
    expect(dayState({ closedAt: null, forcedClose: false })).toBe('open');
    expect(dayState({ closedAt: '2026-12-15T21:00:00.000Z', forcedClose: false })).toBe('closed');
    expect(dayState({ closedAt: '2026-12-15T21:00:00.000Z', forcedClose: true })).toBe('forced');
  });

  it('says the cash difference in words', () => {
    expect(differenceText(null)).toBe('—');
    expect(differenceText(0)).toBe('confere');
    expect(nbsp(differenceText(250))).toBe('sobrou R$ 2,50');
    expect(nbsp(differenceText(-500))).toBe('faltou R$ 5,00');
  });

  it('compares with the previous month', () => {
    expect(changeText(null)).toBe('sem mês anterior para comparar');
    expect(changeText(0)).toBe('igual ao mês anterior');
    expect(changeText(12.5)).toBe('12,5% a mais que no mês anterior');
    expect(changeText(-3)).toBe('3,0% a menos que no mês anterior');
  });

  it('counts sales and pieces with the right plural', () => {
    expect(salesAndPieces({ salesCount: 1, itemsCount: 1 })).toBe('1 venda · 1 peça');
    expect(salesAndPieces({ salesCount: 4, itemsCount: 9 })).toBe('4 vendas · 9 peças');
  });
});
