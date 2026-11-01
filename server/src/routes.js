import express from 'express';
import { CaptureError, readCaptureInput, saveCapture } from './capture.js';
import { deleteItem, getItem, getOriginal, getRelated, listItems } from './items.js';
import { search, SEARCH_MODES } from './search.js';
import { queueRetry } from './processing.js';
import { resolveStored } from './storage.js';

const summarise = (source, status) => ({ id: source.id, kind: source.kind, status });

export function createRouter({ db, embedder, storageDir }) {
  const router = express.Router();

  router.post('/capture', async (req, res, next) => {
    try {
      const input = await readCaptureInput(req);
      const { source, duplicate } = await saveCapture(db, storageDir, input);
      if (duplicate) {
        const item = await getItem(db, source.id);
        return res.status(200).json({ ...summarise(source, item.status), duplicate: true });
      }
      res.status(201).json({ ...summarise(source, 'queued'), duplicate: false });
    } catch (err) {
      next(err);
    }
  });

  router.get('/items', async (req, res, next) => {
    try {
      const limit = req.query.limit === undefined ? 50 : Number(req.query.limit);
      if (!Number.isInteger(limit) || limit < 1 || limit > 1000) {
        return res.status(400).json({ error: 'limit must be an integer from 1 to 1000' });
      }
      res.json(await listItems(db, limit));
    } catch (err) {
      next(err);
    }
  });

  router.get('/items/:id', async (req, res, next) => {
    try {
      if (!/^\d+$/.test(req.params.id)) return res.status(400).json({ error: 'Invalid id' });
      const item = await getItem(db, req.params.id);
      if (!item) return res.status(404).json({ error: 'Item not found' });
      res.json(item);
    } catch (err) {
      next(err);
    }
  });

  router.get('/items/:id/related', async (req, res, next) => {
    try {
      if (!/^\d+$/.test(req.params.id)) return res.status(400).json({ error: 'Invalid id' });
      const related = await getRelated(db, req.params.id);
      if (!related) return res.status(404).json({ error: 'Item not found' });
      res.json(related);
    } catch (err) {
      next(err);
    }
  });

  router.delete('/items/:id', async (req, res, next) => {
    try {
      if (!/^\d+$/.test(req.params.id)) return res.status(400).json({ error: 'Invalid id' });
      if (!(await deleteItem(db, storageDir, req.params.id))) return res.status(404).json({ error: 'Item not found' });
      res.status(204).end();
    } catch (err) {
      next(err);
    }
  });

  router.get('/search', async (req, res, next) => {
    try {
      const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
      if (!q) return res.status(400).json({ error: 'Query q is required' });
      const mode = req.query.mode ?? 'hybrid';
      if (!SEARCH_MODES.includes(mode)) return res.status(400).json({ error: `Unknown mode: ${mode}` });
      res.json(await search(db, embedder, q, mode));
    } catch (err) {
      next(err);
    }
  });

  router.post('/items/:id/retry', async (req, res, next) => {
    try {
      if (!/^\d+$/.test(req.params.id)) return res.status(400).json({ error: 'Invalid id' });
      const result = await queueRetry(db, req.params.id);
      if (!result) return res.status(404).json({ error: 'Item not found' });
      if (result.conflict) return res.status(409).json({ error: 'Already queued or running' });
      res.status(202).json({ id: Number(req.params.id), status: 'queued', attempt_number: result.attempt_number });
    } catch (err) {
      next(err);
    }
  });

  router.get('/items/:id/original', async (req, res, next) => {
    try {
      if (!/^\d+$/.test(req.params.id)) return res.status(400).json({ error: 'Invalid id' });
      const original = await getOriginal(db, req.params.id);
      if (!original) return res.status(404).json({ error: 'No original stored for this item' });
      res.type(original.mime_type ?? 'application/octet-stream');
      res.setHeader(
        'Content-Disposition',
        `inline; filename*=UTF-8''${encodeURIComponent(original.original_name ?? 'original')}`,
      );
      res.sendFile(resolveStored(storageDir, original.storage_path), (err) => err && next(err));
    } catch (err) {
      next(err);
    }
  });

  router.use((err, req, res, next) => {
    if (err instanceof CaptureError) return res.status(err.status).json({ error: err.message });
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON' });
    next(err);
  });

  return router;
}
