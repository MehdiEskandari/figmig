-- Document CONTENT (text inside the file) full-text search. Sibling
-- of `name_fts` (migration 0028) but indexes the body text rather
-- than the filename so the files-page "find by content" surface can
-- locate docs by what their layers say, not just what the user
-- titled them.
--
-- `text_content` is a plain TEXT column that a future worker pass
-- will populate from `document_snapshots` (walks the Y.Doc, harvests
-- every text run, concatenates with spaces). On existing rows it
-- stays NULL until that worker ships — queries against the content
-- column will return empty for unindexed docs.
--
-- The generated tsvector uses the 'simple' config (no stemming) to
-- mirror `name_fts` so the combined search ordering stays
-- predictable. The GIN index covers the @@ lookup the API issues
-- via `to_tsquery('simple', $N)`.
ALTER TABLE documents
    ADD COLUMN IF NOT EXISTS text_content TEXT,
    ADD COLUMN IF NOT EXISTS text_content_fts tsvector
        GENERATED ALWAYS AS (to_tsvector('simple', coalesce(text_content, ''))) STORED;

CREATE INDEX IF NOT EXISTS documents_text_content_fts_idx
    ON documents USING GIN (text_content_fts);
