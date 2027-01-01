-- Seat upgrade requests — mirrors Figma's Pro flow:
-- a workspace member (or invited guest) asks for a higher-tier seat
-- ('editor' or 'admin') from a triggering action ("create-file",
-- "edit-access", "share", "dashboard"). Admins approve or deny.
-- On approve, the corresponding workspace_members.role is set to the
-- requested role; the row stays for audit. While pending the row gets
-- an `expires_at` 3 days out — a background sweep transitions stale
-- rows to status='expired' so the requester loses temp access.

CREATE TABLE seat_requests (
    id              UUID        PRIMARY KEY,
    workspace_id    UUID        NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    user_id         UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    requested_role  TEXT        NOT NULL CHECK (requested_role IN ('editor', 'admin')),
    source          TEXT        NOT NULL DEFAULT 'dashboard'
                                CHECK (source IN ('dashboard', 'create-file', 'edit-access', 'share')),
    note            TEXT,
    status          TEXT        NOT NULL DEFAULT 'pending'
                                CHECK (status IN ('pending', 'approved', 'denied', 'expired')),
    decided_by      UUID        REFERENCES users(id),
    decided_at      TIMESTAMPTZ,
    expires_at      TIMESTAMPTZ NOT NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Only one pending request per (workspace, user) at a time. Decided
-- rows are kept for audit and excluded from the constraint via a
-- partial unique index.
CREATE UNIQUE INDEX seat_requests_one_pending_per_user
    ON seat_requests (workspace_id, user_id)
    WHERE status = 'pending';

CREATE INDEX seat_requests_workspace_pending_idx
    ON seat_requests (workspace_id, created_at DESC)
    WHERE status = 'pending';

CREATE INDEX seat_requests_user_idx
    ON seat_requests (user_id, status, created_at DESC);
