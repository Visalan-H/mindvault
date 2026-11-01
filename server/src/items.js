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
  const { rows } = await db.query(
    `SELECT s.id, s.kind, s.original_name, s.url, s.created_at,
            k.title, k.summary, k.tags, k.topics, k.extracted_text,
            (SELECT count(*)::int FROM chunks c WHERE c.source_id = s.id) AS chunk_count,
            ${LATEST_STATUS} AS status
       FROM sources s LEFT JOIN knowledge_items k ON k.source_id = s.id
      WHERE s.id = $1`,
    [id],
  );
  if (!rows[0]) return null;
  const attempts = await db.query(
    `SELECT id, status, attempt_number, error, started_at, finished_at
       FROM processing_attempts WHERE source_id = $1 ORDER BY id`,
    [id],
  );
  return { ...rows[0], tags: rows[0].tags ?? [], topics: rows[0].topics ?? [], attempts: attempts.rows };
}

// The stored file a Source was captured from; null for notes and URLs.
export async function getOriginal(db, id) {
  const { rows } = await db.query(
    'SELECT original_name, mime_type, storage_path FROM sources WHERE id = $1 AND storage_path IS NOT NULL',
    [id],
  );
  return rows[0] ?? null;
}
