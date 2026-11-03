import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestApp, waitForDone } from './helpers.js';
import { createFakeEmbedder } from './fakes/embedder.js';
import { toVectorLiteral } from '../src/vector.js';

let app;
const ids = {};

async function capture(note) {
  const res = await fetch(`${app.baseUrl}/api/capture`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ note }),
  });
  const { id } = await res.json();
  await waitForDone(app.baseUrl, id);
  return id;
}

const search = async (q, mode) => {
  const qs = new URLSearchParams({ q, ...(mode ? { mode } : {}) });
  const res = await fetch(`${app.baseUrl}/api/search?${qs}`);
  return { status: res.status, body: await res.json() };
};

before(async () => {
  app = await startTestApp({
    embedder: createFakeEmbedder({ synonyms: { automobile: 'car' } }),
    workerOptions: { pollIntervalMs: 50 },
  });
  ids.invoice = await capture('Payment reminder for invoice INV-20931 due next month.');
  ids.car = await capture('The car needs new tyres and an oil change.');
  ids.garden = await capture('Tomatoes grow best with plenty of sunshine and water.');
  ids.long = await capture(Array.from({ length: 300 }, (_, i) => `pineapple${i} pizza`).join(' '));
});
after(() => app.close());

test('bm25 finds an exact code that dense misses', async () => {
  const bm25 = await search('INV-20931', 'bm25');
  assert.equal(bm25.status, 200);
  assert.equal(bm25.body[0].id, ids.invoice);
  assert.equal(bm25.body[0].kind, 'note');
  assert.ok(bm25.body[0].snippet.includes('INV-20931'));
  assert.ok(bm25.body[0].score > 0);
  for (const field of ['title', 'summary', 'tags']) assert.ok(field in bm25.body[0]);

  const dense = await search('INV-20931', 'dense');
  assert.equal(dense.status, 200);
  assert.deepEqual(dense.body, []);
});

test('bm25 matches other forms of the same word', async () => {
  assert.equal((await search('invoices', 'bm25')).body[0]?.id, ids.invoice);
  assert.equal((await search('growing tomato', 'bm25')).body[0]?.id, ids.garden);
});

test('dense finds a paraphrase that bm25 misses', async () => {
  const dense = await search('automobile', 'dense');
  assert.equal(dense.body[0].id, ids.car);
  const bm25 = await search('automobile', 'bm25');
  assert.deepEqual(bm25.body, []);
});

test('hybrid is the default and covers both kinds of match', async () => {
  const code = await search('INV-20931');
  assert.equal(code.body[0].id, ids.invoice);
  const para = await search('automobile', 'hybrid');
  assert.equal(para.body[0].id, ids.car);
});

test('each item appears once even when several chunks match', async () => {
  for (const mode of ['bm25', 'dense', 'hybrid']) {
    const { body } = await search('pizza', mode);
    const matches = body.filter((r) => r.id === ids.long);
    assert.equal(matches.length, 1, mode);
    assert.equal(new Set(body.map((r) => r.id)).size, body.length, mode);
  }
});

// Every chunk of the long note outscores the short one, so a 50-chunk candidate list
// held only the long note and the short item vanished from all three modes.
test('a long document cannot crowd other items out of the results', async () => {
  const long = await capture('kraken tentacle '.repeat(2700));
  const short = await capture('a kraken near the old pier at dawn with gulls');
  for (const mode of ['bm25', 'dense', 'hybrid']) {
    const ids = (await search('kraken', mode)).body.map((r) => r.id);
    assert.ok(ids.includes(long), mode);
    assert.ok(ids.includes(short), mode);
  }
});

// Rows are inserted directly so bm25 and dense pick different best chunks of one item:
// bm25 favours the chunk that repeats the word, dense the chunk that is only the word.
test('hybrid adds both lists for an item even when they pick different chunks', async () => {
  const embedder = createFakeEmbedder();
  const src = await app.db.query(
    `INSERT INTO sources (kind, note_text, content_hash) VALUES ('note', 'capybara', 'hash-capybara') RETURNING id`,
  );
  const id = src.rows[0].id;
  await app.db.query(`INSERT INTO processing_attempts (source_id, status, finished_at) VALUES ($1, 'done', now())`, [id]);
  await app.db.query(`INSERT INTO knowledge_items (source_id, title) VALUES ($1, 'Capybara')`, [id]);
  const chunks = ['capybara wombat '.repeat(40).trim(), 'capybara'];
  const vectors = await embedder.embedDocuments(chunks);
  for (const [position, text] of chunks.entries()) {
    await app.db.query(`INSERT INTO chunks (source_id, position, text, embedding) VALUES ($1, $2, $3, $4::vector)`, [
      id,
      position,
      text,
      toVectorLiteral(vectors[position]),
    ]);
  }
  const bm25 = (await search('capybara', 'bm25')).body[0];
  const dense = (await search('capybara', 'dense')).body[0];
  assert.equal(bm25.id, Number(id));
  assert.equal(dense.id, Number(id));
  assert.notEqual(bm25.snippet, dense.snippet, 'precondition: the lists pick different chunks');
  const hybrid = (await search('capybara', 'hybrid')).body[0];
  assert.equal(hybrid.id, Number(id));
  assert.ok(Math.abs(hybrid.score - 2 / 61) < 1e-9, `score ${hybrid.score}`);
});

test('results are ordered best first', async () => {
  const { body } = await search('car tyres', 'hybrid');
  for (let i = 1; i < body.length; i++) assert.ok(body[i - 1].score >= body[i].score);
});

test('unknown mode and empty query return 400', async () => {
  assert.equal((await search('car', 'fuzzy')).status, 400);
  assert.equal((await search('   ', 'bm25')).status, 400);
  const res = await fetch(`${app.baseUrl}/api/search`);
  assert.equal(res.status, 400);
});

// A fresh 'running' attempt keeps the worker from picking the row up and finishing it.
test('only items with a done attempt are searchable', async () => {
  const queued = await app.db.query(
    `INSERT INTO sources (kind, note_text, content_hash) VALUES ('note', 'zebra stripes', 'hash-zebra') RETURNING id`,
  );
  await app.db.query(`INSERT INTO processing_attempts (source_id, status, locked_at) VALUES ($1, 'running', now())`, [queued.rows[0].id]);
  await app.db.query(`INSERT INTO knowledge_items (source_id, title) VALUES ($1, 'Zebra')`, [queued.rows[0].id]);
  await app.db.query(`INSERT INTO chunks (source_id, position, text) VALUES ($1, 0, 'zebra stripes')`, [queued.rows[0].id]);
  assert.deepEqual((await search('zebra', 'bm25')).body, []);
});

test('dense mode returns a full top 50 when more items match', async () => {
  for (let i = 0; i < 60; i++) {
    await fetch(`${app.baseUrl}/api/capture`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ note: `walrus colony report number ${'x'.repeat(i + 1)}` }),
    });
  }
  const deadline = Date.now() + 20000;
  let dense;
  while (Date.now() < deadline) {
    dense = await search('walrus colony', 'dense');
    if (dense.body.length >= 50) break;
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.equal(dense.body.length, 50);
});
