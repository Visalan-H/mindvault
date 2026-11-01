import express from 'express';

export function createApp({ db, embedder, llm, storageDir, workerOptions = {} }) {
  const app = express();
  app.locals.deps = { db, embedder, llm, storageDir, workerOptions };

  app.get('/api/health', async (req, res, next) => {
    try {
      await db.query('SELECT 1');
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  app.use((err, req, res, next) => {
    console.error(err);
    res.status(500).json({ error: err.message });
  });

  return app;
}

// Listens and returns a handle; the worker will be started and stopped here later.
export function startServer(app, port = 0) {
  return new Promise((resolve, reject) => {
    const server = app.listen(port, () => {
      resolve({
        port: server.address().port,
        close: () =>
          new Promise((res, rej) => {
            server.close((err) => (err ? rej(err) : res()));
            server.closeAllConnections();
          }),
      });
    });
    server.once('error', reject);
  });
}
