-- Stable idempotency keys for at-least-once realtime outbox delivery.
--
-- A broker publish can succeed immediately before the API process loses its
-- lease/connection and records `published_at`. The dispatcher then correctly
-- retries the row. Keeping one event_id for the coalesced transaction lets
-- realtime pods and browsers suppress that duplicate without weakening the
-- outbox's loss-avoidance contract.
CREATE OR REPLACE FUNCTION enqueue_realtime_authz_invalidation(
    p_workspace_id UUID,
    p_user_id UUID,
    p_role TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
AS $$
DECLARE
    event_at TIMESTAMPTZ := clock_timestamp();
    event_uuid UUID := gen_random_uuid();
    key TEXT;
BEGIN
    IF p_workspace_id IS NULL OR p_user_id IS NULL THEN
        RETURN;
    END IF;

    key := concat(
        'authz:', txid_current(), ':', p_workspace_id::text, ':', p_user_id::text
    );

    INSERT INTO realtime_event_outbox (
        event_type,
        subject,
        payload,
        workspace_id,
        target_user_id,
        requires_authz_epoch,
        dedupe_key,
        created_at
    )
    VALUES (
        'member',
        'events.members.' || p_workspace_id::text,
        jsonb_build_object(
            'event_id', event_uuid,
            'kind', 'authorization_changed',
            'workspace_id', p_workspace_id,
            'user_id', p_user_id,
            'role', p_role,
            'actor_user_id', '00000000-0000-0000-0000-000000000000'::uuid,
            'at', event_at
        ),
        p_workspace_id,
        p_user_id,
        true,
        key,
        event_at
    )
    ON CONFLICT (dedupe_key) DO UPDATE
    SET payload = EXCLUDED.payload || jsonb_build_object(
            'event_id', COALESCE(
                realtime_event_outbox.payload->>'event_id',
                EXCLUDED.payload->>'event_id'
            )
        ),
        available_at = LEAST(realtime_event_outbox.available_at, EXCLUDED.available_at);
END;
$$;
