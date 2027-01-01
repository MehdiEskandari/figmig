-- M13.1: imported documents carry a converter-produced manifest URL.
--
-- The Python `converter_app` ingests a .fig file and emits a static
-- manifest tree at `/jobs/<job_id>/manifest.json` (plus assets next
-- to it). For M13 the converter remains the import-only ingress
-- point: `POST /v1/documents/import` accepts the URL of an already-
-- converted manifest, records the document row, and stamps the URL
-- here. The viewer reads it back via `GET /v1/documents/:id` and
-- bootstraps from that manifest.
--
-- Nullable on purpose: documents created via `POST /v1/documents`
-- (the realtime/CRDT path) have no manifest. A future M14 ingestion
-- job will translate manifest → seed-Yrs-update, after which we may
-- decide to drop or repurpose this column.

ALTER TABLE documents
    ADD COLUMN manifest_url TEXT;
