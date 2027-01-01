-- Per-user project favorites (heart icon on the All Projects grid
-- cards). Mirrors document_stars exactly — same composite-PK
-- design, same per-user recent index. Ownership: a workspace
-- member can star any project they can already see.
CREATE TABLE project_stars (
    user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    project_id  UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    starred_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, project_id)
);

-- "Projects starred by this user, newest first" — drives the
-- sidebar Starred surfacing when we add it for projects.
CREATE INDEX project_stars_user_recent_idx
    ON project_stars (user_id, starred_at DESC);
