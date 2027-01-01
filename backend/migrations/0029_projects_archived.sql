-- 0029: archived flag on projects.
--
-- A project moves to the "Archived" section in the files-app sidebar
-- when this timestamp is non-null. Distinct from `deleted_at`: archived
-- projects are still listed (under the collapsed Archived section),
-- their files still resolve, and the project can be restored by clearing
-- the column. Deleted projects stay hidden as before.
--
-- The partial index supports the common list query
-- `WHERE workspace_id = $1 AND deleted_at IS NULL` with an optional
-- `archived_at IS NULL` filter when the default `include_archived=false`
-- is in effect.
ALTER TABLE projects
    ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS projects_workspace_archived_idx
    ON projects (workspace_id, archived_at)
    WHERE deleted_at IS NULL;
