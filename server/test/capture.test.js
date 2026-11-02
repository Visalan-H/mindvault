import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestApp, waitForDone } from './helpers.js';
import { createFakeLlm } from './fakes/llm.js';

let app;
const post = (body) =>
  fetch(`${app.baseUrl}/api/capture`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

before(async () => {
  app = await startTestApp({ workerOptions: { pollIntervalMs: 50 } });
});
after(() => app.close());

test('capturing a note responds queued and the item reaches done with detail', async () => {
  const res = await post({ note: 'Remember to renew the passport before spring.' });
  assert.equal(res.status, 201);
  const created = await res.json();
  assert.equal(created.kind, 'note');
  assert.equal(created.status, 'queued');
  assert.equal(created.duplicate, false);

  const item = await waitForDone(app.baseUrl, created.id);
  assert.equal(item.id, created.id);
  assert.equal(item.kind, 'note');
  assert.equal(item.title, 'Untitled');
  assert.equal(item.summary, 'A summary.');
  assert.deepEqual(item.tags, ['tag']);
  assert.deepEqual(item.topics, ['topic']);
  assert.equal(item.extracted_text, 'Remember to renew the passport before spring.');
  assert.equal(item.status, 'done');
  assert.equal(item.chunk_count, 1);
  assert.equal(item.attempts.length, 1);
  assert.equal(item.attempts[0].status, 'done');
  assert.equal(item.attempts[0].attempt_number, 1);
  assert.ok(item.attempts[0].finished_at);
});

test('capturing the same note twice returns the first source as a duplicate', async () => {
  const first = await (await post({ note: 'A unique note about gardening tools.' })).json();
  const res = await post({ note: 'A unique note about gardening tools.' });
  assert.equal(res.status, 200);
  const second = await res.json();
  assert.equal(second.duplicate, true);
  assert.equal(second.id, first.id);
});

test('a long note is split into several chunks', async () => {
  const note = Array.from({ length: 400 }, (_, i) => `lorem${i}`).join(' ');
  const created = await (await post({ note })).json();
  const item = await waitForDone(app.baseUrl, created.id);
  assert.equal(item.status, 'done');
  assert.ok(item.chunk_count > 3);
});

test('empty or missing notes are rejected', async () => {
  assert.equal((await post({ note: '   ' })).status, 400);
  assert.equal((await post({})).status, 400);
});

test('malformed JSON is rejected as bad input', async () => {
  const res = await fetch(`${app.baseUrl}/api/capture`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{"note": ',
  });
  assert.equal(res.status, 400);
  assert.ok((await res.json()).error);
});

test('list shows recent items first with status and title', async () => {
  const created = await (await post({ note: 'Most recent list entry about sailing.' })).json();
  await waitForDone(app.baseUrl, created.id);
  const list = await (await fetch(`${app.baseUrl}/api/items`)).json();
  assert.equal(list[0].id, created.id);
  assert.equal(list[0].kind, 'note');
  assert.equal(list[0].title, 'Untitled');
  assert.equal(list[0].status, 'done');
  assert.ok(list[0].created_at);
});

test('item lookup rejects bad and unknown ids', async () => {
  assert.equal((await fetch(`${app.baseUrl}/api/items/abc`)).status, 400);
  assert.equal((await fetch(`${app.baseUrl}/api/items/999999`)).status, 404);
});

test('ids too large for the database are rejected as bad input on every item route', async () => {
  const huge = '99999999999999999999';
  for (const [method, path] of [
    ['GET', ''],
    ['GET', '/related'],
    ['GET', '/original'],
    ['POST', '/retry'],
    ['DELETE', ''],
  ]) {
    const res = await fetch(`${app.baseUrl}/api/items/${huge}${path}`, { method });
    assert.equal(res.status, 400, `${method} ${path}`);
  }
});

test('a processing failure is recorded on the attempt', async () => {
  const single = await startTestApp({ workerOptions: { pollIntervalMs: 50, maxAttempts: 1 } });
  try {
    single.llm.failNext(1);
    const res = await fetch(`${single.baseUrl}/api/capture`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ note: 'This one hits a metadata failure.' }),
    });
    const created = await res.json();
    const item = await waitForDone(single.baseUrl, created.id);
    assert.equal(item.status, 'failed');
    assert.equal(item.title, null);
    assert.match(item.attempts[0].error, /Fake LLM failure/);
    assert.ok(item.attempts[0].finished_at);
  } finally {
    await single.close();
  }
});

test('item detail never reports a status that disagrees with its attempts', async () => {
  let mismatches = 0;
  for (let n = 0; n < 15; n++) {
    const { id } = await (await post({ note: `Consistency check ${n} ${'filler '.repeat(40)}` })).json();
    const poll = async () => {
      for (;;) {
        const item = await (await fetch(`${app.baseUrl}/api/items/${id}`)).json();
        const latest = item.attempts.at(-1)?.status;
        if (latest !== item.status) mismatches++;
        if (latest === 'done' || latest === 'failed') return;
      }
    };
    await Promise.all([poll(), poll(), poll(), poll()]);
  }
  assert.equal(mismatches, 0);
});

test('NUL characters, which Postgres text cannot store, are dropped from notes and extracted text', async () => {
  const res = await post({ note: 'nul\u0000separated note' });
  assert.equal(res.status, 201);
  const note = await waitForDone(app.baseUrl, (await res.json()).id);
  assert.equal(note.extracted_text, 'nulseparated note');

  const ocr = await startTestApp({
    workerOptions: { pollIntervalMs: 50, maxAttempts: 1 },
    llm: createFakeLlm({ imageText: 'scanned\u0000text' }),
  });
  try {
    const form = new FormData();
    form.append('file', new Blob([Buffer.from('not really a png')]), 'scan.png');
    const created = await (await fetch(`${ocr.baseUrl}/api/capture`, { method: 'POST', body: form })).json();
    const image = await waitForDone(ocr.baseUrl, created.id);
    assert.equal(image.status, 'done', image.attempts[0].error);
    assert.match(image.extracted_text, /^scannedtext/);
  } finally {
    await ocr.close();
  }
});

test('a note over the body limit gets a 413, not a server error', async () => {
  const res = await fetch(`${app.baseUrl}/api/capture`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ note: 'x'.repeat(6 * 1024 * 1024) }),
  });
  assert.equal(res.status, 413);
});
