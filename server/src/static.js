import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';

export const DEFAULT_WEB_DIST = fileURLToPath(new URL('../../web/dist', import.meta.url));

// Serves the built web app with an SPA fallback for non-API GETs. No-op when the build is absent.
export function serveWeb(app, webDist = DEFAULT_WEB_DIST) {
  if (!existsSync(path.join(webDist, 'index.html'))) return;
  app.use(express.static(webDist));
  app.get(/^\/(?!api(\/|$)).*/, (req, res) => {
    res.sendFile('index.html', { root: webDist });
  });
}
