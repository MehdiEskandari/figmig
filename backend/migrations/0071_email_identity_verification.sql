-- Verified-email boundary for targeted workspace invitations and OAuth linking.
--
-- Existing rows deliberately remain unverified.  Trust is asserted only by a
-- provider-verified OAuth identity, a successful verification-token exchange,
-- or an explicitly trusted CLI provisioning path.
ALTER TABLE users
    ADD COLUMN email_verified_at TIMESTAMPTZ;
