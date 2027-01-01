-- M3 follow-up: client-retry idempotency, bounded page_id, partition
-- retention helper.
--
-- `document_updates` is RANGE-partitioned by `created_at`, which means
-- Postgres declarative-partitioning rules require the partition key to
-- appear in any UNIQUE INDEX. We declare two compound indexes:
--
--  * `document_updates_doc_page_seq_uq` is a UNIQUE INDEX intended as a
--    defense-in-depth guarantee against programmer errors that would
--    reuse a (document_id, page_id, batch_seq) triple within one
--    partition. It is NOT a full cross-partition idempotency check —
--    that is not expressible in vanilla Postgres on this partition
--    scheme. True client-retry idempotency is enforced at the
--    application layer via SELECT-before-INSERT on the
--    (document_id, client_id, client_seq) tuple.
--
--  * `document_updates_idempotency_idx` accelerates that application-layer
--    dedup lookup. It is a regular INDEX (filtered to rows with a real
--    `client_seq`) since cross-partition uniqueness cannot be declared.
--
-- Retention strategy (executed by the worker in a later milestone):
--   Daily partitions are created one day ahead. A partition becomes safe
--   to detach + drop when every row in it has batch_seq <= the snapshot
--   seq of its owning document. See
--   `partition_safe_to_drop(partition_regclass)` below.

ALTER TABLE document_updates
    ADD COLUMN client_seq BIGINT NOT NULL DEFAULT 0;

ALTER TABLE document_updates
    ADD CONSTRAINT document_updates_page_id_len_chk
    CHECK (length(page_id) BETWEEN 1 AND 128);

ALTER TABLE document_snapshots
    ADD CONSTRAINT document_snapshots_page_id_len_chk
    CHECK (length(page_id) BETWEEN 1 AND 128);

CREATE UNIQUE INDEX document_updates_doc_page_seq_uq
    ON document_updates (document_id, page_id, batch_seq, created_at);

CREATE INDEX document_updates_idempotency_idx
    ON document_updates (document_id, client_id, client_seq, created_at)
    WHERE client_seq > 0;

-- Returns TRUE if every row in the given partition is fully covered by a
-- snapshot of its owning document (i.e. the partition can be safely
-- detached + dropped). Used by the worker's daily retention sweep.
CREATE OR REPLACE FUNCTION partition_safe_to_drop(partition_name regclass)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
AS $$
DECLARE
    unsafe_count BIGINT;
    sql TEXT;
BEGIN
    sql := format(
        'SELECT COUNT(*) FROM %s u
         JOIN documents d ON d.id = u.document_id
         WHERE u.batch_seq > d.latest_snapshot_seq',
        partition_name
    );
    EXECUTE sql INTO unsafe_count;
    RETURN unsafe_count = 0;
END;
$$;
