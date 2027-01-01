-- Workspace-scoped third-party plugin registry (M0+ — minimal install
-- record). One row per (workspace, plugin) install — admins POST to
-- /v1/workspaces/{id}/plugins to drop a row, PATCH to flip `enabled`,
-- and DELETE to uninstall. The plugin host app (apps/plugin_app/)
-- fetches the manifest JSON at `manifest_url`, validates a few fields,
-- and renders the plugin's `entry_html` inside an `allow-scripts`-only
-- sandbox iframe. `permissions` is the capability list the manifest
-- declared (jsonb so future capability dispatch can pattern-match
-- without a migration); `installed_by` is the admin who clicked
-- "Install" so the audit log can attribute the row back to a person.
--
-- ON DELETE CASCADE on both FKs keeps the table tidy when a workspace
-- is dropped or the installing admin is hard-deleted — neither case
-- needs the plugin row to survive.

CREATE TABLE workspace_plugins (
    id              UUID PRIMARY KEY,
    workspace_id    UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    name            TEXT NOT NULL,
    manifest_url    TEXT NOT NULL,
    version         TEXT NOT NULL,
    enabled         BOOLEAN NOT NULL DEFAULT TRUE,
    installed_by    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    permissions     JSONB NOT NULL DEFAULT '[]'::jsonb,
    installed_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX workspace_plugins_workspace_idx ON workspace_plugins (workspace_id);
