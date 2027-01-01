-- 0039: track the source-document lineage for `POST /v1/documents/{id}/fork`.
--
-- Fork is a sibling of duplicate, but the fork relationship survives:
-- the new row keeps a pointer to the source so the files page can
-- render "Forked from <name>" attribution and admin tooling can build
-- a lineage graph. `ON DELETE SET NULL` so deleting the source doesn't
-- cascade-purge every fork — the attribution simply detaches.
--
-- Partial index because the column is NULL on the vast majority of
-- rows (every non-forked doc). Lets queries like
-- `WHERE forked_from_document_id = $1` (e.g. "list every fork of this
-- doc" or admin lineage walks) hit a compact index without bloating
-- the documents table footprint.

ALTER TABLE documents
    ADD COLUMN IF NOT EXISTS forked_from_document_id UUID
        REFERENCES documents(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS documents_forked_from_idx
    ON documents (forked_from_document_id)
    WHERE forked_from_document_id IS NOT NULL;
