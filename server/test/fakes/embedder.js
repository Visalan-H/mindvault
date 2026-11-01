export const DIMENSIONS = 768;

function bucket(word) {
  let h = 2166136261;
  for (let i = 0; i < word.length; i++) {
    h ^= word.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % DIMENSIONS;
}

export function tokenize(text) {
  return text
    .toLowerCase()
    .split(/\s+/)
    .map((w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''))
    .filter((w) => w && !/\d/.test(w)); // tokens with digits are ignored so dense search misses codes
}

// synonyms: { automobile: 'car' } makes both words land in the same bucket.
export function createFakeEmbedder({ synonyms = {} } = {}) {
  function embedOne(text) {
    const vector = new Array(DIMENSIONS).fill(0);
    for (const word of tokenize(text)) {
      vector[bucket(synonyms[word] ?? word)] += 1;
    }
    const norm = Math.hypot(...vector);
    return norm === 0 ? vector : vector.map((v) => v / norm);
  }
  return {
    async embedDocuments(texts) {
      return texts.map(embedOne);
    },
    async embedQuery(text) {
      return embedOne(text);
    },
  };
}
