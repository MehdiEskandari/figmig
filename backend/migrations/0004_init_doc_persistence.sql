-- Document persistence tables — see ARCHITECTURE §3.1 / §10.1.
--
-- `document_updates` is the durability buffer between in-RAM Yrs apply
-- and S3 rollup. Rows are inserted on every flushed batch (~1 s / 256 ops)
-- and DELETEd once their bytes have been merged into an S3 rollup or
-- snapshot. Rows therefore represent "updates not yet rolled up".
--
-- batch_seq is monotonic per `document_id` (across all page subdocs) and
-- is allocated by `UPDATE documents SET latest_update_seq = latest_update_seq + 1
-- RETURNING latest_update_seq` inside the same transaction as the INSERT.
--
-- Partition key = created_at (RANGE). Default partition catches everything
-- for MVP; daily partitions get split out by the worker in a later milestone
-- (so we can DETACH + drop after 7 days without VACUUM cost).

CREATE TABLE document_updates (
    document_id   UUID        NOT NULL,
    page_id       TEXT        NOT NULL,
    batch_seq     BIGINT      NOT NULL,
    client_id     BIGINT      NOT NULL,
    payload       BYTEA       NOT NULL,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (document_id, batch_seq, created_at)
) PARTITION BY RANGE (created_at);

CREATE TABLE document_updates_default PARTITION OF document_updates DEFAULT;

CREATE INDEX document_updates_doc_page_seq_idx
    ON document_updates (document_id, page_id, batch_seq);

-- Snapshot metadata. Bytes live in S3 at the s3_key.
-- snapshot_seq is monotonic per (document_id, page_id) and is set to the
-- highest batch_seq merged into the snapshot.
CREATE TABLE document_snapshots (
    document_id   UUID        NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    page_id       TEXT        NOT NULL,
    snapshot_seq  BIGINT      NOT NULL,
    s3_key        TEXT        NOT NULL,
    byte_len      INT         NOT NULL,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (document_id, page_id, snapshot_seq)
);
CREATE INDEX document_snapshots_doc_page_idx
    ON document_snapshots (document_id, page_id, snapshot_seq DESC);

-- Per-doc realtime ownership. MVP runs a single owner; the lease loop
-- in figma-realtime renews this row so M6 multi-node routing slots in
-- without further migrations.
CREATE TABLE document_owners (
    document_id  UUID        PRIMARY KEY REFERENCES documents(id) ON DELETE CASCADE,
    pool         TEXT        NOT NULL CHECK (pool IN ('standard', 'fat')),
    node_id      TEXT        NOT NULL,
    lease_until  TIMESTAMPTZ NOT NULL
);
CREATE INDEX document_owners_lease_idx ON document_owners (lease_until);
