import { chunkText } from './chunker.js';
import { extractText } from './extractors/index.js';
import { stripNul } from './text.js';
import { meanVector, toVectorLiteral } from './vector.js';

export const DEFAULTS = { maxAttempts: 3, backoffBaseMs: 30000, staleLockMs: 5 * 60 * 1000 };

// Atomically claims the oldest runnable queued attempt, or returns null.
// An attempt left running past staleLockMs (a crashed worker) is reclaimed in place:
// the same row is re-locked, so attempt numbering and history stay unchanged.
export async function claimAttempt(db, { staleLockMs = DEFAULTS.staleLockMs } = {}) {
  const { rows } = await db.query(
    `UPDATE processing_attempts
        SET status = 'running', locked_at = now(), started_at = now()
      WHERE id = (
        SELECT id FROM processing_attempts
         WHERE (status = 'queued' AND run_after <= now())
            OR (status = 'running' AND locked_at < now() - $1 * interval '1 millisecond')
         ORDER BY run_after, id
         LIMIT 1
         FOR UPDATE SKIP LOCKED
      )
      RETURNING id, source_id, attempt_number`,
    [staleLockMs],
  );
  return rows[0] ?? null;
}

// Runs one claimed attempt to completion, recording success or failure.
export async function processAttempt(deps, attempt, options = {}) {
  try {
    await runPipeline(deps, attempt);
  } catch (err) {
    await markFailed(deps.db, attempt, err, { ...DEFAULTS, ...options });
  }
}

async function runPipeline({ db, embedder, llm, storageDir }, attempt) {
  const source = (await db.query('SELECT * FROM sources WHERE id = $1', [attempt.source_id])).rows[0];
  if (!source) throw new Error('Source no longer exists');
  const snapshot = (
    await db.query('SELECT * FROM snapshots WHERE source_id = $1 ORDER BY id LIMIT 1', [source.id])
  ).rows[0];

  const text = stripNul((await extractText({ source, snapshot, storageDir, llm })).text ?? '');
  const pieces = chunkText(text);
  if (pieces.length === 0) throw new Error('No text could be extracted');

  const vectors = await embedder.embedDocuments(pieces);
  const metadata = await llm.generateMetadata(text);

  const client = await db.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `INSERT INTO knowledge_items (source_id, title, summary, tags, topics, extracted_text, embedding, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, now())
       ON CONFLICT (source_id) DO UPDATE
         SET title = EXCLUDED.title, summary = EXCLUDED.summary, tags = EXCLUDED.tags,
             topics = EXCLUDED.topics, extracted_text = EXCLUDED.extracted_text,
             embedding = EXCLUDED.embedding, updated_at = now()`,
      [
        source.id,
        metadata.title ?? null,
        metadata.summary ?? null,
        metadata.tags ?? [],
        metadata.topics ?? [],
        text,
        toVectorLiteral(meanVector(vectors)),
      ],
    );
    await client.query('DELETE FROM chunks WHERE source_id = $1', [source.id]);
    for (let i = 0; i < pieces.length; i++) {
      await client.query(
        'INSERT INTO chunks (source_id, position, text, embedding) VALUES ($1, $2, $3, $4)',
        [source.id, i, pieces[i], toVectorLiteral(vectors[i])],
      );
    }
    await client.query(
      `UPDATE processing_attempts SET status = 'done', error = NULL, finished_at = now() WHERE id = $1`,
      [attempt.id],
    );
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

// Records the failure and, in the same transaction, queues the next attempt with
// exponential backoff until maxAttempts is reached.
async function markFailed(db, attempt, err, { maxAttempts, backoffBaseMs }) {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `UPDATE processing_attempts SET status = 'failed', error = $2, finished_at = now() WHERE id = $1`,
      [attempt.id, err.message ?? String(err)],
    );
    if (attempt.attempt_number < maxAttempts) {
      await client.query(
        `INSERT INTO processing_attempts (source_id, attempt_number, run_after)
         VALUES ($1, $2, now() + $3 * interval '1 millisecond')`,
        [attempt.source_id, attempt.attempt_number + 1, backoffBaseMs * 2 ** (attempt.attempt_number - 1)],
      );
    }
    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK');
    // The Source was deleted while this attempt ran; there is nothing left to record.
    if (e.code === '23503') return;
    throw e;
  } finally {
    client.release();
  }
}

// Queues a fresh attempt regardless of how many came before.
// Returns null if the source is unknown, or { conflict: true } if one is already queued or running.
export async function queueRetry(db, sourceId) {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    // Locking the source serialises concurrent retries.
    const source = await client.query('SELECT id FROM sources WHERE id = $1 FOR UPDATE', [sourceId]);
    if (source.rowCount === 0) {
      await client.query('ROLLBACK');
      return null;
    }
    const { rows } = await client.query(
      `SELECT count(*)::int AS active
         FROM processing_attempts WHERE source_id = $1 AND status IN ('queued', 'running')`,
      [sourceId],
    );
    if (rows[0].active > 0) {
      await client.query('ROLLBACK');
      return { conflict: true };
    }
    const next = await client.query(
      `INSERT INTO processing_attempts (source_id, attempt_number)
       VALUES ($1, COALESCE((SELECT max(attempt_number) FROM processing_attempts WHERE source_id = $1), 0) + 1)
       RETURNING id, attempt_number`,
      [sourceId],
    );
    await client.query('COMMIT');
    return next.rows[0];
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}
