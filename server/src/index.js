import { createPool, DEFAULT_DATABASE_URL } from './db.js';
import { createApp, startServer } from './app.js';

try {
  process.loadEnvFile();
} catch {
  // no .env file; fall back to the process environment
}

const db = createPool(process.env.DATABASE_URL ?? DEFAULT_DATABASE_URL);
// Real embedder and LLM adapters arrive in later tickets.
const app = createApp({
  db,
  embedder: null,
  llm: null,
  storageDir: process.env.STORAGE_DIR ?? './storage',
});
const { port } = await startServer(app, Number(process.env.PORT ?? 3001));
console.log(`MindVault server listening on http://localhost:${port}`);
