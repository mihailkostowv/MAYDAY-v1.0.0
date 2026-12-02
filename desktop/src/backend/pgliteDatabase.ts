import type { PGliteInterface, Transaction } from '@electric-sql/pglite';
import type { Database, QueryResult } from '@mayday/server/embedded';

type Executor = Pick<PGliteInterface | Transaction, 'query' | 'exec'>;

function wrap(executor: Executor, transaction: Database['transaction'], close: Database['close']): Database {
  return {
    async query<T>(text: string, params?: unknown[]): Promise<QueryResult<T>> {
      if (!params || params.length === 0) {
        const results = await executor.exec(text);
        const last = results.at(-1);
        return { rows: (last?.rows ?? []) as T[], rowCount: last?.affectedRows ?? last?.rows.length ?? 0 };
      }
      const result = await executor.query<T>(text, params);
      return { rows: result.rows, rowCount: result.affectedRows ?? result.rows.length };
    },
    transaction,
    close,
  };
}

/**
 * Adapts an embedded PGlite instance to the server's {@link Database} contract. PGlite
 * runs PostgreSQL with PostGIS compiled to WebAssembly, so the desktop app executes the
 * exact SQL and migrations used by the hosted deployment.
 */
export function createPgliteDatabase(pg: PGliteInterface): Database {
  const root: Database = wrap(
    pg,
    (fn) =>
      pg.transaction(async (tx) => {
        const scoped: Database = wrap(
          tx,
          (inner) => inner(scoped),
          async () => undefined,
        );
        return fn(scoped);
      }),
    () => pg.close(),
  );
  return root;
}
