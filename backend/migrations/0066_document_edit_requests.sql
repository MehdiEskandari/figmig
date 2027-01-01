-- Document-scoped edit access requests.
--
-- This is intentionally separate from workspace seat_requests: a viewer can
-- already have the product seat needed to open a Design file while still
-- lacking edit permission on this particular document.

CREATE TABLE document_edit_requests (
    id                    UUID        PRIMARY KEY,
    workspace_id          UUID        NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    document_id           UUID        NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    requester_user_id     UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    status                TEXT        NOT NULL DEFAULT 'pending'
                                      CHECK (status IN ('pending', 'approved', 'denied')),
    decided_by_user_id    UUID        REFERENCES users(id) ON DELETE SET NULL,
    decided_at            TIMESTAMPTZ,
    created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at            TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT document_edit_requests_decision_ck CHECK (
        (status = 'pending' AND decided_by_user_id IS NULL AND decided_at IS NULL)
        OR
        (status <> 'pending' AND decided_by_user_id IS NOT NULL AND decided_at IS NOT NULL)
    )
);

-- A viewer may request again after a denial, but duplicate clicks while a
-- request is pending are idempotent.
CREATE UNIQUE INDEX document_edit_requests_one_pending_idx
    ON document_edit_requests (document_id, requester_user_id)
    WHERE status = 'pending';

CREATE INDEX document_edit_requests_document_status_idx
    ON document_edit_requests (document_id, status, created_at DESC);

CREATE INDEX document_edit_requests_requester_idx
    ON document_edit_requests (requester_user_id, updated_at DESC);
