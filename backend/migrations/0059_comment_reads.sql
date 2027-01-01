-- Per-user comment read state. A row means the user has viewed that comment
-- at least as recently as `read_at`; API reads compare it with the comment's
-- `updated_at` so later replies/edits become unread again.
CREATE TABLE IF NOT EXISTS comment_reads (
    user_id    UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    comment_id UUID        NOT NULL REFERENCES comments(id) ON DELETE CASCADE,
    read_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, comment_id)
);

CREATE INDEX IF NOT EXISTS comment_reads_comment_idx
    ON comment_reads (comment_id, user_id);
