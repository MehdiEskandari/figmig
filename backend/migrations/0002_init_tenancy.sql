-- Tenancy: workspaces, workspace members, projects.
-- See ARCHITECTURE §10.1. UUIDv7 primary keys; soft-delete via deleted_at.
-- workspace_id appears on every workspace-scoped table.

CREATE TABLE workspaces (
    id           UUID        PRIMARY KEY,
    name         TEXT        NOT NULL,
    plan         TEXT        NOT NULL DEFAULT 'free',
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    deleted_at   TIMESTAMPTZ
);
CREATE INDEX workspaces_live_idx ON workspaces (created_at DESC) WHERE deleted_at IS NULL;

-- Workspace roles (text — no enum so we can add roles without a migration):
--   owner   — full control, can transfer ownership, delete workspace
--   admin   — manage members, projects, documents
--   editor  — create / edit projects + documents
--   viewer  — read-only
CREATE TABLE workspace_members (
    workspace_id UUID        NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    user_id      UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role         TEXT        NOT NULL CHECK (role IN ('owner', 'admin', 'editor', 'viewer')),
    added_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (workspace_id, user_id)
);
CREATE INDEX workspace_members_user_id_idx ON workspace_members (user_id);

CREATE TABLE projects (
    id            UUID        PRIMARY KEY,
    workspace_id  UUID        NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    name          TEXT        NOT NULL,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    deleted_at    TIMESTAMPTZ
);
CREATE INDEX projects_workspace_live_idx
    ON projects (workspace_id, created_at DESC)
    WHERE deleted_at IS NULL;
