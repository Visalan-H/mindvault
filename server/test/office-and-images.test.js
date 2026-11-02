import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import * as XLSX from 'xlsx';
import { startTestApp, waitForDone } from './helpers.js';
import { createFakeLlm } from './fakes/llm.js';

let app;

// 1x1 transparent PNG.
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

async function buildDocx(paragraph) {
  const zip = new JSZip();
  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`,
  );
  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`,
  );
  zip.file(
    'word/document.xml',
    `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>${paragraph}</w:t></w:r></w:p></w:body></w:document>`,
  );
  return zip.generateAsync({ type: 'nodebuffer' });
}

function buildXlsx(sheets) {
  const wb = XLSX.utils.book_new();
  for (const [name, rows] of Object.entries(sheets)) {
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), name);
  }
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
}

const upload = (bytes, name, type) => {
  const form = new FormData();
  form.append('file', new Blob([bytes], type ? { type } : {}), name);
  return fetch(`${app.baseUrl}/api/capture`, { method: 'POST', body: form });
};
const captureDone = async (bytes, name, type) => {
  const res = await upload(bytes, name, type);
  assert.equal(res.status, 201);
  const created = await res.json();
  const item = await waitForDone(app.baseUrl, created.id);
  assert.equal(item.status, 'done');
  return { created, item };
};
const bm25 = async (q) => {
  const res = await fetch(`${app.baseUrl}/api/search?q=${encodeURIComponent(q)}&mode=bm25`);
  assert.equal(res.status, 200);
  return res.json();
};

before(async () => {
  app = await startTestApp({
    workerOptions: { pollIntervalMs: 50 },
    llm: createFakeLlm({ imageText: 'quokka sighting', imageDescription: 'A small marsupial on a rock' }),
  });
});
after(() => app.close());

test('a docx upload is searchable by a word in its body', async () => {
  const { created } = await captureDone(await buildDocx('The narwhalquartz clause applies.'), 'contract.docx');
  assert.equal(created.kind, 'docx');
  const results = await bm25('narwhalquartz');
  assert.deepEqual(results.map((r) => Number(r.id)), [Number(created.id)]);
});

test('an xlsx upload becomes header-prefixed row lines, one per row', async () => {
  const bytes = buildXlsx({ Invoices: [['Invoice', 'Amount', 'Client'], ['INV-1', 40, 'Acme'], ['INV-2', 75, 'Globex']] });
  const { created, item } = await captureDone(bytes, 'invoices.xlsx');
  assert.equal(created.kind, 'sheet');
  assert.equal(item.extracted_text, 'Invoice: INV-1 | Amount: 40 | Client: Acme\nInvoice: INV-2 | Amount: 75 | Client: Globex');
  const results = await bm25('Acme');
  assert.equal(results.length, 1);
  assert.match(results[0].snippet, /Client: Acme/);
});

test('a workbook with several sheets prefixes each line with its sheet name', async () => {
  const bytes = buildXlsx({ Cats: [['Name'], ['Zorblax']], Dogs: [['Name'], ['Plimbus']] });
  const { item } = await captureDone(bytes, 'pets.xlsx');
  assert.equal(item.extracted_text, '[Cats] Name: Zorblax\n[Dogs] Name: Plimbus');
});

test('a csv upload is searchable and keeps header prefixes', async () => {
  const csv = 'Product,Region\nflibbertigibbet,North\n';
  const { created } = await captureDone(Buffer.from(csv), 'sales.csv', 'text/csv');
  assert.equal(created.kind, 'sheet');
  const results = await bm25('flibbertigibbet');
  assert.equal(results.length, 1);
  assert.match(results[0].snippet, /Product: flibbertigibbet/);
});

test('a UTF-8 csv keeps its accents, and a legacy windows-1252 export still reads', async () => {
  const utf8 = await captureDone(Buffer.from('Name,City\nCafé Crème,Zürich\n', 'utf8'), 'cafes.csv');
  assert.equal(utf8.item.extracted_text, 'Name: Café Crème | City: Zürich');
  const legacy = await captureDone(Buffer.from('Name,City\nNaïve Bistro,Liège\n', 'latin1'), 'bistros.csv');
  assert.equal(legacy.item.extracted_text, 'Name: Naïve Bistro | City: Liège');
});

test('an image upload indexes both the transcribed text and the description', async () => {
  const { created, item } = await captureDone(png, 'screenshot.png', 'image/png');
  assert.equal(created.kind, 'image');
  assert.equal(item.extracted_text, 'quokka sighting\n\nA small marsupial on a rock');
  assert.equal((await bm25('quokka')).length, 1);
  assert.equal((await bm25('marsupial')).length, 1);
});

test('kind comes from the extension, falling back to the MIME type', async () => {
  const jpeg = Buffer.concat([png, Buffer.from('jpeg')]);
  const byExtension = await upload(jpeg, 'photo.jpeg', 'application/octet-stream');
  assert.equal((await byExtension.json()).kind, 'image');
  // Extension wins over a contradicting MIME type.
  const conflicting = await upload(Buffer.concat([png, Buffer.from('webp')]), 'photo.webp', 'text/csv');
  assert.equal((await conflicting.json()).kind, 'image');
  const byMime = await upload(Buffer.from('A,B\n1,2\n'), 'export', 'text/csv');
  assert.equal(byMime.status, 201);
  assert.equal((await byMime.json()).kind, 'sheet');
  assert.equal((await upload(Buffer.from('x'), 'mystery.bin', 'application/octet-stream')).status, 400);
});
