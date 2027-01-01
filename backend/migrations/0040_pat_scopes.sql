-- M16+: scoped Personal Access Tokens.
--
-- Until now every PAT acted with the user's full implicit privilege.
-- Going forward each token carries an explicit `scopes` array; the
-- bearer-auth path in figma-api stashes the scopes on `AuthClaims`
-- and a `require_scope` helper checks the active scope against each
-- route's required scope.
--
-- Scopes follow the format `<resource>:<level>`, e.g. `docs:read`,
-- `members:write`, `admin:admin`. A wildcard `*` is also accepted by
-- the helper for tokens issued with full privilege.
--
-- The default array preserves backward compatibility: existing PATs
-- and any token created without an explicit `scopes` body get the
-- three baseline scopes (`docs:read`, `docs:write`, `members:read`)
-- — enough to cover what M14.1 tokens could already do.

ALTER TABLE personal_access_tokens
    ADD COLUMN IF NOT EXISTS scopes TEXT[] NOT NULL DEFAULT ARRAY['docs:read','docs:write','members:read'];
