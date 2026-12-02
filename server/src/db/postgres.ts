import pg from 'pg';
import type { Database, QueryResult } from './database';

pg.types.setTypeParser(pg.types.builtins.INT8, (value) => Number.parseInt(value, 10));
pg.types.setTypeParser(pg.types.builtins.NUMERIC, (value) => Number.parseFloat(value));
pg.types.setTypeParser(pg.types.builtins.DATE, (value) => value);

type Client = pg.Pool | pg.PoolClient;

function wrap(client: Client, transaction: Database['transaction'], close: Database['close']): Database {
  return {
    query: async <T>(text: string, params?: unknown[]): Promise<QueryResult<T>> => {
      const result = await client.query(text, params as unknown[] | undefined);
      return { rows: result.rows as T[], rowCount: result.rowCount };
    },
    transaction,
    close,
  };
}

export function createPostgresDatabase(connectionString: string, max = 10): Database {
  const pool = new pg.Pool({ connectionString, max, idleTimeoutMillis: 30_000, application_name: 'mayday' });

  const transaction: Database['transaction'] = async (fn) => {
    const client = await pool.connect();
    const nested: Database['transaction'] = (inner) => inner(tx);
    const tx = wrap(client, nested, async () => undefined);
    try {
      await client.query('BEGIN');
      const result = await fn(tx);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  };

  return wrap(pool, transaction, () => pool.end());
}
