-- Per-project ACL roster. The default access path stays workspace-
-- wide ("Anyone in {workspace} can access"); this table layers
-- explicit per-project grants on top — a user who is NOT in
-- `workspace_members` but IS in `project_members` can still see the
-- project. Used by the project-share modal's invite-by-email button.
--
-- Roles mirror workspace_members so the future "promote to admin"
-- path is symmetric. CHECK constraint keeps the column free-form
-- but rejects unknown values at write time.
CREATE TABLE project_members (
    project_id  UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role        TEXT NOT NULL CHECK (role IN ('viewer','editor','admin')),
    added_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (project_id, user_id)
);

-- "Projects this user is in" — drives a future "Shared with me"
-- surface and is cheap given the small expected fan-out.
CREATE INDEX project_members_user_idx
    ON project_members (user_id);
