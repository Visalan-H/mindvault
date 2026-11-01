import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

// Files are named by content hash, so writing the same bytes twice is harmless.
// Returns the path relative to storageDir, which is what the database stores.
export async function storeBytes(storageDir, name, bytes) {
  await mkdir(storageDir, { recursive: true });
  await writeFile(path.join(storageDir, name), bytes);
  return name;
}

export const resolveStored = (storageDir, relativePath) => path.resolve(storageDir, relativePath);
