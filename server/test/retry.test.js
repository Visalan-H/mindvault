import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTestApp, waitForDone } from './helpers.js';
import { createFakeLlm } from './fakes/llm.js';

const NOTE = 'Quarterly planning notes about the garden shed roof repair.';
const opts = { pollIntervalMs: 20, backoffBaseMs: 20, staleLockMs: 200 };

const capture = async (app, note = NOTE) =>
  (
    await fetch(`${app.baseUrl}/api/capture`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ note }),
    })
  ).json();
const retry = (app, id) => fetch(`${app.baseUrl}/api/items/${id}/retry`, { method: 'POST' });
const statuses = (item) => item.attempts.map((a) => a.status);

async function cleanChunkCount() {
  const clean = await startTestApp({ workerOptions: opts });
  try {
    const { id } = await capture(clean);
    return (await waitForDone(clean.baseUrl, id)).chunk_count;
  } finally {
    await clean.close();
  }
}

test('one failure retries automatically and leaves a single set of chunks', async () => {
  const expected = await cleanChunkCount();
  const app = await startTestApp({ llm: createFakeLlm({ failTimes: 1 }), workerOptions: opts });
  try {
    const { id } = await capture(app);
    const item = await waitForDone(app.baseUrl, id);
    assert.deepEqual(statuses(item), ['failed', 'done']);
    assert.deepEqual(item.attempts.map((a) => a.attempt_number), [1, 2]);
    assert.match(item.attempts[0].error, /Fake LLM failure/);
    assert.equal(item.status, 'done');
    assert.equal(item.chunk_count, expected);
  } finally {
    await app.close();
  }
});

test('three failures stop retrying and keep every error; manual retry then succeeds', async () => {
  const expected = await cleanChunkCount();
  const app = await startTestApp({ llm: createFakeLlm({ failTimes: 3 }), workerOptions: opts });
  try {
    const { id } = await capture(app);
    const item = await waitForDone(app.baseUrl, id);
    assert.deepEqual(statuses(item), ['failed', 'failed', 'failed']);
    assert.ok(item.attempts.every((a) => /Fake LLM failure/.test(a.error)));
    assert.equal(item.status, 'failed');
    assert.equal(item.chunk_count, 0);

    await new Promise((r) => setTimeout(r, 150));
    assert.equal((await (await fetch(`${app.baseUrl}/api/items/${id}`)).json()).attempts.length, 3);

    const res = await retry(app, id);
    assert.equal(res.status, 202);
    const after = await waitForDone(app.baseUrl, id);
    assert.deepEqual(statuses(after), ['failed', 'failed', 'failed', 'done']);
    assert.equal(after.attempts[3].attempt_number, 4);
    assert.equal(after.chunk_count, expected);
  } finally {
    await app.close();
  }
});

test('failures beyond the limit are shown as failed with their errors', async () => {
  const app = await startTestApp({ llm: createFakeLlm({ failTimes: 5 }), workerOptions: opts });
  try {
    const { id } = await capture(app);
    const item = await waitForDone(app.baseUrl, id);
    assert.equal(item.attempts.length, 3);
    assert.equal(item.status, 'failed');
    assert.ok(item.attempts.every((a) => a.error));
  } finally {
    await app.close();
  }
});

test('retrying a done item does not duplicate chunks', async () => {
  const app = await startTestApp({ workerOptions: opts });
  try {
    const { id } = await capture(app);
    const first = await waitForDone(app.baseUrl, id);
    assert.equal((await retry(app, id)).status, 202);
    // Wait for the second attempt to finish.
    let item;
    for (let i = 0; i < 100; i++) {
      item = await (await fetch(`${app.baseUrl}/api/items/${id}`)).json();
      if (item.attempts.length === 2 && item.attempts[1].status === 'done') break;
      await new Promise((r) => setTimeout(r, 50));
    }
    assert.deepEqual(statuses(item), ['done', 'done']);
    assert.equal(item.chunk_count, first.chunk_count);
  } finally {
    await app.close();
  }
});

test('retry rejects unknown ids and items already queued', async () => {
  const app = await startTestApp({ workerOptions: { ...opts, backoffBaseMs: 60000 }, llm: createFakeLlm({ failTimes: 1 }) });
  try {
    assert.equal((await retry(app, 999999)).status, 404);
    assert.equal((await retry(app, 'abc')).status, 400);
    const { id } = await capture(app);
    // First attempt fails, a backed-off attempt sits in the queue.
    for (let i = 0; i < 100; i++) {
      const item = await (await fetch(`${app.baseUrl}/api/items/${id}`)).json();
      if (item.attempts.length === 2) break;
      await new Promise((r) => setTimeout(r, 30));
    }
    assert.equal((await retry(app, id)).status, 409);
  } finally {
    await app.close();
  }
});

test('an attempt left running past the stale lock is reclaimed and finishes', async () => {
  const app = await startTestApp({ workerOptions: opts });
  try {
    const { id } = await capture(app);
    await waitForDone(app.baseUrl, id);
    // Setup only: simulate a worker that crashed mid-attempt.
    await app.db.query(
      `INSERT INTO processing_attempts (source_id, attempt_number, status, locked_at, started_at)
       VALUES ($1, 2, 'running', now() - interval '1 hour', now() - interval '1 hour')`,
      [id],
    );
    let item;
    for (let i = 0; i < 100; i++) {
      item = await (await fetch(`${app.baseUrl}/api/items/${id}`)).json();
      if (item.attempts[1]?.status === 'done') break;
      await new Promise((r) => setTimeout(r, 50));
    }
    assert.deepEqual(statuses(item), ['done', 'done']);
    assert.equal(item.attempts.length, 2);
  } finally {
    await app.close();
  }
});
