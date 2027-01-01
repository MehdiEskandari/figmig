-- Figma-style canvas anchors for persisted document comments.
--
-- `page_id` is the viewer's opaque page key. `position_x` /
-- `position_y` are world-space coordinates on that page, so pins stay
-- attached to the same document point while collaborators pan, zoom,
-- resize the browser, or reconnect. `node_id` remains available for a
-- semantic layer target; a comment may carry both a node and an exact
-- fallback point.

ALTER TABLE comments
    ADD COLUMN page_id TEXT,
    ADD COLUMN position_x DOUBLE PRECISION,
    ADD COLUMN position_y DOUBLE PRECISION,
    ADD CONSTRAINT comments_position_pair_chk CHECK (
        (position_x IS NULL AND position_y IS NULL)
        OR (position_x IS NOT NULL AND position_y IS NOT NULL)
    ),
    ADD CONSTRAINT comments_position_finite_chk CHECK (
        (position_x IS NULL AND position_y IS NULL)
        OR (
            position_x NOT IN ('Infinity'::float8, '-Infinity'::float8, 'NaN'::float8)
            AND position_y NOT IN ('Infinity'::float8, '-Infinity'::float8, 'NaN'::float8)
        )
    );

CREATE INDEX comments_document_page_idx
    ON comments (document_id, page_id, created_at ASC, id ASC)
    WHERE page_id IS NOT NULL;
