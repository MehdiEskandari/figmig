-- M15.x: per-user UI preferences (language + theme) backed by the
-- server so a re-login on another device keeps the same setup.
--
-- Both columns are nullable: NULL = "use the client default"
-- (browser language for locale, system-color-scheme for theme).
-- The frontend treats a present value as an explicit override.
ALTER TABLE users
    ADD COLUMN locale  TEXT,
    ADD COLUMN theme   TEXT CHECK (theme IS NULL OR theme IN ('light','dark','system'));
