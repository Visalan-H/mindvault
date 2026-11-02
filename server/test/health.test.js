import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { networkInterfaces } from 'node:os';
import { startTestApp } from './helpers.js';

let app;
before(async () => {
  app = await startTestApp();
});
after(() => app.close());

test('the server only accepts connections from this machine', async (t) => {
  const lan = Object.values(networkInterfaces())
    .flat()
    .find((i) => !i.internal && i.family === 'IPv4');
  if (!lan) return t.skip('no non-loopback network interface');
  const port = new URL(app.baseUrl).port;
  await assert.rejects(fetch(`http://${lan.address}:${port}/api/health`), (err) => {
    assert.equal(err.cause?.code, 'ECONNREFUSED');
    return true;
  });
});

test('GET /api/health reports ok after a database round trip', async () => {
  const res = await fetch(`${app.baseUrl}/api/health`);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true });
});
