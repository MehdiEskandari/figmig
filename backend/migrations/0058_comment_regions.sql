ALTER TABLE comments
    ADD COLUMN region_width DOUBLE PRECISION,
    ADD COLUMN region_height DOUBLE PRECISION,
    ADD CONSTRAINT comments_region_pair_chk CHECK (
        (region_width IS NULL AND region_height IS NULL)
        OR (region_width IS NOT NULL AND region_height IS NOT NULL)
    ),
    ADD CONSTRAINT comments_region_positive_chk CHECK (
        (region_width IS NULL AND region_height IS NULL)
        OR (
            region_width > 0
            AND region_height > 0
            AND region_width NOT IN ('Infinity'::float8, '-Infinity'::float8, 'NaN'::float8)
            AND region_height NOT IN ('Infinity'::float8, '-Infinity'::float8, 'NaN'::float8)
        )
    ),
    ADD CONSTRAINT comments_region_position_chk CHECK (
        region_width IS NULL OR (position_x IS NOT NULL AND position_y IS NOT NULL)
    );
