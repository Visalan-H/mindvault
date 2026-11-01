import { readFile } from 'node:fs/promises';
import { extractText, getDocumentProxy } from 'unpdf';
import { resolveStored } from '../storage.js';

export async function extractPdf({ source, storageDir }) {
  const bytes = await readFile(resolveStored(storageDir, source.storage_path));
  const pdf = await getDocumentProxy(new Uint8Array(bytes));
  const { text } = await extractText(pdf, { mergePages: true });
  return { text };
}
