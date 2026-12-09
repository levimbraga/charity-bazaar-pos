// A database that stops at the n-th trip, like a Worker cut by Cloudflare
// (error 1102) in the middle of a request: either before that trip reaches the
// database, or after it ran there and the answer never came back.
import type { D1Like, D1Result, D1Statement, Row } from '../src/d1';

export class CutError extends Error {
  constructor(trip: number) {
    super(`cut at trip ${trip}`);
    this.name = 'CutError';
  }
}

export type CutWhen = 'before' | 'after';

class CutStatement implements D1Statement {
  constructor(
    readonly inner: D1Statement,
    private readonly trip: <T>(run: () => Promise<T>) => Promise<T>,
  ) {}
  bind(...values: unknown[]): D1Statement {
    return new CutStatement(this.inner.bind(...values), this.trip);
  }
  first<T = Row>(): Promise<T | null> {
    return this.trip(() => this.inner.first<T>());
  }
  all<T = Row>(): Promise<D1Result<T>> {
    return this.trip(() => this.inner.all<T>());
  }
  run<T = Row>(): Promise<D1Result<T>> {
    return this.trip(() => this.inner.run<T>());
  }
}

export interface CutDb extends D1Like {
  /** Trips made so far. */
  readonly trips: number;
  /** True once the cut happened. */
  readonly cut: boolean;
}

/** `at` = 0 never cuts (counts the trips of a whole request). */
export function cutDb(db: D1Like, at: number, when: CutWhen): CutDb {
  let trips = 0;
  let cut = false;
  const trip = async <T>(run: () => Promise<T>): Promise<T> => {
    if (cut) throw new CutError(trips);
    trips += 1;
    if (trips === at && when === 'before') {
      cut = true;
      throw new CutError(trips);
    }
    const result = await run();
    if (trips === at && when === 'after') {
      cut = true;
      throw new CutError(trips);
    }
    return result;
  };
  return {
    get trips() {
      return trips;
    },
    get cut() {
      return cut;
    },
    prepare: (sql) => new CutStatement(db.prepare(sql), trip),
    batch: <T = Row>(statements: D1Statement[]) =>
      trip(() => db.batch<T>(statements.map((statement) => (statement as CutStatement).inner))),
  };
}
