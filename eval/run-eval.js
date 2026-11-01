import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runEval } from './evaluate.js';
import { QueriesFileError } from './queries.js';

const arg = process.argv[2];
if (!arg) {
  console.error('Usage: npm run eval -- <queries.json>');
  process.exit(2);
}
// npm runs scripts from the repo root; resolve relative paths against where the user invoked npm.
const queriesFile = path.resolve(process.env.INIT_CWD ?? process.cwd(), arg);
const baseUrl = (process.env.MINDVAULT_URL ?? 'http://localhost:3001').replace(/\/+$/, '');
const outDir = path.dirname(fileURLToPath(import.meta.url));

try {
  const { table, resultsFile, result, sha256 } = await runEval({ queriesFile, baseUrl, outDir });
  console.log(`Queries: ${result.queryCount}  sha256: ${sha256}\n`);
  console.log(table);
  console.log(`\nWrote ${resultsFile}`);
} catch (err) {
  if (err instanceof QueriesFileError) console.error(err.message);
  else if (err.cause?.code === 'ECONNREFUSED') console.error(`Cannot reach the server at ${baseUrl}. Is it running?`);
  else console.error(err.message);
  process.exit(1);
}
