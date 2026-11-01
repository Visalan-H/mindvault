import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { createApp, startServer } from '../src/app.js';
import { migrate } from '../src/migrate.js';
import { createPool, DEFAULT_DATABASE_URL } from '../src/db.js';
import { createFakeEmbedder } from './fakes/embedder.js';
import { createFakeLlm } from './fakes/llm.js';

const adminUrl = process.env.DATABASE_URL ?? DEFAULT_DATABASE_URL;

function urlForDatabase(name) {
  const url = new URL(adminUrl);
  url.pathname = `/${name}`;
  return url.toString();
}

// Creates a uniquely named database, migrates it, and returns a pool plus a cleanup that drops it.
export async function createTestDb() {
  const name = `mindvault_test_${randomBytes(6).toString('hex')}`;
  const admin = new pg.Client({ connectionString: adminUrl });
  await admin.connect();
  try {
    await admin.query(`CREATE DATABASE ${name}`);
  } finally {
    await admin.end();
  }
  const pool = createPool(urlForDatabase(name));
  await migrate(pool);
  return {
    pool,
    async cleanup() {
      await pool.end();
      const client = new pg.Client({ connectionString: adminUrl });
      await client.connect();
      try {
        await client.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
      } finally {
        await client.end();
      }
    },
  };
}

// Starts the app with fakes on a random port against a fresh database and temp storage dir.
export async function startTestApp({ embedder, llm, workerOptions } = {}) {
  const testDb = await createTestDb();
  const storageDir = await mkdtemp(path.join(tmpdir(), 'mindvault-test-'));
  const embedderImpl = embedder ?? createFakeEmbedder();
  const llmImpl = llm ?? createFakeLlm();
  const app = createApp({
    db: testDb.pool,
    embedder: embedderImpl,
    llm: llmImpl,
    storageDir,
    workerOptions,
  });
  const server = await startServer(app, 0);
  return {
    baseUrl: `http://127.0.0.1:${server.port}`,
    embedder: embedderImpl,
    llm: llmImpl,
    storageDir,
    db: testDb.pool, // for test setup only, e.g. simulating a crashed worker
    async close() {
      await server.close();
      await testDb.cleanup();
      await rm(storageDir, { recursive: true, force: true });
    },
  };
}

// Polls GET /api/items/:id until the latest attempt is done or failed.
export async function waitForDone(baseUrl, id, { timeoutMs = 15000, intervalMs = 100 } = {}) {
  const deadline = Date.now() + timeoutMs;
  let last;
  while (Date.now() < deadline) {
    const res = await fetch(`${baseUrl}/api/items/${id}`);
    if (res.ok) {
      last = await res.json();
      const attempts = last.attempts ?? [];
      const latest = attempts[attempts.length - 1] ?? last.status;
      const status = typeof latest === 'string' ? latest : latest?.status;
      if (status === 'done' || status === 'failed') return last;
    }
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  throw new Error(`Item ${id} did not reach done or failed within ${timeoutMs}ms`);
}
