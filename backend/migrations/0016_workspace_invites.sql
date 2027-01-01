-- M14.x: pending workspace invites for unregistered emails.
--
-- The existing `POST /v1/workspaces/{id}/invite` requires the email
-- to resolve to an existing user. This table lets admins seed an
-- invite for someone who hasn't signed up yet — they get a token
-- URL, sign up / log in, then `POST /v1/invites/{token}/accept`
-- promotes them into the workspace at the recorded role.
--
-- Tokens are stored as sha256-hex (`token_hash`) so a DB leak
-- never exposes a usable token. `token_prefix` is a short visible
-- string (e.g. `fmwi_abc1`) shown in the admin pending-invites
-- list to help operators correlate "this row is the one we sent
-- yesterday" without having to recover the secret.
CREATE TABLE workspace_invites (
    id            UUID PRIMARY KEY,
    workspace_id  UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    email         TEXT NOT NULL,
    role          TEXT NOT NULL CHECK (role IN ('owner','admin','editor','viewer')),
    invited_by    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash    TEXT NOT NULL UNIQUE,
    token_prefix  TEXT NOT NULL,
    expires_at    TIMESTAMPTZ NOT NULL,
    accepted_at   TIMESTAMPTZ,
    accepted_by   UUID REFERENCES users(id) ON DELETE SET NULL,
    cancelled_at  TIMESTAMPTZ,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Quick "pending invites for this workspace" lookup.
CREATE INDEX workspace_invites_pending_by_workspace_idx
    ON workspace_invites (workspace_id, expires_at)
    WHERE accepted_at IS NULL AND cancelled_at IS NULL;

-- For "is this email already invited?" dedup.
CREATE UNIQUE INDEX workspace_invites_one_pending_per_email_idx
    ON workspace_invites (workspace_id, lower(email))
    WHERE accepted_at IS NULL AND cancelled_at IS NULL;
