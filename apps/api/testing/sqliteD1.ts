// A D1-shaped database over node:sqlite, in memory. It lets the real server
// code (src/app.ts) run inside Node tests - the terminals' property test in
// apps/web uses it. The same API suites run here and on the real Workers
// runtime (test/), so the two cannot drift apart unnoticed.
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import type { DatabaseSync, SQLInputValue } from 'node:sqlite';

// Asked from Node at run time instead of imported: the screen tests of the web app run
// in a simulated browser, whose bundler refuses to follow an import of `node:sqlite`.
const sqlite = process.getBuiltinModule('node:sqlite');
import type { D1Like, D1Result, D1Statement, Row } from '../src/d1';

export const MIGRATIONS_DIR = path.join(import.meta.dirname, '..', 'migrations');

function toSqlValue(value: unknown): SQLInputValue {
  if (value === undefined) throw new TypeError("D1_TYPE_ERROR: Type 'undefined' not supported");
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (value === null || typeof value === 'number' || typeof value === 'string') return value;
  throw new TypeError(`D1_TYPE_ERROR: Type '${typeof value}' not supported`);
}

class SqliteStatement implements D1Statement {
  constructor(
    private readonly db: DatabaseSync,
    private readonly sql: string,
    private readonly values: readonly SQLInputValue[] = [],
  ) {}

  bind(...values: unknown[]): D1Statement {
    return new SqliteStatement(this.db, this.sql, values.map(toSqlValue));
  }

  execute<T>(): D1Result<T> {
    const results = this.db.prepare(this.sql).all(...this.values) as T[];
    const isRead = /^\s*(SELECT|WITH)\b/i.test(this.sql);
    const changes = isRead
      ? 0
      : Number((this.db.prepare('SELECT changes() AS n').get() as { n: number }).n);
    return { results, success: true, meta: { changes, last_row_id: 0 } };
  }

  first<T = Row>(): Promise<T | null> {
    return Promise.resolve(this.execute<T>().results[0] ?? null);
  }

  all<T = Row>(): Promise<D1Result<T>> {
    return Promise.resolve(this.execute<T>());
  }

  run<T = Row>(): Promise<D1Result<T>> {
    return Promise.resolve(this.execute<T>());
  }
}

export interface SqliteD1 extends D1Like {
  /** Direct access for assertions in tests. */
  raw: DatabaseSync;
}

/** A fresh database with every migration applied, like a new D1. */
export function createSqliteD1(migrationsDir = MIGRATIONS_DIR): SqliteD1 {
  const db = new sqlite.DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON');
  for (const file of readdirSync(migrationsDir)
    .filter((name) => name.endsWith('.sql'))
    .sort()) {
    db.exec(readFileSync(path.join(migrationsDir, file), 'utf8'));
  }
  return {
    raw: db,
    prepare: (sql) => new SqliteStatement(db, sql),
    batch<T = Row>(statements: D1Statement[]): Promise<D1Result<T>[]> {
      // Like D1: one transaction, all or nothing.
      db.exec('BEGIN');
      try {
        const results = statements.map((statement) => (statement as SqliteStatement).execute<T>());
        db.exec('COMMIT');
        return Promise.resolve(results);
      } catch (error) {
        db.exec('ROLLBACK');
        return Promise.reject(error instanceof Error ? error : new Error(String(error)));
      }
    },
  };
}
