-- Phase 2: per-user UI preferences for the files page (and any
-- future client surface) backed by the server so a re-login on
-- another device restores the same workspace pick, sidebar tab,
-- view mode, sort/order, and filter chips.
--
-- A single JSONB blob (rather than columns or a key-value table)
-- because the universe of keys is owned by the frontend — adding
-- a new persisted UI selection should NOT require another
-- migration. Known keys today (frontend-defined; see
-- `apps/files_app/files.js` → `loadUiPrefs`):
--   workspaceId, pageRoute, viewMode, sort, order, sharedWith,
--   audience, organizations, sharedDate, orgFilterId.
--
-- Nullable so existing users start at "no server prefs" — the
-- client treats NULL as "use my localStorage" on first read, then
-- writes back on the first change so the row gets initialized.
ALTER TABLE users
    ADD COLUMN ui_prefs JSONB;
