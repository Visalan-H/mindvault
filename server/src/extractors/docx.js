import { readFile } from 'node:fs/promises';
import mammoth from 'mammoth';
import { resolveStored } from '../storage.js';

export async function extractDocx({ source, storageDir }) {
  const buffer = await readFile(resolveStored(storageDir, source.storage_path));
  const { value } = await mammoth.extractRawText({ buffer });
  return { text: value.trim() };
}
