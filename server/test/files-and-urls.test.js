import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { startTestApp, waitForDone } from './helpers.js';
import { CaptureError } from '../src/capture-error.js';
import { fetchPage } from '../src/url-fetch.js';

let app;
let site;
let page = '';
let pageStatus = 200;
const pdfBytes = await readFile(new URL('./fixtures/sample.pdf', import.meta.url));

const article = (body) => `<html><head><title>Field notes</title></head><body>
  <nav>Home About Contact</nav>
  <article><h1>Field notes</h1>
  <p>${body}</p><p>Second paragraph with more readable article content so extraction keeps it.</p>
  <p>Third paragraph, because readability scores longer text higher than short fragments.</p></article>
  <footer>Copyright footer</footer></body></html>`;

const upload = (bytes, name) => {
  const form = new FormData();
  form.append('file', new Blob([bytes]), name);
  return fetch(`${app.baseUrl}/api/capture`, { method: 'POST', body: form });
};
const captureUrl = (path) =>
  fetch(`${app.baseUrl}/api/capture`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ url: `${site.url}${path}` }),
  });

before(async () => {
  app = await startTestApp({ workerOptions: { pollIntervalMs: 50 } });
  const server = http.createServer((req, res) => {
    if (req.url.startsWith('/missing')) {
      res.writeHead(404).end('nope');
      return;
    }
    if (req.url === '/latin1-meta') {
      const html = `<meta charset="windows-1252">${article('Caf\xe9 cr\xe8me at the march\xe9 in Li\xe8ge.')}`;
      res.writeHead(200, { 'content-type': 'text/html' }).end(Buffer.from(html, 'latin1'));
      return;
    }
    if (req.url === '/latin1-header') {
      const html = article('Na\xefve r\xe9sum\xe9 tips from Z\xfcrich.');
      res.writeHead(200, { 'content-type': 'text/html; charset=ISO-8859-1' }).end(Buffer.from(html, 'latin1'));
      return;
    }
    if (req.url === '/report.pdf') {
      res.writeHead(200, { 'content-type': 'application/pdf' }).end(pdfBytes);
      return;
    }
    if (req.url === '/stalls') {
      res.writeHead(200, { 'content-type': 'text/html' }).write('<html><body>');
      return;
    }
    if (req.url === '/endless') {
      res.writeHead(200, { 'content-type': 'text/html' });
      const chunk = Buffer.alloc(1024 * 1024, 'a');
      const pump = () => {
        while (!res.destroyed && res.write(chunk));
        if (!res.destroyed) res.once('drain', pump);
      };
      pump();
      return;
    }
    res.writeHead(pageStatus, { 'content-type': 'text/html' }).end(page);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  site = { url: `http://127.0.0.1:${server.address().port}`, server };
});
after(async () => {
  site.server.closeAllConnections();
  await new Promise((r) => site.server.close(r));
  await app.close();
});

test('uploading a PDF extracts its text, and the original downloads byte for byte', async () => {
  const res = await upload(pdfBytes, 'Audit Report.pdf');
  assert.equal(res.status, 201);
  const created = await res.json();
  assert.equal(created.kind, 'pdf');

  const item = await waitForDone(app.baseUrl, created.id);
  assert.equal(item.status, 'done');
  assert.equal(item.original_name, 'Audit Report.pdf');
  assert.match(item.extracted_text, /quarterly zephyrwidget audit/);

  const original = await fetch(`${app.baseUrl}/api/items/${created.id}/original`);
  assert.equal(original.status, 200);
  assert.equal(original.headers.get('content-type'), 'application/pdf');
  assert.match(original.headers.get('content-disposition'), /^inline; filename\*=UTF-8''Audit%20Report\.pdf$/);
  assert.deepEqual(Buffer.from(await original.arrayBuffer()), pdfBytes);
});

test('uploading the same PDF again, even under another name, is a duplicate', async () => {
  const first = await (await upload(pdfBytes, 'one.pdf')).json();
  const res = await upload(pdfBytes, 'two.pdf');
  assert.equal(res.status, 200);
  const second = await res.json();
  assert.equal(second.duplicate, true);
  assert.equal(second.id, first.id);
});

test('unsupported file types and missing file fields are rejected', async () => {
  assert.equal((await upload(Buffer.from('hello'), 'notes.xyz')).status, 400);
  const form = new FormData();
  form.append('other', 'x');
  const res = await fetch(`${app.baseUrl}/api/capture`, { method: 'POST', body: form });
  assert.equal(res.status, 400);
});

test('an upload over the size limit gets a 413 and creates no item', async () => {
  const before = (await (await fetch(`${app.baseUrl}/api/items`)).json()).length;
  const res = await upload(Buffer.alloc(50 * 1024 * 1024 + 1), 'huge.pdf');
  assert.equal(res.status, 413);
  assert.match((await res.json()).error, /50 MB/);
  assert.equal((await (await fetch(`${app.baseUrl}/api/items`)).json()).length, before);
});

test('notes have no original to download', async () => {
  const note = await (
    await fetch(`${app.baseUrl}/api/capture`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ note: 'Just a note about originals.' }),
    })
  ).json();
  const res = await fetch(`${app.baseUrl}/api/items/${note.id}/original`);
  assert.equal(res.status, 404);
});

test('capturing a URL stores a snapshot, so later changes to the page do not affect the item', async () => {
  page = article('Glassblowers in Murano guard their furnace recipes jealously.');
  const res = await captureUrl('/post');
  assert.equal(res.status, 201);
  const created = await res.json();
  assert.equal(created.kind, 'url');

  // The page changes (and then goes away) before or while extraction runs.
  page = article('Completely different words about submarines.');
  pageStatus = 500;

  const item = await waitForDone(app.baseUrl, created.id);
  assert.equal(item.status, 'done');
  assert.match(item.extracted_text, /Murano guard their furnace recipes/);
  assert.doesNotMatch(item.extracted_text, /submarines/);
  assert.doesNotMatch(item.extracted_text, /Copyright footer/);
  assert.equal(item.url, `${site.url}/post`);

  assert.equal((await fetch(`${app.baseUrl}/api/items/${created.id}/original`)).status, 404);
  pageStatus = 200;
});

test('capturing a URL whose content is unchanged is a duplicate', async () => {
  page = article('Tidal calendars of the Venetian lagoon.');
  const first = await (await captureUrl('/a')).json();
  const res = await captureUrl('/b');
  assert.equal(res.status, 200);
  const second = await res.json();
  assert.equal(second.duplicate, true);
  assert.equal(second.id, first.id);
});

test('page text is decoded with the charset the page declares, defaulting to UTF-8', async () => {
  const extracted = async (path) => {
    const created = await (await captureUrl(path)).json();
    return (await waitForDone(app.baseUrl, created.id)).extracted_text;
  };
  assert.match(await extracted('/latin1-meta'), /Café crème at the marché in Liège/);
  assert.match(await extracted('/latin1-header'), /Naïve résumé tips from Zürich/);
  page = article('Smørrebrød and crème brûlée, undeclared UTF-8.');
  assert.match(await extracted('/utf8'), /Smørrebrød and crème brûlée/);
});

test('a URL that serves a file instead of a web page is refused with a hint to upload it', async () => {
  const res = await captureUrl('/report.pdf');
  assert.equal(res.status, 415);
  assert.match((await res.json()).error, /application\/pdf.*upload/);
});

test('a page larger than the size cap is rejected without reading it all', async () => {
  const res = await captureUrl('/endless');
  assert.equal(res.status, 413);
  assert.match((await res.json()).error, /larger than/);
});

test('a page that stalls mid-body fails as a fetch error, not a server error', async () => {
  await assert.rejects(fetchPage(`${site.url}/stalls`, { timeoutMs: 300 }), (err) => {
    assert.ok(err instanceof CaptureError);
    assert.equal(err.status, 502);
    assert.match(err.message, /timed out/);
    return true;
  });
});

test('a failing or invalid URL is rejected and creates no item', async () => {
  const before = await (await fetch(`${app.baseUrl}/api/items`)).json();
  const missing = await captureUrl('/missing');
  assert.equal(missing.status, 502);
  assert.match((await missing.json()).error, /404/);

  const bad = await fetch(`${app.baseUrl}/api/capture`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ url: 'not a url' }),
  });
  assert.equal(bad.status, 400);

  const after = await (await fetch(`${app.baseUrl}/api/items`)).json();
  assert.equal(after.length, before.length);
});
