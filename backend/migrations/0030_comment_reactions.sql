-- M14.5+: emoji reactions on comments.
--
-- One row per (comment, user, emoji) so a single user can stack
-- multiple distinct emojis on the same comment but cannot react with
-- the same emoji twice. The composite PK is also the upsert target
-- for `POST /v1/comments/{id}/reactions` (ON CONFLICT DO NOTHING).
--
-- Both FKs cascade on delete: removing a comment or deleting an
-- account also clears the reactions. Reactions stay opinion-only —
-- they never block deletion or trigger schema migrations elsewhere.
--
-- `emoji` is the raw unicode grapheme cluster ("👍", "❤️", "🎉")
-- stored as TEXT. The 16-char CHECK guards against pathological
-- payloads (e.g. an attacker stuffing a full ZWJ-sequence emoji
-- spam string); typical reaction emojis fit easily under that cap.

CREATE TABLE comment_reactions (
    comment_id  UUID NOT NULL REFERENCES comments(id) ON DELETE CASCADE,
    user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    emoji       TEXT NOT NULL CHECK (char_length(emoji) <= 16),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (comment_id, user_id, emoji)
);

-- Aggregate index for the list-comments embed path. The handler
-- runs `SELECT comment_id, emoji, COUNT(*), BOOL_OR(user_id = $me)
-- FROM comment_reactions WHERE comment_id = ANY($1) GROUP BY
-- comment_id, emoji`, which this index covers exactly.
CREATE INDEX comment_reactions_by_comment_idx
    ON comment_reactions (comment_id, emoji);
