import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createOllamaEmbedder } from '../../src/adapters/ollama-embedder.js';
import { createGroqLlm } from '../../src/adapters/groq-llm.js';
import { createTesseractImageReader, importTesseract } from '../../src/adapters/tesseract-image-reader.js';

function stubFetch(handler) {
  const calls = [];
  const fetch = async (url, init) => {
    const call = { url, headers: init.headers, body: JSON.parse(init.body) };
    calls.push(call);
    return handler(call, calls.length);
  };
  return { fetch, calls };
}

const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });
const vec = () => new Array(768).fill(0.01);
const chat = (content) => json({ choices: [{ message: { content: JSON.stringify(content) } }] });

test('ollama embedder prefixes documents and queries and returns vectors', async () => {
  const { fetch, calls } = stubFetch((c) => json({ embeddings: c.body.input.map(vec) }));
  const embedder = createOllamaEmbedder({ url: 'http://ollama.test:11434/', fetch });

  const docs = await embedder.embedDocuments(['one', 'two']);
  const query = await embedder.embedQuery('find me');

  assert.equal(docs.length, 2);
  assert.equal(query.length, 768);
  assert.equal(calls[0].url, 'http://ollama.test:11434/api/embed');
  assert.equal(calls[0].body.model, 'nomic-embed-text');
  assert.deepEqual(calls[0].body.input, ['search_document: one', 'search_document: two']);
  assert.deepEqual(calls[1].body.input, ['search_query: find me']);
});

test('ollama embedder splits large inputs into batches', async () => {
  const { fetch, calls } = stubFetch((c) => json({ embeddings: c.body.input.map(vec) }));
  const embedder = createOllamaEmbedder({ url: 'http://x', fetch });
  const result = await embedder.embedDocuments(Array.from({ length: 70 }, (_, i) => `t${i}`));
  assert.equal(result.length, 70);
  assert.deepEqual(
    calls.map((c) => c.body.input.length),
    [8, 8, 8, 8, 8, 8, 8, 8, 6],
  );
});

test('ollama embedder rejects wrong dimensions and non-2xx responses', async () => {
  let embedder = createOllamaEmbedder({
    url: 'http://x',
    fetch: stubFetch(() => json({ embeddings: [[1, 2, 3]] })).fetch,
  });
  await assert.rejects(embedder.embedQuery('q'), /3-dimension.*expected 768/);

  embedder = createOllamaEmbedder({
    url: 'http://x',
    fetch: stubFetch(() => new Response('model not found', { status: 404 })).fetch,
  });
  await assert.rejects(embedder.embedQuery('q'), /HTTP 404.*model not found/);
});

test('ollama embedder says Ollama is not reachable on connection errors', async () => {
  const embedder = createOllamaEmbedder({
    url: 'http://localhost:11434',
    fetch: async () => {
      throw new TypeError('fetch failed', { cause: new Error('connect ECONNREFUSED') });
    },
  });
  await assert.rejects(embedder.embedQuery('q'), /Ollama is not reachable at http:\/\/localhost:11434.*ECONNREFUSED/);
});

test('groq metadata sends model, auth and json mode, and normalises output', async () => {
  const { fetch, calls } = stubFetch(() =>
    chat({ title: ' A Title ', summary: 'Sum', tags: ['a', 'a', 5, ' b '], topics: ['t'] }),
  );
  const llm = createGroqLlm({ apiKey: 'k123', fetch });

  const result = await llm.generateMetadata('hello world');

  assert.deepEqual(result, { title: 'A Title', summary: 'Sum', tags: ['a', 'b'], topics: ['t'] });
  assert.equal(calls[0].url, 'https://api.groq.com/openai/v1/chat/completions');
  assert.equal(calls[0].headers.Authorization, 'Bearer k123');
  assert.equal(calls[0].body.model, 'openai/gpt-oss-20b');
  assert.deepEqual(calls[0].body.response_format, { type: 'json_object' });
  assert.equal(calls[0].body.messages.at(-1).content, 'hello world');
});

test('groq metadata truncates long input', async () => {
  const { fetch, calls } = stubFetch(() => chat({ title: 't', summary: 's', tags: [], topics: [] }));
  await createGroqLlm({ apiKey: 'k', fetch }).generateMetadata('x'.repeat(100000));
  assert.ok(calls[0].body.messages.at(-1).content.length < 13000);
});

test('groq metadata throws on malformed output', async () => {
  const bad = [
    chat({ summary: 's', tags: [], topics: [] }),
    chat({ title: 't', summary: 's', tags: 'nope', topics: [] }),
    json({ choices: [{ message: { content: 'not json {' } }] }),
    json({ choices: [] }),
  ];
  for (const response of bad) {
    const llm = createGroqLlm({ apiKey: 'k', fetch: async () => response.clone() });
    await assert.rejects(llm.generateMetadata('text'), /Groq/);
  }
});

test('groq maps 429 to a rate limited error and other failures to HTTP errors', async () => {
  let llm = createGroqLlm({
    apiKey: 'k',
    fetch: async () => new Response('slow down', { status: 429, headers: { 'retry-after': '7' } }),
  });
  await assert.rejects(llm.generateMetadata('t'), /rate limited.*7s/);

  llm = createGroqLlm({ apiKey: 'k', fetch: async () => new Response('boom', { status: 500 }) });
  await assert.rejects(llm.generateMetadata('t'), /HTTP 500.*boom/);
});

test('groq without a key fails clearly and makes no request', async () => {
  const { fetch, calls } = stubFetch(() => chat({}));
  const llm = createGroqLlm({ apiKey: '', fetch });
  await assert.rejects(llm.generateMetadata('t'), /GROQ_API_KEY is not set/);
  assert.equal(calls.length, 0);
});

test('groq describeImage sends a base64 data URL to the vision model', async () => {
  const { fetch, calls } = stubFetch(() => chat({ text: ' Hello ', description: 'A sign' }));
  const llm = createGroqLlm({ apiKey: 'k', fetch });

  const result = await llm.describeImage(Buffer.from('abc'), 'image/png');

  assert.deepEqual(result, { text: 'Hello', description: 'A sign' });
  assert.equal(calls[0].body.model, 'qwen/qwen3.8-27b');
  const parts = calls[0].body.messages[0].content;
  assert.equal(parts.find((p) => p.type === 'image_url').image_url.url, `data:image/png;base64,${Buffer.from('abc').toString('base64')}`);
});

test('an image reader replaces the vision model for describeImage', async () => {
  const { fetch, calls } = stubFetch(() => chat({}));
  const imageReader = { describeImage: async () => ({ text: 'ocr', description: 'd' }) };
  const llm = createGroqLlm({ apiKey: 'k', fetch, imageReader });
  assert.deepEqual(await llm.describeImage(Buffer.from('x'), 'image/png'), { text: 'ocr', description: 'd' });
  assert.equal(calls.length, 0);
});

test('the real tesseract.js import yields a recognize function', async () => {
  assert.equal(typeof (await importTesseract()).recognize, 'function');
});

test('tesseract reader loads lazily and wraps recognised text', async () => {
  let loads = 0;
  const reader = createTesseractImageReader({
    importTesseract: async () => {
      loads++;
      return { recognize: async () => ({ data: { text: '  INV-20931  \n' } }) };
    },
  });
  assert.equal(loads, 0);
  const result = await reader.describeImage(Buffer.from('x'), 'image/png');
  assert.equal(result.text, 'INV-20931');
  assert.equal(loads, 1);
});
