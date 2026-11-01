import express from 'express';
import { CaptureError, readCaptureInput, saveCapture } from './capture.js';
import { getItem, listItems } from './items.js';

const summarise = (source, status) => ({ id: source.id, kind: source.kind, status });

export function createRouter({ db }) {
  const router = express.Router();

  router.post('/capture', async (req, res, next) => {
    try {
      const input = await readCaptureInput(req);
      const { source, duplicate } = await saveCapture(db, input);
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
      res.json(await listItems(db));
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

  router.use((err, req, res, next) => {
    if (err instanceof CaptureError) return res.status(400).json({ error: err.message });
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON' });
    next(err);
  });

  return router;
}
