import pg from 'pg';

export const DEFAULT_DATABASE_URL = 'postgres://postgres:postgres@localhost:5432/mindvault';

// Ids are bigint identities; they stay far below 2^53, so return them as JSON numbers.
pg.types.setTypeParser(pg.types.builtins.INT8, (value) => Number(value));

// pg emits 'error' on the pool when an idle client dies, for example when Postgres
// restarts. With no listener Node treats it as unhandled and the process exits. The
// pool already drops the dead client and opens a new one on the next query.
export function createPool(connectionString = DEFAULT_DATABASE_URL) {
  const pool = new pg.Pool({ connectionString });
  pool.on('error', (err) => console.error(`Idle database connection lost: ${err.message}`));
  return pool;
}
