import pg from 'pg';

export const DEFAULT_DATABASE_URL = 'postgres://postgres:postgres@localhost:5432/mindvault';

export function createPool(connectionString = DEFAULT_DATABASE_URL) {
  return new pg.Pool({ connectionString });
}
