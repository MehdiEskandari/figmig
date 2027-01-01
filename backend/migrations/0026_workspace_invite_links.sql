-- Per-workspace generic invite link (separate from the email-targeted
-- `workspace_invites` table which is one-row-per-email). One active
-- link per (workspace_id, role) at a time. Anyone with the link who
-- isn't already a member joins the workspace at the link's role.
CREATE TABLE workspace_invite_links (
    id              UUID PRIMARY KEY,
    workspace_id    UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    role            TEXT NOT NULL CHECK (role IN ('editor','viewer')),
    token_hash      TEXT NOT NULL UNIQUE,
    token_prefix    TEXT NOT NULL,
    created_by      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    enabled         BOOLEAN NOT NULL DEFAULT TRUE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    rotated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX workspace_invite_links_active_idx
    ON workspace_invite_links (workspace_id, role)
    WHERE enabled = TRUE;
