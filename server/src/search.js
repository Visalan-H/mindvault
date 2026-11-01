import { toVectorLiteral } from './vector.js';

export const SEARCH_MODES = ['bm25', 'dense', 'hybrid'];
const LIST_SIZE = 50;
const RRF_K = 60;

const DONE = `EXISTS (SELECT 1 FROM processing_attempts a WHERE a.source_id = c.source_id AND a.status = 'done')`;

const BM25_LIST = `
  SELECT c.id, ROW_NUMBER() OVER (ORDER BY paradedb.score(c.id) DESC) AS rank,
         paradedb.score(c.id) AS score
    FROM chunks c
   WHERE c.id @@@ paradedb.match('text', $1) AND ${DONE}
   ORDER BY paradedb.score(c.id) DESC LIMIT ${LIST_SIZE}`;

const denseList = (v) => `
  SELECT c.id, ROW_NUMBER() OVER (ORDER BY c.embedding <=> ${v}::vector) AS rank,
         1 - (c.embedding <=> ${v}::vector) AS score
    FROM chunks c
   WHERE c.embedding IS NOT NULL AND ${DONE}
     AND 1 - (c.embedding <=> ${v}::vector) > 0
   ORDER BY c.embedding <=> ${v}::vector LIMIT ${LIST_SIZE}`;

// Ranked chunk lists per mode; every variant yields (chunk_id, score).
function chunkScores(mode, hasVector) {
  if (mode === 'bm25') return { sql: `WITH ranked AS (${BM25_LIST}) SELECT id, score FROM ranked`, bm25: true, dense: false };
  if (mode === 'dense') return { sql: `WITH ranked AS (${denseList('$1')}) SELECT id, score FROM ranked`, bm25: false, dense: true };
  const parts = [`bm25 AS (${BM25_LIST})`];
  if (hasVector) {
    parts.push(`dense AS (${denseList('$2')})`);
    return {
      sql: `WITH ${parts.join(', ')}
            SELECT COALESCE(b.id, d.id) AS id,
                   COALESCE(1.0 / (${RRF_K} + b.rank), 0) + COALESCE(1.0 / (${RRF_K} + d.rank), 0) AS score
              FROM bm25 b FULL OUTER JOIN dense d ON d.id = b.id`,
      bm25: true,
      dense: true,
    };
  }
  return {
    sql: `WITH ${parts.join(', ')} SELECT id, 1.0 / (${RRF_K} + rank) AS score FROM bm25`,
    bm25: true,
    dense: false,
  };
}

export async function search(db, embedder, query, mode) {
  let vector = null;
  if (mode !== 'bm25') {
    const v = await embedder.embedQuery(query);
    // A zero vector has no direction, so dense retrieval has nothing to say.
    if (v.some((x) => x !== 0)) vector = toVectorLiteral(v);
  }
  if (mode === 'dense' && !vector) return [];

  const plan = chunkScores(mode, Boolean(vector));
  const sql = `
    WITH scored AS (${plan.sql}),
    best AS (
      SELECT DISTINCT ON (c.source_id) c.source_id, c.text AS snippet, s.score
        FROM scored s JOIN chunks c ON c.id = s.id
       ORDER BY c.source_id, s.score DESC, c.position
    )
    SELECT k.source_id AS id, k.title, src.kind, k.summary, k.tags, b.snippet, b.score::float8 AS score
      FROM best b
      JOIN knowledge_items k ON k.source_id = b.source_id
      JOIN sources src ON src.id = b.source_id
     ORDER BY b.score DESC, k.source_id DESC
     LIMIT ${LIST_SIZE}`;
  // Dense-only binds just the vector as $1; hybrid binds the query text then the vector.
  const params = mode === 'dense' ? [vector] : plan.dense ? [query, vector] : [query];
  if (!plan.dense) return (await db.query(sql, params)).rows;
  // HNSW returns at most ef_search rows (default 40) and filters can drop more,
  // so widen the scan to keep the dense list at its full 50.
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    await client.query('SET LOCAL hnsw.ef_search = 200');
    await client.query("SET LOCAL hnsw.iterative_scan = 'strict_order'");
    const { rows } = await client.query(sql, params);
    await client.query('COMMIT');
    return rows;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
