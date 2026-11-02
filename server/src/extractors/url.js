import { readFile } from 'node:fs/promises';
import sniffHTMLEncoding from 'html-encoding-sniffer';
import { JSDOM } from 'jsdom';
import { Readability } from '@mozilla/readability';
import { resolveStored } from '../storage.js';

// Works on the stored HTML snapshot, never the live page.
export async function extractUrl({ source, snapshot, storageDir }) {
  const bytes = await readFile(resolveStored(storageDir, snapshot.html_path));
  const dom = new JSDOM(decodeHtml(bytes, source.mime_type), { url: source.url });
  const article = new Readability(dom.window.document).parse();
  const text = (article?.textContent ?? dom.window.document.body?.textContent ?? '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n\n')
    .trim();
  return { text };
}

// BOM, then the HTTP charset, then a <meta> charset. Unlike a browser, falls back to UTF-8 rather
// than windows-1252, because undeclared pages today are almost always UTF-8.
function decodeHtml(bytes, contentType) {
  const charset = /charset=["']?([^;"'\s]+)/i.exec(contentType ?? '')?.[1];
  const encoding = sniffHTMLEncoding(bytes, { transportLayerEncodingLabel: charset, defaultEncoding: 'UTF-8' });
  return new TextDecoder(encoding).decode(bytes);
}
