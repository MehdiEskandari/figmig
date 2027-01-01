-- 0035: document kind ("design" vs FigJam-style "board").
--
-- Both kinds share the same documents row (workspace anchoring,
-- ACLs, comments, tags, trash, snapshots, etc.) — only the
-- viewer that bootstraps them differs. The CHECK keeps the
-- column closed to those two values for now; future kinds
-- (e.g. "slides") would extend the constraint via a follow-up
-- migration.
--
-- DEFAULT 'design' so every pre-existing row keeps its current
-- behaviour and `INSERT … VALUES (…)` callers that don't yet
-- name the column still produce valid rows.

ALTER TABLE documents
    ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'design'
        CHECK (kind IN ('design','board'));

-- Backs the files-page sidebar split between Design and Board
-- documents. Partial on deleted_at IS NULL because the listing
-- code already filters out trashed rows on the hot path.
CREATE INDEX IF NOT EXISTS documents_workspace_kind_idx
    ON documents (workspace_id, kind)
    WHERE deleted_at IS NULL;
