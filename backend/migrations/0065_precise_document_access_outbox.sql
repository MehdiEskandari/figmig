-- Durable, document-scoped ACL events.
--
-- The generic authorization outbox introduced in 0061 fail-closes stale
-- tokens, but a direct document ACL mutation also has a more precise browser
-- contract (`access_changed` / `access_removed`). Publishing that event only
-- on the request fast path allowed the generic workspace event to race ahead,
-- migrate the target connection, and strand the precise event on the old
-- socket. Enqueue the typed document event in the source transaction instead.

CREATE OR REPLACE FUNCTION enqueue_realtime_document_access_event(
    p_kind TEXT,
    p_document_id UUID,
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
    IF p_document_id IS NULL OR p_workspace_id IS NULL OR p_user_id IS NULL THEN
        RETURN;
    END IF;
    IF p_kind NOT IN ('access_changed', 'access_removed') THEN
        RAISE EXCEPTION 'unsupported document access event kind: %', p_kind;
    END IF;

    -- Multiple writes to the same direct grant inside one source transaction
    -- collapse to its final effective state while preserving one event id.
    key := concat(
        'doc-access:', txid_current(), ':', p_document_id::text, ':', p_user_id::text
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
        'document',
        'events.documents.' || p_document_id::text,
        jsonb_build_object(
            'event_id', event_uuid,
            'kind', p_kind,
            'document_id', p_document_id,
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

CREATE OR REPLACE FUNCTION realtime_document_acl_outbox_trigger()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        IF OLD.principal_type = 'user' THEN
            PERFORM enqueue_realtime_document_access_event(
                'access_removed',
                OLD.document_id,
                OLD.workspace_id,
                OLD.principal_id,
                NULL
            );
        END IF;
        RETURN OLD;
    END IF;

    IF TG_OP = 'UPDATE'
       AND (OLD.workspace_id, OLD.document_id, OLD.principal_type, OLD.principal_id)
           IS DISTINCT FROM
           (NEW.workspace_id, NEW.document_id, NEW.principal_type, NEW.principal_id)
       AND OLD.principal_type = 'user' THEN
        PERFORM enqueue_realtime_document_access_event(
            'access_removed',
            OLD.document_id,
            OLD.workspace_id,
            OLD.principal_id,
            NULL
        );
    END IF;

    IF (TG_OP = 'INSERT'
        OR (OLD.workspace_id, OLD.document_id, OLD.principal_type, OLD.principal_id, OLD.role)
           IS DISTINCT FROM
           (NEW.workspace_id, NEW.document_id, NEW.principal_type, NEW.principal_id, NEW.role))
       AND NEW.principal_type = 'user' THEN
        PERFORM enqueue_realtime_document_access_event(
            'access_changed',
            NEW.document_id,
            NEW.workspace_id,
            NEW.principal_id,
            NEW.role
        );
    END IF;
    RETURN NEW;
END;
$$;

-- The trigger name is unchanged from 0061, so replacing its function changes
-- behavior atomically for existing installations and fresh databases alike.
