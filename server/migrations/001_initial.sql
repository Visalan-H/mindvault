CREATE EXTENSION IF NOT EXISTS pg_search;
CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE sources (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('pdf', 'image', 'docx', 'sheet', 'url', 'note')),
  original_name text,
  mime_type text,
  url text,
  storage_path text,
  note_text text,
  content_hash text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE snapshots (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  source_id bigint NOT NULL REFERENCES sources (id) ON DELETE CASCADE,
  storage_path text,
  html_path text,
  text_path text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX snapshots_source_id ON snapshots (source_id);

CREATE TABLE processing_attempts (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  source_id bigint NOT NULL REFERENCES sources (id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'done', 'failed')),
  attempt_number int NOT NULL DEFAULT 1,
  error text,
  locked_at timestamptz,
  run_after timestamptz NOT NULL DEFAULT now(),
  started_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX processing_attempts_source_id ON processing_attempts (source_id);
CREATE INDEX processing_attempts_queue ON processing_attempts (status, run_after);

CREATE TABLE knowledge_items (
  source_id bigint PRIMARY KEY REFERENCES sources (id) ON DELETE CASCADE,
  title text,
  summary text,
  tags text[] NOT NULL DEFAULT '{}',
  topics text[] NOT NULL DEFAULT '{}',
  extracted_text text,
  embedding vector(768),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX knowledge_items_embedding ON knowledge_items USING hnsw (embedding vector_cosine_ops);

CREATE TABLE chunks (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  source_id bigint NOT NULL REFERENCES knowledge_items (source_id) ON DELETE CASCADE,
  position int NOT NULL,
  text text NOT NULL,
  embedding vector(768)
);
CREATE INDEX chunks_source_id ON chunks (source_id);
CREATE INDEX chunks_bm25 ON chunks USING bm25 (id, text) WITH (key_field = 'id');
CREATE INDEX chunks_embedding ON chunks USING hnsw (embedding vector_cosine_ops);
