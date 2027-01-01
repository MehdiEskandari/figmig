-- 0031: per-user `last_seen_at` heartbeat column.
--
-- Updated (best-effort) by the auth middleware on every authenticated
-- request, throttled to once-per-minute-per-user via a Redis SETNX
-- key. Surfaced in the workspace-members list so the admin People
-- panel can render an "Online" pill alongside the existing
-- `last_active_at` (= latest session.created_at) signal.
--
-- The two signals are intentionally distinct: `last_active_at` is the
-- "last logged in" proxy, `last_seen_at` is the "actively making API
-- calls right now" proxy.
--
-- The partial DESC index supports the "online members first" sort
-- the admin UI may want; `NULLS LAST` keeps never-seen users at the
-- bottom; the predicate keeps the index small (only users who have
-- ever touched the API are indexed).
ALTER TABLE users
    ADD COLUMN IF NOT EXISTS last_seen_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS users_last_seen_at_idx
    ON users (last_seen_at DESC NULLS LAST)
    WHERE last_seen_at IS NOT NULL;
