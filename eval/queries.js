import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

export class QueriesFileError extends Error {}

export function validateQueries(data, label = 'queries file') {
  if (!Array.isArray(data)) throw new QueriesFileError(`${label}: expected a JSON array of { id, query, relevant }`);
  if (data.length === 0) throw new QueriesFileError(`${label}: the array is empty`);
  const seen = new Set();
  data.forEach((entry, i) => {
    const where = `${label}: entry ${i}`;
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new QueriesFileError(`${where} must be an object`);
    }
    if (typeof entry.id !== 'string' && typeof entry.id !== 'number') {
      throw new QueriesFileError(`${where} needs an "id" (string or number)`);
    }
    if (seen.has(entry.id)) throw new QueriesFileError(`${where} repeats id ${JSON.stringify(entry.id)}`);
    seen.add(entry.id);
    if (typeof entry.query !== 'string' || !entry.query.trim()) {
      throw new QueriesFileError(`${where} needs a non-empty "query" string`);
    }
    if (!Array.isArray(entry.relevant) || entry.relevant.length === 0) {
      throw new QueriesFileError(`${where} needs a non-empty "relevant" array`);
    }
    if (!entry.relevant.every((v) => Number.isInteger(v) && v > 0)) {
      throw new QueriesFileError(`${where} "relevant" must contain only positive integer item ids (JSON numbers)`);
    }
  });
  return data;
}

export async function loadQueries(file) {
  let raw;
  try {
    raw = await readFile(file);
  } catch (err) {
    throw new QueriesFileError(`Cannot read queries file ${file}: ${err.code ?? err.message}`);
  }
  let data;
  try {
    data = JSON.parse(raw.toString('utf8'));
  } catch (err) {
    throw new QueriesFileError(`${file} is not valid JSON: ${err.message}`);
  }
  return {
    queries: validateQueries(data, file),
    sha256: createHash('sha256').update(raw).digest('hex'),
  };
}
