-- Notification source filtering (N1) + decline-workspace button (N3)
-- both need each notification to identify the workspace it
-- originated from. The column is nullable because:
--   1) backfilling existing rows would require a doc-join on every
--      historical notification, and absent-workspace == "not
--      filterable" is fine for legacy data
--   2) some future notification kinds may not be workspace-scoped
--      (e.g. account-wide security alerts)
-- New producers stamp it explicitly; the list endpoint accepts
-- ?workspace=<uuid> and filters with a simple equality predicate.
ALTER TABLE notifications
    ADD COLUMN workspace_id UUID REFERENCES workspaces(id) ON DELETE CASCADE;

CREATE INDEX notifications_user_workspace_idx
    ON notifications (user_id, workspace_id);
