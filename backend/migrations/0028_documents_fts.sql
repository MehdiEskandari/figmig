-- Generated tsvector column for fast ranked search on document
-- names. Using 'simple' config (no stemming) so partial matches
-- like "navigat" against "Navigation" still rank — Figma names are
-- short proper-noun-ish strings, not paragraphs.
ALTER TABLE documents
    ADD COLUMN IF NOT EXISTS name_fts tsvector
    GENERATED ALWAYS AS (to_tsvector('simple', coalesce(name, ''))) STORED;

CREATE INDEX IF NOT EXISTS documents_name_fts_idx
    ON documents USING GIN (name_fts);
