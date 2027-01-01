-- Documents + per-document ACL.
-- Document content (Yrs snapshots/updates) lands in M3; M2 stores metadata
-- only. Sequence columns (latest_update_seq, latest_snapshot_seq) and
-- size_hint exist now so M3 does not need another migration on the hot path.

-- Add a composite-unique constraint on projects(id, workspace_id) so the
-- documents table can declare a composite foreign key that enforces, at the
-- database layer, that any document referencing a project must agree on
-- workspace_id. PK on projects.id alone is not sufficient for FK targeting
-- both columns.
ALTER TABLE projects
    ADD CONSTRAINT projects_id_workspace_uq UNIQUE (id, workspace_id);

CREATE TABLE documents (
    id                    UUID        PRIMARY KEY,
    workspace_id          UUID        NOT NULL REFERENCES workspaces(id) ON DELETE RESTRICT,
    project_id            UUID,
    name                  TEXT        NOT NULL,
    owner_user_id         UUID        NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    schema_version        INT         NOT NULL DEFAULT 1,
    latest_update_seq     BIGINT      NOT NULL DEFAULT 0,
    latest_snapshot_seq   BIGINT      NOT NULL DEFAULT 0,
    size_hint             JSONB       NOT NULL DEFAULT '{}'::jsonb,
    storage_bucket        TEXT        NOT NULL DEFAULT 'figma-docs',
    created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
    deleted_at            TIMESTAMPTZ,

    -- Composite FK: a document's project (if any) must live in the same
    -- workspace as the document. ON DELETE SET NULL targets only project_id
    -- (Postgres 15+ syntax) so workspace_id stays intact when a project is
    -- removed. MATCH SIMPLE (the default) lets project_id be NULL by itself,
    -- which is what we want for "document not in a project".
    CONSTRAINT documents_project_workspace_fk
        FOREIGN KEY (project_id, workspace_id)
        REFERENCES projects (id, workspace_id)
        ON DELETE SET NULL (project_id)
);
CREATE INDEX documents_workspace_live_idx
    ON documents (workspace_id, updated_at DESC)
    WHERE deleted_at IS NULL;
CREATE INDEX documents_project_live_idx
    ON documents (project_id, updated_at DESC)
    WHERE deleted_at IS NULL;
CREATE INDEX documents_owner_idx ON documents (owner_user_id) WHERE deleted_at IS NULL;

-- Document ACL: per-document overrides on top of workspace membership.
-- workspace_id is carried explicitly so RLS policies (M5+) and
-- "shares within workspace X" queries don't need a JOIN.
--
-- Document roles:
--   owner     — manage ACL, delete doc
--   editor    — modify content
--   commenter — comment only
--   viewer    — read only
--
-- principal_type values:
--   user            — principal_id is a users.id (only kind in MVP)
--   (future: workspace_member, link)
CREATE TABLE document_acl (
    workspace_id   UUID        NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    document_id    UUID        NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    principal_type TEXT        NOT NULL CHECK (principal_type IN ('user')),
    principal_id   UUID        NOT NULL,
    role           TEXT        NOT NULL CHECK (role IN ('owner', 'editor', 'commenter', 'viewer')),
    added_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (document_id, principal_type, principal_id)
);
CREATE INDEX document_acl_workspace_idx ON document_acl (workspace_id);
CREATE INDEX document_acl_principal_idx ON document_acl (principal_type, principal_id);
