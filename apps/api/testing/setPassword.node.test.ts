// The setup script and the server must agree on the password format.
import { ADMIN_PASSWORD_MAX, ADMIN_PASSWORD_MIN } from '@caixa/domain/schemas';
import { describe, expect, it } from 'vitest';
import {
  ITERATIONS,
  MAX_LENGTH,
  MIN_LENGTH,
  hashAdminPassword,
  parseArgs,
  passwordProblem,
  passwordSql,
} from '../scripts/set-admin-password.mjs';
import { PBKDF2_ITERATIONS, verifyPassword } from '../src/crypto';
import { ADMIN_PASSWORD, makeApi } from '../test/harness';
import { createSqliteD1 } from './sqliteD1';

describe('set-admin-password script', () => {
  it('makes a hash the server verifies', async () => {
    const hash: string = hashAdminPassword('senha do painel 123');
    expect(ITERATIONS).toBe(PBKDF2_ITERATIONS);
    expect(await verifyPassword('senha do painel 123', hash)).toBe(true);
    expect(await verifyPassword('senha do painel 124', hash)).toBe(false);
    expect(hashAdminPassword('senha do painel 123')).not.toBe(hash);
  });

  it('uses the same length limits as the panel', () => {
    expect([MIN_LENGTH, MAX_LENGTH]).toEqual([ADMIN_PASSWORD_MIN, ADMIN_PASSWORD_MAX]);
    expect(passwordProblem('curta')).toContain('pelo menos 10');
    expect(passwordProblem('x'.repeat(201))).toContain('no máximo 200');
    expect(passwordProblem('dez-letras')).toBeNull();
  });

  it('its SQL sets the password, logs everyone out and leaves a trace', async () => {
    const db = createSqliteD1();
    const api = makeApi(db);
    await api.reset();
    const old = await api.login();
    db.raw.exec(passwordSql(hashAdminPassword('uma senha novinha'), '2026-12-15T12:00:00.000Z'));
    expect((await api.call('GET', '/api/admin/me', { cookie: old })).status).toBe(401);
    const login = (password: string) =>
      api.call('POST', '/api/admin/login', { body: { password } });
    expect((await login(ADMIN_PASSWORD)).status).toBe(401);
    expect((await login('uma senha novinha')).status).toBe(200);
    const log = db.raw
      .prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'admin.password_set_by_script'")
      .get();
    expect(log).toEqual({ n: 1 });
    // anything that is not exactly a hash is refused before reaching the SQL
    expect(() => passwordSql("x' OR '1'='1")).toThrow();
  });

  it('only accepts the known environments', () => {
    expect(parseArgs([])).toEqual({ env: null });
    expect(parseArgs(['--env', 'staging'])).toEqual({ env: 'staging' });
    expect(parseArgs(['--env', 'production'])).toEqual({ env: 'production' });
    expect(() => parseArgs(['--env', 'prod'])).toThrow();
    expect(() => parseArgs(['--env'])).toThrow();
  });
});
