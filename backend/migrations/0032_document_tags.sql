-- Document tags (M0+): free-form short labels users attach to docs
-- ("WIP", "review", "client-x", …). Composite PK (document_id, tag)
-- gives natural dedup; the (tag) index drives the upcoming filter-
-- by-tag workspace listing.

CREATE TABLE document_tags (
    document_id UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    tag         TEXT NOT NULL CHECK (char_length(tag) BETWEEN 1 AND 32),
    created_by  UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (document_id, tag)
);

CREATE INDEX document_tags_workspace_tag_idx
    ON document_tags (tag);
