-- Authored comments historically appeared read through a synthetic CASE in
-- the list query. Materialize that state so authors can explicitly mark their
-- own threads unread by deleting the same receipt used for collaborators.
INSERT INTO comment_reads (user_id, comment_id, read_at)
SELECT author_user_id, id, updated_at
FROM comments
WHERE author_user_id IS NOT NULL
ON CONFLICT (user_id, comment_id) DO UPDATE
SET read_at = GREATEST(comment_reads.read_at, EXCLUDED.read_at);
