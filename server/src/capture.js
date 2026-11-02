import { createHash } from 'node:crypto';

import multer from 'multer';
import { CaptureError } from './capture-error.js';
import { detectFileKind } from './file-kinds.js';
import { storeBytes } from './storage.js';
import { stripNul } from './text.js';
import { fetchPage } from './url-fetch.js';

export { CaptureError };

const sha256 = (data) => createHash('sha256').update(data).digest('hex');

const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_UPLOAD_BYTES } }).single('file');
const parseMultipart = (req) =>
  new Promise((resolve, reject) => upload(req, null, (err) => (err ? reject(err) : resolve())));

// Turns a request into a description of the Source to create. Each branch yields
// { kind, contentHash, ...fields }. File and Snapshot bytes are written by saveCapture.
export async function readCaptureInput(req) {
  if (req.is('multipart/form-data')) {
    try {
      await parseMultipart(req);
    } catch (err) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        throw new CaptureError(`File is larger than ${MAX_UPLOAD_BYTES / 1024 / 1024} MB`, 413);
      }
      throw new CaptureError(err.message);
    }
    const file = req.file;
    if (!file) throw new CaptureError('Missing "file" field');
    // Multer decodes header filenames as latin1.
    const originalName = Buffer.from(file.originalname, 'latin1').toString('utf8');
    const detected = detectFileKind(originalName, file.mimetype);
    if (!detected) throw new CaptureError(`Unsupported file type: ${originalName}`);
    const contentHash = sha256(file.buffer);
    return {
      kind: detected.kind,
      contentHash,
      originalName,
      mimeType: detected.mimeType,
      fileBytes: file.buffer,
      storageName: `${contentHash}${detected.ext}`,
    };
  }
  const body = req.body ?? {};
  if (typeof body.note === 'string') {
    const note = stripNul(body.note);
    if (!note.trim()) throw new CaptureError('Note is empty');
    return { kind: 'note', contentHash: sha256(note), noteText: note };
  }
  if (typeof body.url === 'string') {
    const page = await fetchPage(body.url.trim());
    // Hashing the fetched HTML (not the URL) keeps "duplicate" meaningful: the same
    // page content is the same Source, while a page that changed since is a new one.
    const contentHash = sha256(page.html);
    return {
      kind: 'url',
      contentHash,
      url: page.url,
      // Keeps the charset parameter, which the extractor needs to decode the snapshot.
      mimeType: page.contentType,
      htmlBytes: page.html,
      htmlName: `${contentHash}.html`,
    };
  }
  throw new CaptureError('Provide a file, url or note');
}

// Creates Source, Snapshot and a queued Processing Attempt in one transaction.
// Returns { source, duplicate }.
export async function saveCapture(db, storageDir, input) {
  const existing = await findByHash(db, input.contentHash);
  if (existing) return { source: existing, duplicate: true };

  // Bytes are named by hash, so a failed insert leaves at most an inert file behind.
  if (input.fileBytes) input.storagePath = await storeBytes(storageDir, input.storageName, input.fileBytes);
  if (input.htmlBytes) input.htmlPath = await storeBytes(storageDir, input.htmlName, input.htmlBytes);

  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(
      `INSERT INTO sources (kind, original_name, mime_type, url, storage_path, note_text, content_hash)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [
        input.kind,
        input.originalName ?? null,
        input.mimeType ?? null,
        input.url ?? null,
        input.storagePath ?? null,
        input.noteText ?? null,
        input.contentHash,
      ],
    );
    const source = rows[0];
    await client.query(`INSERT INTO snapshots (source_id, storage_path, html_path) VALUES ($1, $2, $3)`, [
      source.id,
      input.storagePath ?? null,
      input.htmlPath ?? null,
    ]);
    await client.query(`INSERT INTO processing_attempts (source_id) VALUES ($1)`, [source.id]);
    await client.query('COMMIT');
    return { source, duplicate: false };
  } catch (err) {
    await client.query('ROLLBACK');
    // A concurrent capture of the same content won the race.
    if (err.code === '23505') {
      const winner = await findByHash(db, input.contentHash);
      if (winner) return { source: winner, duplicate: true };
    }
    throw err;
  } finally {
    client.release();
  }
}

async function findByHash(db, hash) {
  const { rows } = await db.query('SELECT * FROM sources WHERE content_hash = $1', [hash]);
  return rows[0] ?? null;
}
