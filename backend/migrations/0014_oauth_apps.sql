-- M14.x: OAuth 2.1 with PKCE — third-party app authorization.
--
-- Four tables:
--   oauth_apps               — developer-registered apps
--   oauth_authorizations     — per-user grants (one active row per user×app)
--   oauth_access_tokens      — bearer tokens issued from a grant
--   oauth_authorization_codes — short-lived codes for the code-exchange flow
--
-- Trust boundary: client_secret_hash + token_hash + code_hash are
-- all sha256-hex of the secret. The plaintext is shown once at
-- create time and never again — mirrors the M13.23 PAT pattern.
--
-- Scopes are stored as TEXT[]. MVP supports the single "user"
-- scope (full read+write on /v1/*). Granular scopes come later.

CREATE TABLE oauth_apps (
    id                  UUID PRIMARY KEY,
    client_id           TEXT UNIQUE NOT NULL,
    client_secret_hash  TEXT NOT NULL,
    name                TEXT NOT NULL,
    description         TEXT NOT NULL DEFAULT '',
    homepage_url        TEXT,
    logo_url            TEXT,
    redirect_uris       TEXT[] NOT NULL DEFAULT '{}',
    owner_user_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX oauth_apps_owner_idx ON oauth_apps (owner_user_id);

CREATE TABLE oauth_authorizations (
    id          UUID PRIMARY KEY,
    user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    app_id      UUID NOT NULL REFERENCES oauth_apps(id) ON DELETE CASCADE,
    scopes      TEXT[] NOT NULL DEFAULT '{}',
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    revoked_at  TIMESTAMPTZ
);

-- One active grant per user×app; revoked rows stay for history.
CREATE UNIQUE INDEX oauth_authorizations_unique_idx
    ON oauth_authorizations (user_id, app_id)
    WHERE revoked_at IS NULL;
CREATE INDEX oauth_authorizations_user_idx ON oauth_authorizations (user_id);

CREATE TABLE oauth_access_tokens (
    id                UUID PRIMARY KEY,
    authorization_id  UUID NOT NULL REFERENCES oauth_authorizations(id) ON DELETE CASCADE,
    token_hash        TEXT UNIQUE NOT NULL,
    expires_at        TIMESTAMPTZ NOT NULL,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_used_at      TIMESTAMPTZ
);

CREATE INDEX oauth_access_tokens_auth_idx ON oauth_access_tokens (authorization_id);

CREATE TABLE oauth_authorization_codes (
    code_hash             TEXT PRIMARY KEY,
    app_id                UUID NOT NULL REFERENCES oauth_apps(id)  ON DELETE CASCADE,
    user_id               UUID NOT NULL REFERENCES users(id)       ON DELETE CASCADE,
    scopes                TEXT[] NOT NULL DEFAULT '{}',
    redirect_uri          TEXT NOT NULL,
    code_challenge        TEXT NOT NULL,
    code_challenge_method TEXT NOT NULL,
    expires_at            TIMESTAMPTZ NOT NULL,
    consumed_at           TIMESTAMPTZ,
    created_at            TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX oauth_authorization_codes_expires_idx
    ON oauth_authorization_codes (expires_at);
