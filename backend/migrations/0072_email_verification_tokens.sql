-- Expiring, one-shot mailbox verification credentials.
--
-- Only SHA-256 digests are persisted. The recipient address snapshot binds a
-- credential to the address that was current when it was issued, so a future
-- email-change flow cannot accidentally carry verification across addresses.
CREATE TABLE email_verification_tokens (
    id UUID PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    email CITEXT NOT NULL,
    token_hash TEXT NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
    expires_at TIMESTAMPTZ NOT NULL,
    used_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (expires_at > created_at),
    CHECK (used_at IS NULL OR used_at >= created_at)
);

-- Issuance rotates the previous credential while holding the user row lock.
-- The partial unique index is a database-level backstop against accidentally
-- leaving two redeemable credentials for one identity.
CREATE UNIQUE INDEX email_verification_tokens_one_active_per_user_idx
    ON email_verification_tokens (user_id)
    WHERE used_at IS NULL;

CREATE INDEX email_verification_tokens_user_created_idx
    ON email_verification_tokens (user_id, created_at DESC);

CREATE INDEX email_verification_tokens_expiry_idx
    ON email_verification_tokens (expires_at)
    WHERE used_at IS NULL;

-- Reuse the privacy-safe provider acceptance ledger. It records only the
-- recipient domain and provider metadata, never the address local-part or
-- verification URL.
ALTER TABLE email_delivery_receipts
    DROP CONSTRAINT email_delivery_receipts_flow_check;

ALTER TABLE email_delivery_receipts
    ADD CONSTRAINT email_delivery_receipts_flow_check CHECK (
        flow IN (
            'comment_activity',
            'comment_mention',
            'comment_reply',
            'digest',
            'password_reset',
            'document_invite',
            'bounce_probe',
            'email_verification'
        )
    );
