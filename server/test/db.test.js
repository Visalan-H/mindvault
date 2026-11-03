import { test } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { createTestDb } from './helpers.js';
import { DEFAULT_DATABASE_URL } from '../src/db.js';

// A database restart kills idle pooled connections. Without an 'error' listener on the
// pool, pg re-emits that as an unhandled event and the whole server process exits.
test('the pool survives its idle connections being terminated', async () => {
  const { pool, cleanup } = await createTestDb();
  try {
    const { rows } = await pool.query('SELECT pg_backend_pid() AS pid');
    const admin = new pg.Client({ connectionString: process.env.DATABASE_URL ?? DEFAULT_DATABASE_URL });
    await admin.connect();
    try {
      await admin.query('SELECT pg_terminate_backend($1)', [rows[0].pid]);
    } finally {
      await admin.end();
    }
    await new Promise((r) => setTimeout(r, 200));
    assert.equal((await pool.query('SELECT 1 AS ok')).rows[0].ok, 1);
  } finally {
    await cleanup();
  }
});
