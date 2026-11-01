import { createPool, DEFAULT_DATABASE_URL } from './db.js';
import { createApp, startServer } from './app.js';
import { createAdaptersFromEnv } from './adapters/index.js';
import { fromRoot, loadRootEnv } from './env.js';

loadRootEnv();

const db = createPool(process.env.DATABASE_URL ?? DEFAULT_DATABASE_URL);
const { embedder, llm } = createAdaptersFromEnv();
const app = createApp({
  db,
  embedder,
  llm,
  storageDir: fromRoot(process.env.STORAGE_DIR ?? 'storage'),
});
const { port } = await startServer(app, Number(process.env.PORT ?? 3001));
console.log(`MindVault server listening on http://localhost:${port}`);
