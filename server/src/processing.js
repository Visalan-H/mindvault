import { chunkText } from './chunker.js';
import { extractText } from './extractors/index.js';
import { meanVector, toVectorLiteral } from './vector.js';

// Atomically claims the oldest runnable queued attempt, or returns null.
export async function claimAttempt(db) {
  const { rows } = await db.query(
    `UPDATE processing_attempts
        SET status = 'running', locked_at = now(), started_at = now()
      WHERE id = (
        SELECT id FROM processing_attempts
         WHERE status = 'queued' AND run_after <= now()
         ORDER BY run_after, id
         LIMIT 1
         FOR UPDATE SKIP LOCKED
      )
      RETURNING id, source_id`,
  );
  return rows[0] ?? null;
}

// Runs one claimed attempt to completion, recording success or failure.
export async function processAttempt(deps, attempt) {
  const { db } = deps;
  try {
    await runPipeline(deps, attempt);
  } catch (err) {
    await markFailed(db, attempt, err);
  }
}

async function runPipeline({ db, embedder, llm, storageDir }, attempt) {
  const source = (await db.query('SELECT * FROM sources WHERE id = $1', [attempt.source_id])).rows[0];
  if (!source) throw new Error('Source no longer exists');
  const snapshot = (
    await db.query('SELECT * FROM snapshots WHERE source_id = $1 ORDER BY id LIMIT 1', [source.id])
  ).rows[0];

  const { text } = await extractText({ source, snapshot, storageDir, llm });
  const pieces = chunkText(text ?? '');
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

// Seam for automatic retry with backoff: queue the next attempt here.
async function markFailed(db, attempt, err) {
  await db.query(
    `UPDATE processing_attempts SET status = 'failed', error = $2, finished_at = now() WHERE id = $1`,
    [attempt.id, err.message ?? String(err)],
  );
}
