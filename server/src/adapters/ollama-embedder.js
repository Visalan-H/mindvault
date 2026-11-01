export const EMBEDDING_DIMENSIONS = 768;
const MODEL = 'nomic-embed-text';
const BATCH_SIZE = 32;

export function createOllamaEmbedder({
  url = process.env.OLLAMA_URL ?? 'http://localhost:11434',
  fetch = globalThis.fetch,
} = {}) {
  const base = url.replace(/\/+$/, '');

  async function embed(inputs) {
    let response;
    try {
      response = await fetch(`${base}/api/embed`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: MODEL, input: inputs }),
      });
    } catch (err) {
      throw new Error(`Ollama is not reachable at ${base}: ${err.cause?.message ?? err.message}`);
    }
    if (!response.ok) {
      const detail = (await response.text().catch(() => '')).slice(0, 300);
      throw new Error(`Ollama embed failed with HTTP ${response.status}: ${detail}`);
    }
    const { embeddings } = await response.json();
    if (!Array.isArray(embeddings) || embeddings.length !== inputs.length) {
      throw new Error(`Ollama returned ${embeddings?.length ?? 0} embeddings for ${inputs.length} inputs`);
    }
    for (const vector of embeddings) {
      if (!Array.isArray(vector) || vector.length !== EMBEDDING_DIMENSIONS) {
        throw new Error(
          `Ollama returned a ${vector?.length}-dimension vector, expected ${EMBEDDING_DIMENSIONS}`,
        );
      }
    }
    return embeddings;
  }

  return {
    async embedDocuments(texts) {
      const vectors = [];
      for (let i = 0; i < texts.length; i += BATCH_SIZE) {
        const batch = texts.slice(i, i + BATCH_SIZE).map((t) => `search_document: ${t}`);
        vectors.push(...(await embed(batch)));
      }
      return vectors;
    },
    async embedQuery(text) {
      const [vector] = await embed([`search_query: ${text}`]);
      return vector;
    },
  };
}
