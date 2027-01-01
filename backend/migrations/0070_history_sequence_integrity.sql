-- History checkpoints reuse the document-wide sequence namespace so a
-- restore/named-version row can become the authoritative Yjs baseline.
-- Older history writers advanced latest_snapshot_seq without reserving the
-- same sequence in latest_update_seq. A later realtime edit could therefore
-- receive a batch_seq below the selected snapshot and disappear on reload.
--
-- Monotonic repair is backward-compatible: no rows or objects move, and the
-- next realtime append simply continues above every existing checkpoint.
UPDATE documents
SET latest_update_seq = latest_snapshot_seq
WHERE latest_update_seq < latest_snapshot_seq;
