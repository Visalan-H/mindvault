import { createAdaptersFromEnv } from '../src/adapters/index.js';

try {
  process.loadEnvFile('../.env'); // npm runs workspace scripts from server/
} catch {
  // no .env file; use the process environment
}

const paragraph =
  'Reciprocal rank fusion combines ranked lists from different retrievers by summing 1/(k+rank) ' +
  'for each document. It needs no score calibration, so lexical BM25 results and dense vector ' +
  'results can be merged directly, which usually beats either method on its own.';

const { embedder, llm } = createAdaptersFromEnv();
let failed = false;

try {
  const [vector] = await embedder.embedDocuments(['The quick brown fox jumps over the lazy dog.']);
  console.log(`Ollama OK: ${vector.length}-dimension vector, first values ${vector.slice(0, 3).map((v) => v.toFixed(4)).join(', ')}`);
} catch (err) {
  failed = true;
  console.error(`Ollama FAILED: ${err.message}`);
}

try {
  console.log('Groq OK:', JSON.stringify(await llm.generateMetadata(paragraph), null, 2));
} catch (err) {
  failed = true;
  console.error(`Groq FAILED: ${err.message}`);
}

process.exit(failed ? 1 : 0);
