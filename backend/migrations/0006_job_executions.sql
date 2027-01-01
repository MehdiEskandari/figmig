-- M7.1 — durable job idempotency + audit record.
--
-- NATS JetStream is the queue; this table is the worker's own
-- "did we process this job_id already?" memory. Keyed by job id
-- (the same UUID that's published in the envelope), so a redelivery
-- after an ack timeout becomes a no-op once Completed.
--
-- The status column is the source of truth for ops dashboards too —
-- "show me all failed Convert jobs in the last hour" lands here.

CREATE TABLE job_executions (
    id              UUID        PRIMARY KEY,
    kind            TEXT        NOT NULL,
    workspace_id    UUID        NOT NULL,
    document_id     UUID,
    status          TEXT        NOT NULL CHECK (status IN ('in_progress', 'completed', 'failed')),
    attempts        INT         NOT NULL DEFAULT 0,
    started_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    finished_at     TIMESTAMPTZ,
    error           TEXT,
    -- Operator-visible kind-specific result blob (e.g. exported file
    -- key) so the API can answer GET /jobs/{id} without a join.
    result          JSONB
);

-- Common query: "what jobs are still in flight on this kind?"
CREATE INDEX job_executions_kind_status_idx
    ON job_executions (kind, status)
    WHERE status = 'in_progress';

-- Workspace-scoped operator views (e.g. "all jobs for ws X").
CREATE INDEX job_executions_workspace_idx
    ON job_executions (workspace_id, started_at DESC);
