export interface QueryResult<T> {
  rows: T[];
  rowCount: number | null;
}

/**
 * Minimal database contract shared by the PostgreSQL pool used by the server and the
 * embedded PGlite engine used by the desktop app. Every repository depends on this
 * interface only, so both engines run the same SQL.
 */
export interface Database {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<QueryResult<T>>;
  transaction<T>(fn: (tx: Database) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}
