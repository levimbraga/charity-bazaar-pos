// The part of the D1 API this server uses. Declared here (instead of using
// the global D1Database type) so the same code runs on Cloudflare D1 and, in
// tests, over node:sqlite (testing/sqliteD1.ts).

export type Row = Record<string, unknown>;

export interface D1Result<T = Row> {
  results: T[];
  success: boolean;
  meta: { changes: number; last_row_id: number };
}

export interface D1Statement {
  bind(...values: unknown[]): D1Statement;
  first<T = Row>(): Promise<T | null>;
  all<T = Row>(): Promise<D1Result<T>>;
  run<T = Row>(): Promise<D1Result<T>>;
}

export interface D1Like {
  prepare(sql: string): D1Statement;
  /** All statements in one transaction: either every one is applied or none. */
  batch<T = Row>(statements: D1Statement[]): Promise<D1Result<T>[]>;
}

/** Last sequence number handed out; rows written in the same batch share it. */
export const SEQ = "(SELECT value FROM meta WHERE key = 'seq')";

export function bumpSeq(db: D1Like): D1Statement {
  return db.prepare("UPDATE meta SET value = value + 1 WHERE key = 'seq'");
}

/** After bumpSeq, in the same batch: marks that tiers, terminals or settings changed. */
export function bumpConfigSeq(db: D1Like): D1Statement {
  return db.prepare(`UPDATE meta SET value = ${SEQ} WHERE key = 'config_seq'`);
}

export function rowsOf<T>(result: D1Result | undefined): T[] {
  return (result?.results ?? []) as unknown as T[];
}

export function auditStatement(
  db: D1Like,
  at: string,
  actor: string,
  action: string,
  detail: Record<string, unknown> = {},
): D1Statement {
  return db
    .prepare('INSERT INTO audit_log (at, actor, action, detail) VALUES (?1, ?2, ?3, ?4)')
    .bind(at, actor, action, JSON.stringify(detail));
}
