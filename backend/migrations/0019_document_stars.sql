-- M15.x: server-side star persistence for documents.
--
-- The file list's "Star" affordance was previously stored in
-- localStorage keyed by user_id, which meant a user signed-in on a
-- second device saw no stars. This table is the source of truth;
-- the frontend reads it on bootstrap and writes via dedicated
-- endpoints.
--
-- Composite PK (user_id, document_id) gives us natural dedup and
-- the cheap "is this doc starred by me?" lookup.
CREATE TABLE document_stars (
    user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    document_id UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    starred_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, document_id)
);

-- "Stars by this user, newest first" — drives the sidebar Starred
-- list.
CREATE INDEX document_stars_user_recent_idx
    ON document_stars (user_id, starred_at DESC);
