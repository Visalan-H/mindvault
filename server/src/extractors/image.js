import { readFile } from 'node:fs/promises';
import { resolveStored } from '../storage.js';

export async function extractImage({ source, storageDir, llm }) {
  const bytes = await readFile(resolveStored(storageDir, source.storage_path));
  const { text, description } = await llm.describeImage(bytes, source.mime_type);
  return { text: [text, description].filter((part) => part?.trim()).join('\n\n') };
}
