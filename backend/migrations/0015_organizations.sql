-- M14.x: Organizations — a tenant above the workspace layer.
--
-- One org can own many workspaces. A user can be a member of N
-- orgs with a per-org role. Existing workspaces stay free-
-- floating (organization_id NULL) and continue to work; orgs
-- are opt-in.
--
-- The /files page surfaces orgs via the "All organizations"
-- filter chip — selecting an org limits the doc list to
-- workspaces owned by that org. Workspace-level membership
-- stays the source of truth for per-workspace access; the
-- org membership only gates which orgs you can SEE in the
-- chip.

CREATE TABLE organizations (
    id         UUID        PRIMARY KEY,
    name       TEXT        NOT NULL,
    slug       TEXT        UNIQUE NOT NULL,
    owner_user_id UUID     NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    deleted_at TIMESTAMPTZ
);

CREATE INDEX organizations_owner_idx
    ON organizations (owner_user_id)
    WHERE deleted_at IS NULL;

CREATE TABLE organization_members (
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role            TEXT NOT NULL CHECK (role IN ('owner','admin','member')),
    added_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (organization_id, user_id)
);

CREATE INDEX organization_members_user_idx
    ON organization_members (user_id);

-- Existing workspaces are NOT-IN-ORG by default.
ALTER TABLE workspaces
    ADD COLUMN organization_id UUID REFERENCES organizations(id) ON DELETE SET NULL;

CREATE INDEX workspaces_organization_idx
    ON workspaces (organization_id)
    WHERE deleted_at IS NULL AND organization_id IS NOT NULL;
