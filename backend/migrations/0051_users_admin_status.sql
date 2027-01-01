-- Product-owner admin controls.
--
-- These columns are intentionally global account state, not workspace
-- membership state. `disabled_at` blocks login/API usage for the user
-- across the whole product, while preserving their data for audit and
-- possible re-enable.

ALTER TABLE users
    ADD COLUMN disabled_at TIMESTAMPTZ,
    ADD COLUMN disabled_reason TEXT;

CREATE INDEX users_disabled_at_idx
    ON users (disabled_at)
    WHERE disabled_at IS NOT NULL;
