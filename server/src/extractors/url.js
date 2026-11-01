import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';
import { Readability } from '@mozilla/readability';
import { resolveStored } from '../storage.js';

// Works on the stored HTML snapshot, never the live page.
export async function extractUrl({ source, snapshot, storageDir }) {
  const html = await readFile(resolveStored(storageDir, snapshot.html_path), 'utf8');
  const dom = new JSDOM(html, { url: source.url });
  const article = new Readability(dom.window.document).parse();
  const text = (article?.textContent ?? dom.window.document.body?.textContent ?? '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n\n')
    .trim();
  return { text };
}
