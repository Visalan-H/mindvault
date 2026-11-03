// Loads the synthetic eval notes into a running MindVault server and records the
// id each file received, so query files can name relevant items by id.
// Usage: npm run load-corpus   (server must be running; MINDVAULT_URL overrides the address)
import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const notesDir = path.join(here, 'corpus', 'notes');
const idsFile = path.join(here, 'corpus', 'ids.json');
const baseUrl = (process.env.MINDVAULT_URL ?? 'http://localhost:3001').replace(/\/+$/, '');

const files = (await readdir(notesDir)).filter((f) => f.endsWith('.md')).sort();
const ids = {};
for (const file of files) {
  const note = await readFile(path.join(notesDir, file), 'utf8');
  const res = await fetch(`${baseUrl}/api/capture`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ note }),
  });
  if (!res.ok) {
    console.error(`${file}: HTTP ${res.status} ${await res.text()}`);
    process.exit(1);
  }
  const { id, duplicate } = await res.json();
  ids[file] = id;
  console.log(`${id}\t${duplicate ? 'duplicate' : 'queued'}\t${file}`);
}
await writeFile(idsFile, `${JSON.stringify(ids, null, 2)}\n`);
console.log(`Wrote ${idsFile}`);
