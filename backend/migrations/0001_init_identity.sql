-- Identity tables — see ARCHITECTURE §10.1.
-- Sessions are stored in Redis for the hot path in MVP M1; this PG table
-- exists for future durable session listing / admin revocation and is not
-- written to by M1 code.

CREATE EXTENSION IF NOT EXISTS citext;

CREATE TABLE users (
    id              UUID        PRIMARY KEY,
    email           CITEXT      NOT NULL UNIQUE,
    password_hash   BYTEA,
    display_name    TEXT        NOT NULL,
    avatar_url      TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE sessions (
    id              UUID        PRIMARY KEY,
    user_id         UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    refresh_hash    BYTEA       NOT NULL,
    user_agent      TEXT,
    last_seen_ip    INET,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at      TIMESTAMPTZ NOT NULL
);
CREATE INDEX sessions_refresh_hash_idx ON sessions (refresh_hash);
CREATE INDEX sessions_user_id_expires_idx ON sessions (user_id, expires_at);
