CREATE TABLE comment_attachments (
    id UUID PRIMARY KEY,
    comment_id UUID NOT NULL REFERENCES comments(id) ON DELETE CASCADE,
    asset_url TEXT NOT NULL,
    content_type TEXT NOT NULL,
    byte_size BIGINT NOT NULL,
    sha256 TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT comment_attachments_type_chk CHECK (
        content_type IN ('image/png', 'image/jpeg', 'image/gif')
    ),
    CONSTRAINT comment_attachments_size_chk CHECK (
        byte_size > 0 AND byte_size <= 10485760
    ),
    CONSTRAINT comment_attachments_sha_chk CHECK (
        sha256 ~ '^[0-9a-f]{64}$'
    )
);

CREATE INDEX comment_attachments_comment_idx
    ON comment_attachments (comment_id, created_at, id);
