-- M13.21: profile-modal-wireable user state.
--
-- `role` and `language` are short TEXT tags surfaced in the
-- Account tab. They're free-form rather than enum-typed because
-- the product surface uses them only as labels — no behavior
-- gates on them yet (M14 may add gates for `language` once we
-- have i18n).
--
-- `settings` is a JSONB grab-bag for the toggles + radio choices
-- the profile modal exposes (enhanceContrast, draftsLibraries,
-- emailNotifications, activityDigests, productTips,
-- fileComments, invites, communityComments, workspace,
-- userGroups, twoFactor). Backend treats it as an opaque
-- per-user blob; the client owns the schema. This avoids
-- migration churn every time we add a new toggle.

ALTER TABLE users
    ADD COLUMN role     TEXT NOT NULL DEFAULT '',
    ADD COLUMN language TEXT NOT NULL DEFAULT 'en',
    ADD COLUMN settings JSONB NOT NULL DEFAULT '{}'::jsonb;
