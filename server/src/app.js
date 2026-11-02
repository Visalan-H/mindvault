import express from 'express';
import { createRouter } from './routes.js';
import { createWorker } from './worker.js';
import { serveWeb } from './static.js';

export function createApp({ db, embedder, llm, storageDir, workerOptions = {} }) {
  const app = express();
  app.locals.deps = { db, embedder, llm, storageDir, workerOptions };
  app.locals.worker = createWorker({ db, embedder, llm, storageDir }, workerOptions);
  app.use(express.json({ limit: '5mb' }));

  app.get('/api/health', async (req, res, next) => {
    try {
      await db.query('SELECT 1');
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  app.use('/api', createRouter({ db, embedder, storageDir }));

  serveWeb(app);

  app.use((err, req, res, next) => {
    // Body-parser and similar errors carry a 4xx status; anything else is ours.
    const status = err.status >= 400 && err.status < 500 ? err.status : 500;
    if (status === 500) console.error(err);
    res.status(status).json({ error: err.message });
  });

  return app;
}

// Listens on loopback only, since the API has no auth. Starts the worker and returns a handle
// whose close() stops both.
export function startServer(app, port = 0) {
  return new Promise((resolve, reject) => {
    const server = app.listen(port, '127.0.0.1', () => {
      app.locals.worker.start();
      resolve({
        port: server.address().port,
        close: async () => {
          await app.locals.worker.stop();
          await new Promise((res, rej) => {
            server.close((err) => (err ? rej(err) : res()));
            server.closeAllConnections();
          });
        },
      });
    });
    server.once('error', reject);
  });
}
