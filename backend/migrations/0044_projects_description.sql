-- Per-project freeform description shown in the Project Settings
-- modal. Nullable so existing projects keep working with no
-- description and the Settings UI treats absent / NULL identically.
ALTER TABLE projects
    ADD COLUMN description TEXT;
