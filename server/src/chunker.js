export const CHUNK_SIZE = 800;
export const CHUNK_OVERLAP = 100;

// Splits text into windows of about `size` characters that overlap by `overlap`,
// preferring to break on whitespace so words stay whole.
export function chunkText(text, { size = CHUNK_SIZE, overlap = CHUNK_OVERLAP } = {}) {
  const chunks = [];
  let start = 0;
  while (start < text.length) {
    let end = Math.min(start + size, text.length);
    if (end < text.length) {
      const breakAt = lastWhitespace(text, start + Math.floor(size / 2), end);
      if (breakAt > start) end = breakAt;
    }
    const piece = text.slice(start, end).trim();
    if (piece) chunks.push(piece);
    if (end >= text.length) break;
    // Step back for the overlap, then forward to a word start; always make progress.
    let next = Math.max(end - overlap, start + 1);
    while (next < end && !/\s/.test(text[next - 1])) next++;
    start = next;
  }
  return chunks;
}

function lastWhitespace(text, from, to) {
  for (let i = to; i > from; i--) {
    if (/\s/.test(text[i - 1])) return i;
  }
  return -1;
}
