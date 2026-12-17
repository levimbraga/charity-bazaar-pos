// Counts what D1 itself reports as written (`meta.rows_written` of every query),
// which is what the free plan's 100,000 rows a day are counted in. Only the
// Workers runtime reports it (node:sqlite has no such number).
import type { D1Like, D1Result, D1Statement, Row } from '../src/d1';

type MetaWithRows = D1Result['meta'] & { rows_written?: number };

class MeteredStatement implements D1Statement {
  constructor(
    readonly inner: D1Statement,
    private readonly add: (result: D1Result<unknown>) => void,
  ) {}
  bind(...values: unknown[]): D1Statement {
    return new MeteredStatement(this.inner.bind(...values), this.add);
  }
  // `first` has no meta in D1: ask for every row and keep the first, which is the same query.
  async first<T = Row>(): Promise<T | null> {
    const result = await this.inner.all<T>();
    this.add(result as D1Result<unknown>);
    return result.results[0] ?? null;
  }
  async all<T = Row>(): Promise<D1Result<T>> {
    const result = await this.inner.all<T>();
    this.add(result as D1Result<unknown>);
    return result;
  }
  async run<T = Row>(): Promise<D1Result<T>> {
    const result = await this.inner.run<T>();
    this.add(result as D1Result<unknown>);
    return result;
  }
}

export interface MeteredDb extends D1Like {
  /** Rows written since the last `take()`, and starts counting again. */
  take(): number;
}

export function meter(db: D1Like): MeteredDb {
  let written = 0;
  const add = (result: D1Result<unknown>) => {
    const rows = (result.meta as MetaWithRows).rows_written;
    if (typeof rows !== 'number') throw new Error('This database does not report rows_written');
    written += rows;
  };
  return {
    prepare: (sql) => new MeteredStatement(db.prepare(sql), add),
    async batch<T = Row>(statements: D1Statement[]): Promise<D1Result<T>[]> {
      const results = await db.batch<T>(
        statements.map((statement) => (statement as MeteredStatement).inner),
      );
      for (const result of results) add(result as D1Result<unknown>);
      return results;
    },
    take() {
      const value = written;
      written = 0;
      return value;
    },
  };
}
