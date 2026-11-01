import { createOllamaEmbedder } from './ollama-embedder.js';
import { createGroqLlm } from './groq-llm.js';
import { createTesseractImageReader } from './tesseract-image-reader.js';

export function createAdaptersFromEnv(env = process.env) {
  const imageReader = env.IMAGE_READER === 'tesseract' ? createTesseractImageReader() : null;
  return {
    embedder: createOllamaEmbedder({ url: env.OLLAMA_URL ?? 'http://localhost:11434' }),
    llm: createGroqLlm({ apiKey: env.GROQ_API_KEY, imageReader }),
  };
}
