-- Outbound webhook registry (M0+ — admin-only). Admins register a
-- target URL + HMAC signing secret per workspace; the firing-side
-- worker (not yet wired) reads enabled rows and POSTs HMAC-SHA256
-- signed JSON bodies whenever an audit-log event matches the row's
-- `events` filter.
--
-- `events` carries a list of audit-event kinds the webhook subscribes
-- to. The wildcard sentinel `'*'` (the column default) means "fire on
-- every event"; explicit subscriptions like `ARRAY['member.added',
-- 'plugin.installed']` let admins narrow the firehose. The firing-side
-- task filters with `events && ARRAY['*', event_kind]` so the wildcard
-- and explicit cases share one query plan.
--
-- `secret` is generated server-side at create-time (32 random bytes,
-- hex-encoded) and returned ONCE in the create response — the GET +
-- PATCH responses redact it. Rotating the secret means deleting and
-- re-creating the row, so external receivers can stage a switchover.
--
-- `last_fired_at`, `last_status`, and `fail_count` are bookkeeping
-- the firing-side worker maintains so the admin UI can show "last
-- delivered 2 min ago, 200 OK, 3 consecutive failures" without a
-- separate log table. `fail_count` resets to 0 on any 2xx and
-- increments on any non-2xx / transport error.
--
-- ON DELETE CASCADE on both FKs keeps the table tidy when a workspace
-- is dropped or the registering admin is hard-deleted.

CREATE TABLE workspace_webhooks (
    id            UUID PRIMARY KEY,
    workspace_id  UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    url           TEXT NOT NULL,
    secret        TEXT NOT NULL,           -- HMAC signing secret
    events        TEXT[] NOT NULL DEFAULT ARRAY['*'],
    enabled       BOOLEAN NOT NULL DEFAULT TRUE,
    created_by    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    last_fired_at TIMESTAMPTZ,
    last_status   INT,
    fail_count    INT NOT NULL DEFAULT 0,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX workspace_webhooks_workspace_idx
    ON workspace_webhooks (workspace_id) WHERE enabled = TRUE;
