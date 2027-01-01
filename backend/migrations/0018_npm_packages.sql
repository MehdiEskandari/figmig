-- M15.x: npm packages published to the workspace's private
-- registry. Surfaces in the admin "npm registry" panel.
--
-- The page is empty by default; once a workspace publishes its
-- first design-system package, rows land here and the empty
-- orbit/CTA is replaced by a package list.
--
-- (workspace_id, name) is unique — a given package name maps to
-- one row regardless of how many versions exist; per-version
-- metadata is intentionally split into a future
-- `npm_package_versions` table when versioning UI ships.
CREATE TABLE npm_packages (
    id              UUID PRIMARY KEY,
    workspace_id    UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    name            TEXT NOT NULL,
    -- "Latest" version metadata, denormalized for list-rendering.
    -- When versioning ships, this becomes a JOIN to the versions
    -- table instead.
    latest_version  TEXT NOT NULL,
    description     TEXT,
    published_by    UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX npm_packages_workspace_name_idx
    ON npm_packages (workspace_id, name);

CREATE INDEX npm_packages_workspace_updated_idx
    ON npm_packages (workspace_id, updated_at DESC);
