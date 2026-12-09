// The same API suites over node:sqlite: proves that the adapter used by the
// terminals' property test behaves like D1 for everything the server does.
import { describe, expect, it } from 'vitest';
import { resetDatabase } from '../src/routes/testing';
import { adminSuite } from '../test/suite-admin';
import { cutSuite } from '../test/suite-cut';
import { syncSuite } from '../test/suite-sync';
import { createSqliteD1 } from './sqliteD1';

const db = createSqliteD1();

describe('Node + node:sqlite', () => {
  syncSuite(() => db);
  adminSuite(() => db);
  cutSuite(() => db);

  it('a batch is a transaction: a failing statement undoes the others', async () => {
    await resetDatabase(db);
    await expect(
      db.batch([
        db.prepare("UPDATE meta SET value = 99 WHERE key = 'seq'"),
        db.prepare('INSERT INTO price_tiers (id) VALUES (?1)').bind('broken'),
      ]),
    ).rejects.toThrow();
    const seq = await db
      .prepare("SELECT value FROM meta WHERE key = 'seq'")
      .first<{ value: number }>();
    expect(seq?.value).toBe(1);
    expect(() => db.prepare('SELECT ?1 AS x').bind(undefined)).toThrow(/undefined/);
    expect(await db.prepare('SELECT ?1 AS yes, ?2 AS no').bind(true, false).first()).toEqual({
      yes: 1,
      no: 0,
    });
  });
});
