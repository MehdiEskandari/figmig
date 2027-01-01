-- Manual sort order for documents within a workspace's file grid.
-- Higher = appears earlier (sort DESC). Defaults to 0 so existing
-- rows fall back to the implicit created_at ordering at the row
-- level we already use.
ALTER TABLE documents
    ADD COLUMN sort_order INT NOT NULL DEFAULT 0;

CREATE INDEX documents_workspace_sort_idx
    ON documents (workspace_id, sort_order DESC, created_at DESC)
    WHERE deleted_at IS NULL;
