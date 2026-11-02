const ENDPOINT = 'https://api.groq.com/openai/v1/chat/completions';
const METADATA_MODEL = 'openai/gpt-oss-20b';
const IMAGE_MODEL = 'qwen/qwen3.8-27b';
const MAX_INPUT_CHARS = 12000; // keeps prompts short and cheap; both models accept 131072 tokens

const METADATA_PROMPT =
  'You read a document and reply with JSON only, in the shape ' +
  '{"title": string, "summary": string, "tags": string[], "topics": string[]}. ' +
  'The title is short, the summary is two or three sentences, tags are 3-8 lowercase keywords, ' +
  'topics are 1-4 broader subject areas.';

const IMAGE_PROMPT =
  'Reply with JSON only, in the shape {"text": string, "description": string}. ' +
  '"text" is all text visible in the image, transcribed exactly ("" if none). ' +
  '"description" is one or two sentences describing what the image shows.';

function truncate(text) {
  if (text.length <= MAX_INPUT_CHARS) return text;
  const head = Math.floor(MAX_INPUT_CHARS * 0.75);
  return `${text.slice(0, head)}\n...\n${text.slice(-(MAX_INPUT_CHARS - head))}`;
}

function stringList(value, field) {
  if (!Array.isArray(value)) throw new Error(`Groq returned invalid metadata: ${field} is not an array`);
  return [...new Set(value.filter((v) => typeof v === 'string').map((v) => v.trim()).filter(Boolean))];
}

export function normalizeMetadata(raw) {
  if (!raw || typeof raw !== 'object') throw new Error('Groq returned invalid metadata: not an object');
  if (typeof raw.title !== 'string' || !raw.title.trim()) {
    throw new Error('Groq returned invalid metadata: title is missing');
  }
  if (typeof raw.summary !== 'string') throw new Error('Groq returned invalid metadata: summary is missing');
  return {
    title: raw.title.trim(),
    summary: raw.summary.trim(),
    tags: stringList(raw.tags, 'tags'),
    topics: stringList(raw.topics, 'topics'),
  };
}

export function createGroqLlm({
  apiKey = process.env.GROQ_API_KEY,
  fetch = globalThis.fetch,
  imageReader = null, // optional { describeImage } that replaces the Groq image model, e.g. tesseract
} = {}) {
  async function complete(body) {
    if (!apiKey) throw new Error('GROQ_API_KEY is not set');
    let response;
    try {
      response = await fetch(ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({ ...body, response_format: { type: 'json_object' } }),
      });
    } catch (err) {
      throw new Error(`Groq is not reachable: ${err.cause?.message ?? err.message}`);
    }
    if (response.status === 429) {
      const retryAfter = response.headers?.get?.('retry-after');
      throw new Error(`Groq rate limited (HTTP 429)${retryAfter ? `, retry after ${retryAfter}s` : ''}`);
    }
    if (!response.ok) {
      const detail = (await response.text().catch(() => '')).slice(0, 300);
      throw new Error(`Groq request failed with HTTP ${response.status}: ${detail}`);
    }
    const payload = await response.json();
    const content = payload?.choices?.[0]?.message?.content;
    if (typeof content !== 'string') throw new Error('Groq response had no message content');
    try {
      return JSON.parse(content);
    } catch {
      throw new Error('Groq returned invalid JSON');
    }
  }

  return {
    async generateMetadata(text) {
      const raw = await complete({
        model: METADATA_MODEL,
        temperature: 0.2,
        messages: [
          { role: 'system', content: METADATA_PROMPT },
          { role: 'user', content: truncate(text) },
        ],
      });
      return normalizeMetadata(raw);
    },

    async describeImage(bytes, mimeType) {
      if (imageReader) return imageReader.describeImage(bytes, mimeType);
      const dataUrl = `data:${mimeType};base64,${Buffer.from(bytes).toString('base64')}`;
      const raw = await complete({
        model: IMAGE_MODEL,
        temperature: 0.1,
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: IMAGE_PROMPT },
              { type: 'image_url', image_url: { url: dataUrl } },
            ],
          },
        ],
      });
      if (!raw || typeof raw !== 'object') throw new Error('Groq returned invalid image output');
      return {
        text: typeof raw.text === 'string' ? raw.text.trim() : '',
        description: typeof raw.description === 'string' ? raw.description.trim() : '',
      };
    },
  };
}
