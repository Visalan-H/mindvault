import pg from 'pg';

export const DEFAULT_DATABASE_URL = 'postgres://postgres:postgres@localhost:5432/mindvault';

// Ids are bigint identities; they stay far below 2^53, so return them as JSON numbers.
pg.types.setTypeParser(pg.types.builtins.INT8, (value) => Number(value));

export function createPool(connectionString = DEFAULT_DATABASE_URL) {
  return new pg.Pool({ connectionString });
}
