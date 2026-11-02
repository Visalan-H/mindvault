import { unlink } from 'node:fs/promises';
import { resolveStored } from './storage.js';

// Latest attempt status per source, used by both list and detail.
const LATEST_STATUS = `(SELECT a.status FROM processing_attempts a
                         WHERE a.source_id = s.id ORDER BY a.id DESC LIMIT 1)`;

export async function listItems(db, limit = 50) {
  const { rows } = await db.query(
    `SELECT s.id, s.kind, k.title, ${LATEST_STATUS} AS status, s.created_at
       FROM sources s LEFT JOIN knowledge_items k ON k.source_id = s.id
      ORDER BY s.created_at DESC, s.id DESC
      LIMIT $1`,
    [limit],
  );
  return rows;
}

export async function getItem(db, id) {
  const client = await db.connect();
  try {
    // Both reads share one snapshot, so the status agrees with the attempts while the worker commits.
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const { rows } = await client.query(
      `SELECT s.id, s.kind, s.original_name, s.url, s.created_at,
              k.title, k.summary, k.tags, k.topics, k.extracted_text,
              (SELECT count(*)::int FROM chunks c WHERE c.source_id = s.id) AS chunk_count,
              ${LATEST_STATUS} AS status
         FROM sources s LEFT JOIN knowledge_items k ON k.source_id = s.id
        WHERE s.id = $1`,
      [id],
    );
    const attempts = rows[0]
      ? await client.query(
          `SELECT id, status, attempt_number, error, started_at, finished_at
             FROM processing_attempts WHERE source_id = $1 ORDER BY id`,
          [id],
        )
      : null;
    await client.query('COMMIT');
    if (!rows[0]) return null;
    return { ...rows[0], tags: rows[0].tags ?? [], topics: rows[0].topics ?? [], attempts: attempts.rows };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

// The stored file a Source was captured from; null for notes and URLs.
export async function getOriginal(db, id) {
  const { rows } = await db.query(
    'SELECT original_name, mime_type, storage_path FROM sources WHERE id = $1 AND storage_path IS NOT NULL',
    [id],
  );
  return rows[0] ?? null;
}

const RELATED_LIMIT = 5;

// Nearest Knowledge Items by item embedding. Returns null for an unknown id and
// [] when the item has not been processed yet.
export async function getRelated(db, id) {
  const target = await db.query(
    `SELECT k.embedding::text AS embedding, s.id
       FROM sources s LEFT JOIN knowledge_items k ON k.source_id = s.id
      WHERE s.id = $1`,
    [id],
  );
  if (!target.rows[0]) return null;
  const embedding = target.rows[0].embedding;
  if (!embedding) return [];

  const client = await db.connect();
  try {
    await client.query('BEGIN');
    // HNSW yields at most ef_search rows before the filters below drop any.
    await client.query('SET LOCAL hnsw.ef_search = 200');
    await client.query("SET LOCAL hnsw.iterative_scan = 'strict_order'");
    const { rows } = await client.query(
      `SELECT k.source_id AS id, k.title, src.kind, k.summary, k.tags,
              (1 - (k.embedding <=> $2::vector))::float8 AS score
         FROM knowledge_items k JOIN sources src ON src.id = k.source_id
        WHERE k.source_id <> $1 AND k.embedding IS NOT NULL
          AND EXISTS (SELECT 1 FROM processing_attempts a WHERE a.source_id = k.source_id AND a.status = 'done')
        ORDER BY k.embedding <=> $2::vector, k.source_id
        LIMIT ${RELATED_LIMIT}`,
      [id, embedding],
    );
    await client.query('COMMIT');
    return rows;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

// Removes the Source (cascading to snapshots, attempts, item and chunks) and its stored files.
// Returns false if the id is unknown.
export async function deleteItem(db, storageDir, id) {
  const client = await db.connect();
  let paths;
  try {
    await client.query('BEGIN');
    const found = await client.query(
      `SELECT s.storage_path, sn.storage_path AS snapshot_path, sn.html_path, sn.text_path
         FROM sources s LEFT JOIN snapshots sn ON sn.source_id = s.id
        WHERE s.id = $1 FOR UPDATE OF s`,
      [id],
    );
    if (found.rowCount === 0) {
      await client.query('ROLLBACK');
      return false;
    }
    paths = new Set(found.rows.flatMap((r) => [r.storage_path, r.snapshot_path, r.html_path, r.text_path]));
    paths.delete(null);
    await client.query('DELETE FROM sources WHERE id = $1', [id]);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }

  for (const stored of paths) {
    const { rows } = await db.query(
      `SELECT 1 FROM sources WHERE storage_path = $1
       UNION ALL SELECT 1 FROM snapshots WHERE $1 IN (storage_path, html_path, text_path) LIMIT 1`,
      [stored],
    );
    if (rows.length > 0) continue;
    await unlink(resolveStored(storageDir, stored)).catch((err) => {
      if (err.code !== 'ENOENT') throw err;
    });
  }
  return true;
}
