import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { startTestApp, waitForDone } from './helpers.js';
import { createFakeLlm } from './fakes/llm.js';

let app;
let gate = null;
const pdfBytes = await readFile(new URL('./fixtures/sample.pdf', import.meta.url));

// Lets a test hold the worker inside metadata generation for notes containing "hold".
const llm = createFakeLlm({
  metadata: async (text) => {
    if (gate && text.includes('hold')) await gate.promise;
    return { title: 'Untitled', summary: 'A summary.', tags: ['tag'], topics: ['topic'] };
  },
});

const api = (path, init) => fetch(`${app.baseUrl}/api${path}`, init);
async function capture(note) {
  const res = await api('/capture', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ note }),
  });
  return (await res.json()).id;
}
const captureDone = async (note) => {
  const id = await capture(note);
  await waitForDone(app.baseUrl, id);
  return id;
};
const search = async (q, mode) => (await api(`/search?${new URLSearchParams({ q, mode })}`)).json();

before(async () => {
  app = await startTestApp({ llm, workerOptions: { pollIntervalMs: 50 } });
});
after(() => app.close());

test('related returns at most 5 other items, most similar first', async () => {
  const ids = [];
  const notes = [
    'alpha beta gamma delta epsilon',
    'alpha beta gamma delta epsilon zeta',
    'alpha beta gamma delta kiwi',
    'alpha beta gamma mango papaya',
    'alpha beta lemon mango papaya',
    'alpha lemon lime mango papaya',
    'tractor combine harvester barley',
  ];
  for (const n of notes) ids.push(await captureDone(n));

  const res = await api(`/items/${ids[0]}/related`);
  assert.equal(res.status, 200);
  const related = await res.json();
  assert.equal(related.length, 5);
  assert.ok(!related.some((r) => r.id === ids[0]));
  assert.deepEqual(related.map((r) => r.id), [ids[1], ids[2], ids[3], ids[4], ids[5]]);
  for (let i = 1; i < related.length; i++) assert.ok(related[i - 1].score >= related[i].score);
  for (const field of ['id', 'title', 'kind', 'summary', 'tags', 'score']) assert.ok(field in related[0]);
  assert.equal(related[0].kind, 'note');

  const small = await (await api(`/items/${ids[6]}/related`)).json();
  assert.ok(small.length <= 5);
  assert.ok(small.every((r) => r.id !== ids[6]));
});

test('related rejects bad ids, 404s unknown ones, and is empty before processing', async () => {
  assert.equal((await api('/items/abc/related')).status, 400);
  assert.equal((await api('/items/999999/related')).status, 404);

  gate = Promise.withResolvers();
  const id = await capture('hold this one back');
  const res = await api(`/items/${id}/related`);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), []);
  gate.resolve();
  await waitForDone(app.baseUrl, id);
  gate = null;
});

test('deleting a PDF removes it from search, the API and the disk', async () => {
  const form = new FormData();
  form.append('file', new Blob([pdfBytes]), 'Audit.pdf');
  const { id } = await (await api('/capture', { method: 'POST', body: form })).json();
  await waitForDone(app.baseUrl, id);
  for (const mode of ['bm25', 'dense', 'hybrid']) {
    assert.ok((await search('zephyrwidget', mode)).some((r) => r.id === id), `${mode} finds it first`);
  }
  assert.ok((await readdir(app.storageDir)).some((f) => f.endsWith('.pdf')));

  assert.equal((await api(`/items/${id}`, { method: 'DELETE' })).status, 204);

  for (const mode of ['bm25', 'dense', 'hybrid']) {
    assert.ok(!(await search('zephyrwidget', mode)).some((r) => r.id === id), `${mode} no longer finds it`);
  }
  assert.equal((await api(`/items/${id}`)).status, 404);
  assert.equal((await api(`/items/${id}/original`)).status, 404);
  assert.ok(!(await readdir(app.storageDir)).some((f) => f.endsWith('.pdf')));
  assert.equal((await api(`/items/${id}`, { method: 'DELETE' })).status, 404);
  assert.equal((await api('/items/abc', { method: 'DELETE' })).status, 400);
});

test('deleting an item while it is being processed leaves the worker running', async () => {
  gate = Promise.withResolvers();
  const id = await capture('hold on while this gets deleted');
  // Wait until the worker has claimed it.
  for (let i = 0; i < 100; i++) {
    const item = await (await api(`/items/${id}`)).json();
    if (item.status === 'running') break;
    await new Promise((r) => setTimeout(r, 50));
  }
  assert.equal((await api(`/items/${id}`, { method: 'DELETE' })).status, 204);
  gate.resolve();
  gate = null;

  const next = await captureDone('worker is still alive afterwards');
  assert.equal((await api(`/items/${next}`)).status, 200);
  assert.equal((await api(`/items/${id}`)).status, 404);
  assert.ok(!(await search('deleted', 'bm25')).some((r) => r.id === id));
});
