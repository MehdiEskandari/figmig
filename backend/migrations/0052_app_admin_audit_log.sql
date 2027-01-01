-- Product-owner administration audit log.
--
-- This is intentionally separate from workspace_audit_log. Product-owner
-- actions can target users, workspaces, documents, jobs, or system-wide
-- security state, so there is no single workspace foreign key that can own
-- every record. Target identifiers remain text to support both UUID-backed
-- resources and system scopes such as "all-user-sessions".

CREATE TABLE app_admin_audit_log (
    id           UUID        PRIMARY KEY,
    actor_label  TEXT        NOT NULL,
    action       TEXT        NOT NULL,
    target_type  TEXT        NOT NULL,
    target_id    TEXT,
    target_label TEXT,
    note         TEXT,
    metadata     JSONB       NOT NULL DEFAULT '{}'::jsonb,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX app_admin_audit_log_created_idx
    ON app_admin_audit_log (created_at DESC);

CREATE INDEX app_admin_audit_log_action_idx
    ON app_admin_audit_log (action, created_at DESC);

CREATE INDEX app_admin_audit_log_target_idx
    ON app_admin_audit_log (target_type, target_id, created_at DESC);
