-- Workspace member groups + document-group ACL.
--
-- Lets admins bundle members of a workspace into named groups
-- ("Design Team", "Marketing", "External Contractors", …) and then
-- grant document access to a *group* in one click instead of
-- shotgunning per-user ACL rows. The downstream effect: when a new
-- member joins the group, they inherit every doc the group already
-- has access to without an extra membership round-trip.
--
-- Three tables:
--   workspace_groups          — group metadata (name, description)
--   workspace_group_members   — group ↔ user join (composite PK)
--   document_group_acl        — group ↔ document grant (role)
--
-- Group names are unique per workspace via a case-insensitive
-- `lower(name)` unique index so "Design" and "design" collide and
-- can't trip up admins. CHECK keeps names between 1 and 64 chars to
-- match the workspace/project naming convention elsewhere.
--
-- All FKs cascade so dropping a workspace tears down its groups,
-- memberships, and ACL grants in one go without orphan rows.
--
-- Permission resolution (`require_document_role`) does NOT yet consult
-- `document_group_acl` — see the TODO in `crates/figma-api/src/groups.rs`.

CREATE TABLE workspace_groups (
    id            UUID PRIMARY KEY,
    workspace_id  UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    name          TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 64),
    description   TEXT,
    created_by    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Case-insensitive uniqueness so "Design"/"design" collide.
CREATE UNIQUE INDEX workspace_groups_workspace_name_idx
    ON workspace_groups (workspace_id, lower(name));

CREATE TABLE workspace_group_members (
    group_id    UUID NOT NULL REFERENCES workspace_groups(id) ON DELETE CASCADE,
    user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    added_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (group_id, user_id)
);

CREATE TABLE document_group_acl (
    document_id UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    group_id    UUID NOT NULL REFERENCES workspace_groups(id) ON DELETE CASCADE,
    role        TEXT NOT NULL CHECK (role IN ('viewer','editor')),
    granted_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (document_id, group_id)
);
