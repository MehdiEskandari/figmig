-- M16+: third-party OAuth login (Google + GitHub).
--
-- Distinct from `oauth_apps` (which lets external apps treat US as
-- the identity provider). This table stores the inverse: external
-- IdP identities mapped to local `users` rows so a returning
-- Google/GitHub user lands in the same account.
--
-- `provider_uid` is the IdP's stable identifier (Google `sub`,
-- GitHub numeric `id`). `email` is captured for audit/lookup but
-- the IdP-side uid is the source of truth — a user can rotate
-- their primary email upstream and still log in.

CREATE TABLE oauth_identity_links (
    id            UUID PRIMARY KEY,
    user_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    provider      TEXT NOT NULL CHECK (provider IN ('google','github')),
    provider_uid  TEXT NOT NULL,
    email         TEXT,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX oauth_identity_links_provider_uid_idx
    ON oauth_identity_links (provider, provider_uid);
CREATE INDEX oauth_identity_links_user_idx
    ON oauth_identity_links (user_id);
