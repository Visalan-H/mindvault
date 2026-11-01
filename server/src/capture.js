import { createHash } from 'node:crypto';

export class CaptureError extends Error {}

const sha256 = (data) => createHash('sha256').update(data).digest('hex');

// Turns a request into a description of the Source to create. Multipart and URL
// input become further branches here; each yields { kind, contentHash, ...fields }.
export async function readCaptureInput(req) {
  const body = req.body ?? {};
  if (typeof body.note === 'string') {
    if (!body.note.trim()) throw new CaptureError('Note is empty');
    return { kind: 'note', contentHash: sha256(body.note), noteText: body.note };
  }
  throw new CaptureError('Provide a note');
}

// Creates Source, Snapshot and a queued Processing Attempt in one transaction.
// Returns { source, duplicate }.
export async function saveCapture(db, input) {
  const existing = await findByHash(db, input.contentHash);
  if (existing) return { source: existing, duplicate: true };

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
    await client.query(`INSERT INTO snapshots (source_id, storage_path) VALUES ($1, $2)`, [
      source.id,
      input.storagePath ?? null,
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
