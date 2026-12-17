// The free plan of D1 stops answering for the rest of the day once the account
// writes 100,000 rows (staging and production together). The server must say so
// with a code the terminals know, so they keep selling and say it calmly.
import { describe, expect, it } from 'vitest';
import { isDailyLimitError } from '../src/app';
import type { D1Like, D1Statement } from '../src/d1';
import { makeApi, openOp } from '../test/harness';
import { createSqliteD1 } from './sqliteD1';

/** A database that, from a moment on, refuses everything like D1 over the limit. */
function limited(db: D1Like, isOver: () => boolean): D1Like {
  const refuse = () => {
    throw new Error(
      'D1_ERROR: Exceeded maximum daily rows written. Your limit resets at 00:00 UTC.',
    );
  };
  const inner = new WeakMap<D1Statement, D1Statement>();
  const wrap = (statement: D1Statement): D1Statement => {
    const wrapped: D1Statement = {
      bind: (...values) => wrap(statement.bind(...values)),
      first: () => (isOver() ? refuse() : statement.first()),
      all: () => (isOver() ? refuse() : statement.all()),
      run: () => (isOver() ? refuse() : statement.run()),
    };
    inner.set(wrapped, statement);
    return wrapped;
  };
  return {
    prepare: (sql) => wrap(db.prepare(sql)),
    batch: (statements) =>
      isOver() ? refuse() : db.batch(statements.map((statement) => inner.get(statement)!)),
  };
}

describe('daily limit of D1', () => {
  it('recognises the refusal and nothing else', () => {
    expect(isDailyLimitError(new Error('D1_ERROR: Exceeded maximum daily rows written'))).toBe(
      true,
    );
    expect(isDailyLimitError(new Error('Your account has exceeded its daily limits'))).toBe(true);
    expect(isDailyLimitError(new Error('D1_ERROR: no such table: sales'))).toBe(false);
    expect(isDailyLimitError(new Error('UNIQUE constraint failed: terminals.short_code'))).toBe(
      false,
    );
    expect(isDailyLimitError('a string')).toBe(false);
  });

  it('answers 503 daily_limit to the terminals, and works again the next day', async () => {
    let over = false;
    const api = makeApi(limited(createSqliteD1(), () => over));
    await api.reset();
    const { token } = await api.pair('Caixa 1');
    over = true;
    for (const answer of [await api.push(token, [openOp()]), await api.pull(token)]) {
      expect(answer.status).toBe(503);
      expect(answer.body).toEqual({ error: 'daily_limit' });
    }
    over = false;
    expect((await api.push(token, [openOp()])).status).toBe(200);
  });
});
