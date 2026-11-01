import { createPool, DEFAULT_DATABASE_URL } from './db.js';
import { createApp, startServer } from './app.js';
import { createAdaptersFromEnv } from './adapters/index.js';

try {
  process.loadEnvFile('../.env'); // npm runs workspace scripts from server/
} catch {
  // no .env file; fall back to the process environment
}

const db = createPool(process.env.DATABASE_URL ?? DEFAULT_DATABASE_URL);
const { embedder, llm } = createAdaptersFromEnv();
const app = createApp({
  db,
  embedder,
  llm,
  storageDir: process.env.STORAGE_DIR ?? './storage',
});
const { port } = await startServer(app, Number(process.env.PORT ?? 3001));
console.log(`MindVault server listening on http://localhost:${port}`);
