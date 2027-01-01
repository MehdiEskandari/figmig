-- Durable browser catch-up cursor for baseline-replacing document events.
--
-- `latest_snapshot_seq` also advances during ordinary CRDT snapshot
-- compaction, so it cannot distinguish a compatible persistence checkpoint
-- from a restore/merge/delete operation that requires every client to discard
-- its current Y.Doc. This monotonic counter advances only when a transactional
-- document event is enqueued with `reload_required = true`.

ALTER TABLE documents
    ADD COLUMN collaboration_revision BIGINT NOT NULL DEFAULT 0;
