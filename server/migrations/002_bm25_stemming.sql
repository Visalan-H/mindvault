-- BM25 matched exact word forms only, so "invoices" missed a chunk that says "invoice".
-- Rebuild the index with the same unicode_words tokenizer plus the English stemmer.
-- paradedb.match runs the query through the field's tokenizer, so queries are stemmed too.
DROP INDEX chunks_bm25;
CREATE INDEX chunks_bm25 ON chunks USING bm25 (id, (text::pdb.unicode_words('stemmer=english')));
