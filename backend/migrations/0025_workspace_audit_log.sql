-- Persistent workspace audit log. Surfaces in the admin Activity
-- panel (frontend wire is a separate task). All actions that
-- materially affect a workspace's state should write a row here.
--
-- target_type is an open string ("document" | "member" | "project"
-- | "workspace" | "share" | "billing" | …) — we don't enforce a
-- check constraint because the universe grows fast and is owned by
-- the writing handler, not the schema.
CREATE TABLE workspace_audit_log (
    id            UUID PRIMARY KEY,
    workspace_id  UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    actor_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    action        TEXT NOT NULL,            -- e.g. "document.created"
    target_type   TEXT NOT NULL,
    target_id     UUID,                     -- nullable for workspace-scope ops
    note          TEXT,                     -- short free-form context
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX workspace_audit_log_by_workspace_idx
    ON workspace_audit_log (workspace_id, created_at DESC);
CREATE INDEX workspace_audit_log_by_actor_idx
    ON workspace_audit_log (actor_user_id, created_at DESC);
