import { CaptureError } from './capture-error.js';

const FETCH_TIMEOUT_MS = 15000;
const MAX_PAGE_BYTES = 20 * 1024 * 1024;
const HTML_TYPES = ['text/html', 'application/xhtml+xml'];

const reason = (err) =>
  err.name === 'TimeoutError' ? 'timed out' : (err.cause?.message ?? err.message);

// Fetches the page at capture time. The returned HTML is the Snapshot; it is never refetched.
export async function fetchPage(rawUrl, { timeoutMs = FETCH_TIMEOUT_MS } = {}) {
  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new CaptureError('Invalid URL');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new CaptureError('Only http and https URLs are supported');
  }
  let res;
  try {
    res = await fetch(url, {
      signal: AbortSignal.timeout(timeoutMs),
      headers: { accept: 'text/html,application/xhtml+xml' },
    });
  } catch (err) {
    throw new CaptureError(`Could not fetch URL: ${reason(err)}`, 502);
  }
  if (!res.ok) throw new CaptureError(`URL responded with status ${res.status}`, 502);
  const type = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
  if (type && !HTML_TYPES.includes(type)) {
    await res.body?.cancel();
    throw new CaptureError(`URL serves ${type}, not a web page. Download the file and upload it instead.`, 415);
  }
  return {
    url: res.url || url.toString(),
    html: await readBody(res),
    contentType: res.headers.get('content-type') ?? 'text/html',
  };
}

// Reads the body in chunks so an oversized page is refused before it fills memory.
async function readBody(res) {
  const chunks = [];
  let size = 0;
  try {
    for await (const chunk of res.body ?? []) {
      size += chunk.length;
      if (size > MAX_PAGE_BYTES) {
        throw new CaptureError(`Page is larger than ${MAX_PAGE_BYTES / 1024 / 1024} MB`, 413);
      }
      chunks.push(chunk);
    }
  } catch (err) {
    if (err instanceof CaptureError) throw err;
    throw new CaptureError(`Could not fetch URL: ${reason(err)}`, 502);
  }
  return Buffer.concat(chunks);
}
