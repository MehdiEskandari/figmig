-- Collaboration-safe version history and first-class branch lineage.
--
-- Snapshot bytes remain immutable in object storage.  These tables describe
-- why a document-level checkpoint exists, preserve the moving three-way merge
-- base for each branch page, and keep conflict/review decisions durable.

CREATE TABLE document_version_events (
    document_id        UUID        NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    snapshot_seq       BIGINT      NOT NULL,
    kind               TEXT        NOT NULL CHECK (kind IN (
        'autosave', 'named', 'before_restore', 'restored',
        'branch_created', 'before_update', 'updated_from_main',
        'before_merge', 'branch_merged'
    )),
    title              TEXT,
    description        TEXT,
    source_snapshot_seq BIGINT,
    actor_user_id      UUID        REFERENCES users(id) ON DELETE SET NULL,
    operation_id       UUID        NOT NULL,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (document_id, snapshot_seq),
    UNIQUE (document_id, operation_id, kind)
);

CREATE INDEX document_version_events_document_created_idx
    ON document_version_events (document_id, created_at DESC);

CREATE TABLE document_branches (
    id                       UUID        PRIMARY KEY,
    main_document_id         UUID        NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    branch_document_id       UUID        NOT NULL UNIQUE REFERENCES documents(id) ON DELETE CASCADE,
    name                     TEXT        NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
    status                   TEXT        NOT NULL DEFAULT 'active'
        CHECK (status IN ('active', 'archived', 'merged')),
    base_main_snapshot_seq   BIGINT      NOT NULL DEFAULT 0,
    last_main_snapshot_seq   BIGINT      NOT NULL DEFAULT 0,
    created_by_user_id       UUID        NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    created_at               TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at               TIMESTAMPTZ NOT NULL DEFAULT now(),
    archived_at              TIMESTAMPTZ,
    merged_at                TIMESTAMPTZ,
    merged_by_user_id        UUID        REFERENCES users(id) ON DELETE SET NULL,
    merge_snapshot_seq       BIGINT,
    merge_operation_id       UUID,
    review_status            TEXT        NOT NULL DEFAULT 'draft'
        CHECK (review_status IN ('draft', 'in_review', 'changes_suggested', 'approved', 'merged')),
    review_description       TEXT,
    review_requested_by      UUID        REFERENCES users(id) ON DELETE SET NULL,
    review_requested_at      TIMESTAMPTZ,
    UNIQUE (main_document_id, name)
);

CREATE INDEX document_branches_main_status_idx
    ON document_branches (main_document_id, status, updated_at DESC);

CREATE TABLE document_branch_bases (
    branch_id       UUID        NOT NULL REFERENCES document_branches(id) ON DELETE CASCADE,
    page_id         TEXT        NOT NULL,
    snapshot_seq    BIGINT      NOT NULL,
    s3_key          TEXT        NOT NULL,
    byte_len        INT         NOT NULL,
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (branch_id, page_id)
);

CREATE TABLE document_branch_reviewers (
    branch_id       UUID        NOT NULL REFERENCES document_branches(id) ON DELETE CASCADE,
    reviewer_user_id UUID       NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    status          TEXT        NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'approved', 'changes_suggested')),
    note            TEXT,
    responded_at    TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (branch_id, reviewer_user_id)
);

CREATE TABLE document_branch_conflicts (
    id                  UUID        PRIMARY KEY,
    branch_id           UUID        NOT NULL REFERENCES document_branches(id) ON DELETE CASCADE,
    operation_kind      TEXT        NOT NULL CHECK (operation_kind IN ('update', 'merge')),
    operation_id        UUID        NOT NULL,
    page_id             TEXT        NOT NULL,
    base_snapshot_seq   BIGINT,
    main_snapshot_seq   BIGINT,
    branch_snapshot_seq BIGINT,
    base_s3_key         TEXT,
    main_s3_key         TEXT,
    branch_s3_key       TEXT,
    resolution          TEXT        CHECK (resolution IN ('main', 'branch')),
    resolved_by_user_id UUID        REFERENCES users(id) ON DELETE SET NULL,
    resolved_at         TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (branch_id, operation_kind, page_id)
);

CREATE INDEX document_branch_conflicts_unresolved_idx
    ON document_branch_conflicts (branch_id, operation_kind, created_at)
    WHERE resolution IS NULL;
