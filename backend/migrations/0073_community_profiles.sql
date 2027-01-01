-- Public identity is opt-in and separate from private account data.
CREATE TABLE community_profiles (
    user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    handle TEXT NOT NULL UNIQUE CHECK (handle ~ '^[a-z0-9_]{1,15}$'),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
