import { toVectorLiteral } from './vector.js';

export const SEARCH_MODES = ['bm25', 'dense', 'hybrid'];
const LIST_SIZE = 50;
const RRF_K = 60;

const DONE = `EXISTS (SELECT 1 FROM processing_attempts a WHERE a.source_id = c.source_id AND a.status = 'done')`;

// Each list keeps one best chunk per item before taking the top LIST_SIZE. Cutting at
// chunk level let one long document fill every slot and push other items out.
const BM25_LIST = `
  SELECT id, source_id, ROW_NUMBER() OVER (ORDER BY score DESC, id) AS rank, score
    FROM (
      SELECT DISTINCT ON (c.source_id) c.id, c.source_id, paradedb.score(c.id) AS score
        FROM chunks c
       WHERE c.id @@@ paradedb.match('text', $1) AND ${DONE}
       ORDER BY c.source_id, paradedb.score(c.id) DESC, c.position
    ) best
   ORDER BY score DESC, id LIMIT ${LIST_SIZE}`;

// Dense fetches the DENSE_CANDIDATES nearest chunks and picks the best per item from
// those. A document with more chunks than that closer to the query than any other item
// can still crowd it out. On a small vault the planner skips HNSW and sorts every chunk
// exactly; on a large one the HNSW scan stops at hnsw.max_scan_tuples (default 20,000),
// so a selective done filter can leave fewer candidates than the limit.
const DENSE_CANDIDATES = 1000;
const denseList = (v) => `
  SELECT id, source_id, ROW_NUMBER() OVER (ORDER BY dist, id) AS rank, 1 - dist AS score
    FROM (
      SELECT DISTINCT ON (source_id) id, source_id, dist
        FROM (
          SELECT c.id, c.source_id, c.position, c.embedding <=> ${v}::vector AS dist
            FROM chunks c
           WHERE c.embedding IS NOT NULL AND ${DONE}
           ORDER BY c.embedding <=> ${v}::vector LIMIT ${DENSE_CANDIDATES}
        ) nearest
       WHERE 1 - dist > 0
       ORDER BY source_id, dist, position
    ) best
   ORDER BY dist, id LIMIT ${LIST_SIZE}`;

// Ranked lists per mode, one chunk per item; every variant yields (chunk_id, score).
// Hybrid fuses on the item, since bm25 and dense can pick different best chunks of it;
// the snippet comes from the bm25 chunk when there is one.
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
              FROM bm25 b FULL OUTER JOIN dense d ON d.source_id = b.source_id`,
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
  // When the planner uses HNSW, a plain scan returns at most ef_search rows (default 40)
  // and the done filter can drop more, so widen it and let it iterate toward the limit.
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
