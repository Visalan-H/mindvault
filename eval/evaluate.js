import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { loadQueries } from './queries.js';
import { mean, recallAtK, reciprocalRank } from './metrics.js';

export const MODES = ['bm25', 'dense', 'hybrid'];
const f3 = (n) => n.toFixed(3);

async function searchIds(baseUrl, query, mode) {
  const qs = new URLSearchParams({ q: query, mode });
  const res = await fetch(`${baseUrl}/api/search?${qs}`);
  if (!res.ok) throw new Error(`Search failed (${res.status}) for mode ${mode}, query ${JSON.stringify(query)}`);
  const items = await res.json();
  return items.map((item) => Number(item.id));
}

// Relevant ids are database ids, so a queries file only fits the vault it was written
// against. A missing or unfinished item would score as a silent miss, so refuse to run.
export async function checkRelevantIds(baseUrl, queries) {
  const problems = [];
  for (const id of [...new Set(queries.flatMap((q) => q.relevant))].sort((a, b) => a - b)) {
    const res = await fetch(`${baseUrl}/api/items/${id}`);
    if (res.status === 404) problems.push(`${id} does not exist`);
    else if (!res.ok) throw new Error(`Item lookup failed (${res.status}) for id ${id}`);
    else {
      const { status } = await res.json();
      if (status !== 'done') problems.push(`${id} is ${status}, not done`);
    }
  }
  if (problems.length) {
    throw new Error(`Relevant ids do not match this vault: ${problems.join('; ')}`);
  }
}

// Runs every query in every mode and returns per-mode averages plus per-query detail.
export async function evaluate({ baseUrl, queries }) {
  const modes = {};
  for (const mode of MODES) {
    const perQuery = [];
    for (const q of queries) {
      const ranked = await searchIds(baseUrl, q.query, mode);
      perQuery.push({
        id: q.id,
        query: q.query,
        recall5: recallAtK(ranked, q.relevant, 5),
        recall10: recallAtK(ranked, q.relevant, 10),
        rr: reciprocalRank(ranked, q.relevant),
      });
    }
    modes[mode] = {
      recall5: mean(perQuery.map((r) => r.recall5)),
      recall10: mean(perQuery.map((r) => r.recall10)),
      mrr: mean(perQuery.map((r) => r.rr)),
      perQuery,
    };
  }
  return { queryCount: queries.length, modes };
}

export function summaryTable(result) {
  const lines = ['| Mode | Recall@5 | Recall@10 | MRR |', '| --- | --- | --- | --- |'];
  for (const mode of MODES) {
    const m = result.modes[mode];
    lines.push(`| ${mode} | ${f3(m.recall5)} | ${f3(m.recall10)} | ${f3(m.mrr)} |`);
  }
  return lines.join('\n');
}

export function renderReport({ result, queriesFile, sha256, baseUrl, date }) {
  const detail = MODES.map((mode) => {
    const rows = result.modes[mode].perQuery.map(
      (r) => `| ${r.id} | ${r.query.replace(/\|/g, '\\|')} | ${f3(r.recall5)} | ${f3(r.recall10)} | ${f3(r.rr)} |`,
    );
    return [`### ${mode}`, '', '| Query id | Query | Recall@5 | Recall@10 | RR |', '| --- | --- | --- | --- | --- |', ...rows].join('\n');
  });
  return [
    '# Retrieval evaluation',
    '',
    `- Date: ${date.toISOString()}`,
    `- Queries file: ${queriesFile}`,
    `- Queries file sha256: ${sha256}`,
    `- Server: ${baseUrl}`,
    `- Queries: ${result.queryCount}`,
    '',
    summaryTable(result),
    '',
    '## Per-query detail',
    '',
    detail.join('\n\n'),
    '',
  ].join('\n');
}

// Loads the queries file, runs the evaluation, writes eval/results-<timestamp>.md and returns the report.
export async function runEval({ queriesFile, baseUrl, outDir, now = new Date() }) {
  const { queries, sha256 } = await loadQueries(queriesFile);
  await checkRelevantIds(baseUrl, queries);
  const result = await evaluate({ baseUrl, queries });
  const report = renderReport({ result, queriesFile, sha256, baseUrl, date: now });
  await mkdir(outDir, { recursive: true });
  // No colons: they are not allowed in Windows filenames.
  const stamp = now.toISOString().replace(/:/g, '-').replace(/\.\d+Z$/, 'Z');
  const resultsFile = path.join(outDir, `results-${stamp}.md`);
  await writeFile(resultsFile, report);
  return { result, report, table: summaryTable(result), resultsFile, sha256 };
}
