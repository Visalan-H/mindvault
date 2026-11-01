import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chunkText } from '../src/chunker.js';

test('short text is a single chunk', () => {
  assert.deepEqual(chunkText('hello world'), ['hello world']);
});

test('long text splits near 800 characters on word boundaries with overlap', () => {
  const words = Array.from({ length: 600 }, (_, i) => `word${i}`);
  const text = words.join(' ');
  const chunks = chunkText(text);
  assert.ok(chunks.length > 3);
  for (const c of chunks) {
    assert.ok(c.length <= 800);
    for (const w of c.split(' ')) assert.match(w, /^word\d+$/);
  }
  for (let i = 1; i < chunks.length; i++) {
    const tail = chunks[i - 1].split(' ').slice(-3);
    assert.ok(chunks[i].includes(tail[2]), 'consecutive chunks overlap');
  }
  assert.ok(chunks.at(-1).endsWith('word599'));
});

test('text without whitespace still terminates', () => {
  const chunks = chunkText('x'.repeat(2000));
  assert.ok(chunks.length >= 3);
});
