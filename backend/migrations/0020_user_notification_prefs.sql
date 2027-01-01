-- M15.x: per-user notification preferences. Settings → Notifications
-- panel toggles persist here, replacing the localStorage-only
-- behavior.
--
-- Schema is intentionally key-value so adding a new preference is
-- a frontend-only change. Known keys (today): `email.comments`,
-- `email.mentions`, `email.invites`, `email.weekly_digest`,
-- `inapp.comments`, `inapp.mentions`. Unknown keys are accepted —
-- the frontend defines the universe.
CREATE TABLE user_notification_prefs (
    user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    key         TEXT NOT NULL,
    enabled     BOOLEAN NOT NULL DEFAULT TRUE,
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, key)
);
