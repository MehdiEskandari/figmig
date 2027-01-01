-- 0027: workspace (team) logo / avatar URL.
--
-- Stores the public S3 URL (with cache-buster) of the workspace logo
-- uploaded via `POST /v1/workspaces/{id}/logo`. Nullable: workspaces
-- without an uploaded logo render an initial-based placeholder in the
-- frontend, so this column is the only piece of state needed to drive
-- the avatar swap.
ALTER TABLE workspaces
    ADD COLUMN IF NOT EXISTS logo_url TEXT;
