import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { startTestApp, waitForDone } from './helpers.js';
import { runEval } from '../../eval/evaluate.js';

let app;
let dir;
const ids = {};

async function capture(note) {
  const res = await fetch(`${app.baseUrl}/api/capture`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ note }),
  });
  const { id } = await res.json();
  await waitForDone(app.baseUrl, id);
  return id;
}

before(async () => {
  app = await startTestApp({ workerOptions: { pollIntervalMs: 50 } });
  dir = await mkdtemp(path.join(tmpdir(), 'mindvault-eval-'));
  ids.invoice = await capture('Payment reminder for invoice INV-20931 due next month.');
  ids.car = await capture('The car needs new tyres and an oil change.');
  ids.garden = await capture('Tomatoes grow best with plenty of sunshine and water.');
});
after(async () => {
  await app.close();
  await rm(dir, { recursive: true, force: true });
});

test('eval prints a three-row table and writes a results file', async () => {
  const queriesFile = path.join(dir, 'queries.json');
  await writeFile(
    queriesFile,
    JSON.stringify([
      { id: 'q1', query: 'INV-20931', relevant: [ids.invoice] },
      { id: 'q2', query: 'tyres oil', relevant: [ids.car] },
    ]),
  );
  const { table, resultsFile, result } = await runEval({ queriesFile, baseUrl: app.baseUrl, outDir: dir });

  const rows = table.split('\n').filter((l) => /^\| (bm25|dense|hybrid) /.test(l));
  assert.equal(rows.length, 3);
  assert.equal(result.queryCount, 2);
  assert.equal(result.modes.bm25.mrr, 1);
  assert.ok(result.modes.dense.mrr < 1); // dense cannot match the invoice code

  assert.ok(!path.basename(resultsFile).includes(':'));
  const report = await readFile(resultsFile, 'utf8');
  assert.match(report, /sha256: [0-9a-f]{64}/);
  assert.ok(report.includes(queriesFile));
  assert.ok(report.includes(app.baseUrl));
});

test('eval refuses a queries file whose relevant ids are not in the vault', async () => {
  const queriesFile = path.join(dir, 'stale.json');
  await writeFile(queriesFile, JSON.stringify([{ id: 'q1', query: 'tyres', relevant: [ids.car, 987654] }]));
  await assert.rejects(runEval({ queriesFile, baseUrl: app.baseUrl, outDir: dir }), /987654 does not exist/);
});

test('items listing accepts a limit and rejects bad values', async () => {
  const ok = await fetch(`${app.baseUrl}/api/items?limit=2`);
  assert.equal((await ok.json()).length, 2);
  assert.equal((await fetch(`${app.baseUrl}/api/items?limit=0`)).status, 400);
  assert.equal((await fetch(`${app.baseUrl}/api/items?limit=abc`)).status, 400);
});
