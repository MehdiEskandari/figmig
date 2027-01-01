-- M14.7: TOTP-based 2FA enrollment.
--
-- `totp_secret` is the base32 secret. We store it unencrypted here
-- (same trust boundary as password_hash); a production deployment
-- would wrap it with envelope encryption (KMS). The application
-- code is structured so the secret is only handed back to the
-- enrolling client once (via /v1/auth/2fa/setup) — after confirm,
-- the column is read-only by the verifier and never returned.
--
-- `totp_enabled_at` is the sole "is 2FA active?" signal. NULL =
-- enrolled-but-unconfirmed OR not enrolled; a timestamp = login
-- gate is on.

ALTER TABLE users
    ADD COLUMN totp_secret      TEXT,
    ADD COLUMN totp_enabled_at  TIMESTAMPTZ;
