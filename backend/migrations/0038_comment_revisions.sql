-- M0+: comment edit history. Every successful body change writes a
-- snapshot of the *prior* body into this table BEFORE the comments
-- row is overwritten, so the GET /v1/comments/{id}/history endpoint
-- can replay who-changed-what-and-when without storing the live row
-- twice.
--
-- The first edit therefore inserts a revision carrying the original
-- comment body (the "as-authored" snapshot); each subsequent edit
-- chains another revision before persisting the new body. No-op
-- edits (body unchanged) skip the insert in application code so the
-- table stays a real diff log instead of a row-per-PATCH ledger.
--
-- Both FKs cascade on delete: removing a comment or a user drops
-- their revisions too. The (comment_id, edited_at DESC) index covers
-- the only read path — list history newest-first or oldest-first via
-- the handler's ORDER BY — and keeps the query off a sort step.

CREATE TABLE comment_revisions (
    id          UUID PRIMARY KEY,
    comment_id  UUID NOT NULL REFERENCES comments(id) ON DELETE CASCADE,
    body        TEXT NOT NULL,
    edited_by   UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    edited_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX comment_revisions_by_comment_idx
    ON comment_revisions (comment_id, edited_at DESC);
