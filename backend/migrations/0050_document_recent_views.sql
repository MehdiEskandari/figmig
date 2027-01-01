-- Per-user "Recently viewed" ordering for the files app.
-- Opening a document should not mutate documents.updated_at because
-- that timestamp is shared edit metadata, not caller-local activity.

CREATE TABLE document_recent_views (
    document_id UUID        NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    user_id     UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    viewed_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (document_id, user_id)
);

CREATE INDEX document_recent_views_user_recent_idx
    ON document_recent_views (user_id, viewed_at DESC);
