import pg from 'pg';
import { config } from '../config.js';

// Return timestamps as UTC ISO strings, the format the API sends.
pg.types.setTypeParser(pg.types.builtins.TIMESTAMPTZ, (value) => new Date(value).toISOString());

export const pool = new pg.Pool({ connectionString: config.DATABASE_URL, max: 20 });

// An idle connection can be dropped (database restart or failover). Without a listener that error
// would crash the process; with it, the pool just opens a new connection for the next query.
pool.on('error', (error) => console.error('Idle database connection lost:', error.message));

// READ COMMITTED (the default) is enough: correctness comes from row locks and
// constraints, so we avoid SERIALIZABLE and its retry handling.
export async function withTransaction<T>(work: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
