-- M13.23: personal access tokens (PATs).
--
-- Stored as sha-256 hashes of the secret (`token_hash`) plus a
-- short prefix (`token_prefix`) the UI can display so users can
-- tell tokens apart without seeing the secret again. The secret
-- itself is returned exactly once on create; clients must save
-- it themselves.
--
-- `revoked_at` is the sole soft-delete signal. M14 will plumb
-- these into the bearer-auth path; for now the table just
-- records intent so the Security tab can show real entries.
--
-- A partial unique index on (user_id, name) WHERE revoked_at IS
-- NULL prevents the same user from having two live tokens with
-- the same display name. The prefix is non-unique on purpose
-- (collisions are 1-in-2.8e14 over 8 url-safe chars but possible).

CREATE TABLE personal_access_tokens (
    id              UUID        PRIMARY KEY,
    user_id         UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name            TEXT        NOT NULL,
    token_hash      TEXT        NOT NULL UNIQUE,
    token_prefix    TEXT        NOT NULL,
    last_used_at    TIMESTAMPTZ,
    expires_at      TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    revoked_at      TIMESTAMPTZ
);

CREATE INDEX personal_access_tokens_user_idx
    ON personal_access_tokens (user_id, created_at DESC)
    WHERE revoked_at IS NULL;

CREATE UNIQUE INDEX personal_access_tokens_user_name_uniq
    ON personal_access_tokens (user_id, name)
    WHERE revoked_at IS NULL;
