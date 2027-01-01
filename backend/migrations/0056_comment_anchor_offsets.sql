-- Relative offsets let a persisted comment follow its attached top-level
-- frame/component/group while retaining position_x/position_y as a world-space
-- fallback when the target no longer exists.

ALTER TABLE comments
    ADD COLUMN anchor_offset_x DOUBLE PRECISION,
    ADD COLUMN anchor_offset_y DOUBLE PRECISION,
    ADD CONSTRAINT comments_anchor_offset_pair_chk CHECK (
        (anchor_offset_x IS NULL AND anchor_offset_y IS NULL)
        OR (anchor_offset_x IS NOT NULL AND anchor_offset_y IS NOT NULL)
    ),
    ADD CONSTRAINT comments_anchor_offset_target_chk CHECK (
        anchor_offset_x IS NULL OR node_id IS NOT NULL
    ),
    ADD CONSTRAINT comments_anchor_offset_finite_chk CHECK (
        (anchor_offset_x IS NULL AND anchor_offset_y IS NULL)
        OR (
            anchor_offset_x NOT IN ('Infinity'::float8, '-Infinity'::float8, 'NaN'::float8)
            AND anchor_offset_y NOT IN ('Infinity'::float8, '-Infinity'::float8, 'NaN'::float8)
        )
    );
