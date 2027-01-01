-- M13.15: card thumbnails on the files page.
--
-- The .fig archive carries a `thumbnail.png` that the converter
-- already extracts (apps/converter_app/pipeline.py). M13.15 has the
-- converter write that PNG to `/jobs/<id>/assets/thumbnail.png` and
-- report its public URL alongside `manifestUrl`. The files page
-- POSTs the URL to `/v1/documents/import`, the API stamps it here,
-- and the files grid uses it as the card's image source.
--
-- Nullable: documents created via `POST /v1/documents` (the
-- realtime/CRDT path), or imported before M13.15, have no
-- thumbnail. The frontend falls back to the initial-letter tile.

ALTER TABLE documents
    ADD COLUMN thumbnail_url TEXT;
