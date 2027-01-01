-- M14.5: document comments + @mentions.
--
-- `parent_id` is a self-FK with ON DELETE CASCADE so deleting a
-- top-level comment removes its entire reply tree. The viewer
-- renders comments as a flat list grouped by `parent_id`; we
-- don't enforce single-level threading in SQL (a reply-to-reply
-- creates a grand-child). Future client UI may flatten visually.
--
-- `author_user_id` is `ON DELETE SET NULL` so deleting an account
-- (M14.x) doesn't break the comment thread — the body stays put,
-- the author shows as "Deleted account".
--
-- `node_id` is the optional Figma scene-graph target a comment is
-- pinned to. NULL = floating comment about the doc as a whole.
-- Stored as opaque TEXT — viewer interprets it.
--
-- `resolved_at` is the only resolve signal. A row is "open" when
-- this column is NULL.

CREATE TABLE comments (
    id               UUID        PRIMARY KEY,
    document_id      UUID        NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    parent_id        UUID        REFERENCES comments(id) ON DELETE CASCADE,
    author_user_id   UUID        REFERENCES users(id) ON DELETE SET NULL,
    body             TEXT        NOT NULL,
    node_id          TEXT,
    resolved_at      TIMESTAMPTZ,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX comments_document_idx
    ON comments (document_id, created_at DESC);

CREATE INDEX comments_parent_idx
    ON comments (parent_id);

CREATE INDEX comments_open_idx
    ON comments (document_id, created_at DESC)
    WHERE resolved_at IS NULL;

-- @mentions: each comment can mention multiple users; each mention
-- emits one notification via the M14.11 producer pattern.
CREATE TABLE comment_mentions (
    comment_id           UUID NOT NULL REFERENCES comments(id) ON DELETE CASCADE,
    mentioned_user_id    UUID NOT NULL REFERENCES users(id)    ON DELETE CASCADE,
    PRIMARY KEY (comment_id, mentioned_user_id)
);

CREATE INDEX comment_mentions_user_idx
    ON comment_mentions (mentioned_user_id);
