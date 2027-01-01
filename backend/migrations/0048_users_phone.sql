-- M16+: phone-number login via SMS.ir OTP. Adds two columns on
-- the users table:
--   phone_e164        — canonical E.164 string ("+989123456789")
--   phone_verified_at — set when the user completes an OTP verify
--
-- The unique constraint is a partial index so NULL stays allowed
-- on every existing row (this is a backfill-safe migration) and
-- duplicates only count for users who have actually verified a
-- phone. Email stays NOT NULL UNIQUE; phone-only signups use a
-- synthetic email of the shape `phone:+989..@phone.local` so the
-- existing email-based code paths (notification emails, share
-- recipients, etc.) keep working without a separate nullable-
-- email migration.
ALTER TABLE users
    ADD COLUMN phone_e164         TEXT,
    ADD COLUMN phone_verified_at  TIMESTAMPTZ;

CREATE UNIQUE INDEX users_phone_e164_unique_idx
    ON users (phone_e164)
    WHERE phone_e164 IS NOT NULL;
