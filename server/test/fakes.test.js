import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFakeEmbedder } from './fakes/embedder.js';
import { createFakeLlm } from './fakes/llm.js';

const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);

test('same words produce identical vectors, regardless of case and punctuation', async () => {
  const e = createFakeEmbedder();
  const [a] = await e.embedDocuments(['Quarterly budget report']);
  const b = await e.embedQuery('report, budget quarterly!');
  assert.equal(a.length, 768);
  assert.deepEqual(a, b);
});

test('vectors are L2-normalised', async () => {
  const e = createFakeEmbedder();
  const v = await e.embedQuery('alpha beta gamma beta');
  assert.ok(Math.abs(dot(v, v) - 1) < 1e-9);
});

test('synonym map puts words in the same bucket', async () => {
  const e = createFakeEmbedder({ synonyms: { automobile: 'car' } });
  assert.deepEqual(await e.embedQuery('car'), await e.embedQuery('automobile'));
  const plain = createFakeEmbedder();
  assert.notDeepEqual(await plain.embedQuery('car'), await plain.embedQuery('automobile'));
});

test('tokens containing digits are ignored', async () => {
  const e = createFakeEmbedder();
  assert.deepEqual(await e.embedQuery('invoice INV-20931'), await e.embedQuery('invoice'));
  const zero = await e.embedQuery('INV-20931');
  assert.ok(zero.every((v) => v === 0));
});

test('fake LLM throws N times then succeeds', async () => {
  const llm = createFakeLlm({ failTimes: 2 });
  await assert.rejects(() => llm.generateMetadata('x'));
  await assert.rejects(() => llm.generateMetadata('x'));
  const meta = await llm.generateMetadata('x');
  assert.deepEqual(Object.keys(meta).sort(), ['summary', 'tags', 'title', 'topics']);
  const img = await llm.describeImage(Buffer.from('x'), 'image/png');
  assert.ok(img.text);
});
