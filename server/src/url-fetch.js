import { CaptureError } from './capture-error.js';

const FETCH_TIMEOUT_MS = 15000;

// Fetches the page at capture time. The returned HTML is the Snapshot; it is never refetched.
export async function fetchPage(rawUrl) {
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
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: { accept: 'text/html,application/xhtml+xml' },
    });
  } catch (err) {
    throw new CaptureError(`Could not fetch URL: ${err.cause?.message ?? err.message}`, 502);
  }
  if (!res.ok) throw new CaptureError(`URL responded with status ${res.status}`, 502);
  return { url: res.url || url.toString(), html: Buffer.from(await res.arrayBuffer()) };
}
