import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestApp } from './helpers.js';

let app;
before(async () => {
  app = await startTestApp();
});
after(() => app.close());

test('GET /api/health reports ok after a database round trip', async () => {
  const res = await fetch(`${app.baseUrl}/api/health`);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true });
});
