-- M13.17: per-user notifications.
--
-- Producer events (M13.17 ships with `document_shared` only):
--   - share upsert  → notify the share target
--   - share delete  → optional follow-up (not yet)
--   - mention       → future, requires comments
--
-- `read_at` is the sole read/unread signal; clients flip it with
-- POST /v1/notifications/:id/read. A partial index supports the
-- unread-count badge without scanning the full table.

CREATE TABLE notifications (
    id              UUID        PRIMARY KEY,
    user_id         UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind            TEXT        NOT NULL,
    title           TEXT        NOT NULL,
    body            TEXT        NOT NULL DEFAULT '',
    -- Optional anchor URL (e.g. /design/?doc=<uuid>). Stored as
    -- relative path so the client picks the host.
    link            TEXT,
    -- The user whose action produced the notification. Nullable so
    -- system-generated notifications work.
    actor_user_id   UUID        REFERENCES users(id) ON DELETE SET NULL,
    -- The document the notification refers to, if any.
    document_id     UUID        REFERENCES documents(id) ON DELETE CASCADE,
    read_at         TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX notifications_user_idx
    ON notifications (user_id, created_at DESC);

CREATE INDEX notifications_user_unread_idx
    ON notifications (user_id, created_at DESC)
    WHERE read_at IS NULL;
