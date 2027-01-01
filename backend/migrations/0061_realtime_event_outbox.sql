-- Transactional realtime-event outbox.
--
-- Authorization and document-lifecycle mutations used to commit first and
-- publish to Redis/NATS afterward. A process or broker failure in that gap
-- left an already-open collaboration session trusting stale permissions or
-- an old authoritative document revision. This table is written in the same
-- PostgreSQL transaction as the source mutation; the API dispatcher leases,
-- retries, and publishes rows at least once.

CREATE TABLE realtime_event_outbox (
    id                      UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    event_type              TEXT        NOT NULL CHECK (
        event_type IN ('member', 'document')
    ),
    subject                 TEXT        NOT NULL,
    payload                 JSONB       NOT NULL,
    workspace_id            UUID,
    target_user_id          UUID,
    requires_authz_epoch    BOOLEAN     NOT NULL DEFAULT false,
    authz_epoch_bumped_at   TIMESTAMPTZ,
    available_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
    claimed_at              TIMESTAMPTZ,
    claim_token             UUID,
    attempt_count           INTEGER     NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
    published_at            TIMESTAMPTZ,
    last_error              TEXT,
    dedupe_key              TEXT        NOT NULL UNIQUE,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (
        NOT requires_authz_epoch
        OR (workspace_id IS NOT NULL AND target_user_id IS NOT NULL)
    )
);

CREATE INDEX realtime_event_outbox_ready_idx
    ON realtime_event_outbox (available_at, created_at, id)
    WHERE published_at IS NULL;

CREATE INDEX realtime_event_outbox_claim_idx
    ON realtime_event_outbox (claimed_at)
    WHERE published_at IS NULL;

-- Coalesce every authorization mutation for one (workspace, user) pair in a
-- transaction into one durable refresh. The precise low-latency event emitted
-- by the API still carries its real actor and role; this generic event is the
-- security fallback that survives a crash. A nil actor is deliberate because
-- database triggers cannot reliably infer the HTTP actor.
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
    SET payload = EXCLUDED.payload,
        available_at = LEAST(realtime_event_outbox.available_at, EXCLUDED.available_at);
END;
$$;

CREATE OR REPLACE FUNCTION enqueue_document_authz_invalidations(
    p_document_id UUID,
    p_workspace_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
AS $$
DECLARE
    affected_user_id UUID;
BEGIN
    FOR affected_user_id IN
        SELECT d.owner_user_id
          FROM documents d
         WHERE d.id = p_document_id
        UNION
        SELECT wm.user_id
          FROM workspace_members wm
         WHERE wm.workspace_id = p_workspace_id
        UNION
        SELECT acl.principal_id
          FROM document_acl acl
         WHERE acl.document_id = p_document_id
           AND acl.principal_type = 'user'
        UNION
        SELECT gm.user_id
          FROM document_group_acl grant_row
          JOIN workspace_group_members gm ON gm.group_id = grant_row.group_id
         WHERE grant_row.document_id = p_document_id
    LOOP
        PERFORM enqueue_realtime_authz_invalidation(
            p_workspace_id,
            affected_user_id,
            NULL
        );
    END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION enqueue_workspace_authz_invalidations(
    p_workspace_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
AS $$
DECLARE
    affected_user_id UUID;
BEGIN
    FOR affected_user_id IN
        SELECT wm.user_id
          FROM workspace_members wm
         WHERE wm.workspace_id = p_workspace_id
        UNION
        SELECT d.owner_user_id
          FROM documents d
         WHERE d.workspace_id = p_workspace_id
        UNION
        SELECT acl.principal_id
          FROM document_acl acl
         WHERE acl.workspace_id = p_workspace_id
           AND acl.principal_type = 'user'
        UNION
        SELECT gm.user_id
          FROM workspace_groups g
          JOIN workspace_group_members gm ON gm.group_id = g.id
          JOIN document_group_acl grant_row ON grant_row.group_id = g.id
         WHERE g.workspace_id = p_workspace_id
    LOOP
        PERFORM enqueue_realtime_authz_invalidation(
            p_workspace_id,
            affected_user_id,
            NULL
        );
    END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION realtime_workspace_member_outbox_trigger()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        PERFORM enqueue_realtime_authz_invalidation(
            OLD.workspace_id,
            OLD.user_id,
            NULL
        );
        RETURN OLD;
    END IF;

    IF TG_OP = 'UPDATE'
       AND (OLD.workspace_id, OLD.user_id, OLD.role)
           IS DISTINCT FROM (NEW.workspace_id, NEW.user_id, NEW.role) THEN
        PERFORM enqueue_realtime_authz_invalidation(
            OLD.workspace_id,
            OLD.user_id,
            NULL
        );
    END IF;

    IF TG_OP = 'INSERT'
       OR (OLD.workspace_id, OLD.user_id, OLD.role)
          IS DISTINCT FROM (NEW.workspace_id, NEW.user_id, NEW.role) THEN
        PERFORM enqueue_realtime_authz_invalidation(
            NEW.workspace_id,
            NEW.user_id,
            NEW.role
        );
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER workspace_members_realtime_outbox
AFTER INSERT OR UPDATE OR DELETE ON workspace_members
FOR EACH ROW
EXECUTE FUNCTION realtime_workspace_member_outbox_trigger();

CREATE OR REPLACE FUNCTION realtime_document_acl_outbox_trigger()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        IF OLD.principal_type = 'user' THEN
            PERFORM enqueue_realtime_authz_invalidation(
                OLD.workspace_id,
                OLD.principal_id,
                NULL
            );
        END IF;
        RETURN OLD;
    END IF;

    IF TG_OP = 'UPDATE'
       AND (OLD.workspace_id, OLD.principal_type, OLD.principal_id, OLD.role)
           IS DISTINCT FROM
           (NEW.workspace_id, NEW.principal_type, NEW.principal_id, NEW.role)
       AND OLD.principal_type = 'user' THEN
        PERFORM enqueue_realtime_authz_invalidation(
            OLD.workspace_id,
            OLD.principal_id,
            NULL
        );
    END IF;

    IF (TG_OP = 'INSERT'
        OR (OLD.workspace_id, OLD.principal_type, OLD.principal_id, OLD.role)
           IS DISTINCT FROM
           (NEW.workspace_id, NEW.principal_type, NEW.principal_id, NEW.role))
       AND NEW.principal_type = 'user' THEN
        PERFORM enqueue_realtime_authz_invalidation(
            NEW.workspace_id,
            NEW.principal_id,
            NEW.role
        );
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER document_acl_realtime_outbox
AFTER INSERT OR UPDATE OR DELETE ON document_acl
FOR EACH ROW
EXECUTE FUNCTION realtime_document_acl_outbox_trigger();

CREATE OR REPLACE FUNCTION realtime_group_member_outbox_trigger()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    owning_workspace_id UUID;
BEGIN
    IF TG_OP = 'DELETE' OR TG_OP = 'UPDATE' THEN
        SELECT workspace_id INTO owning_workspace_id
          FROM workspace_groups
         WHERE id = OLD.group_id;
        IF owning_workspace_id IS NOT NULL THEN
            PERFORM enqueue_realtime_authz_invalidation(
                owning_workspace_id,
                OLD.user_id,
                NULL
            );
        END IF;
    END IF;

    IF TG_OP = 'INSERT' OR TG_OP = 'UPDATE' THEN
        SELECT workspace_id INTO owning_workspace_id
          FROM workspace_groups
         WHERE id = NEW.group_id;
        IF owning_workspace_id IS NOT NULL THEN
            PERFORM enqueue_realtime_authz_invalidation(
                owning_workspace_id,
                NEW.user_id,
                NULL
            );
        END IF;
        RETURN NEW;
    END IF;
    RETURN OLD;
END;
$$;

-- BEFORE preserves the parent group row during ordinary deletes. A separate
-- parent trigger below covers the PostgreSQL cascade ordering case.
CREATE TRIGGER workspace_group_members_realtime_outbox
BEFORE INSERT OR UPDATE OR DELETE ON workspace_group_members
FOR EACH ROW
EXECUTE FUNCTION realtime_group_member_outbox_trigger();

CREATE OR REPLACE FUNCTION enqueue_group_authz_invalidations(p_group_id UUID)
RETURNS VOID
LANGUAGE plpgsql
AS $$
DECLARE
    owning_workspace_id UUID;
    affected_user_id UUID;
BEGIN
    SELECT workspace_id INTO owning_workspace_id
      FROM workspace_groups
     WHERE id = p_group_id;
    IF owning_workspace_id IS NULL THEN
        RETURN;
    END IF;

    FOR affected_user_id IN
        SELECT user_id
          FROM workspace_group_members
         WHERE group_id = p_group_id
    LOOP
        PERFORM enqueue_realtime_authz_invalidation(
            owning_workspace_id,
            affected_user_id,
            NULL
        );
    END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION realtime_document_group_acl_outbox_trigger()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    IF TG_OP = 'DELETE' OR TG_OP = 'UPDATE' THEN
        PERFORM enqueue_group_authz_invalidations(OLD.group_id);
    END IF;
    IF TG_OP = 'INSERT' OR TG_OP = 'UPDATE' THEN
        PERFORM enqueue_group_authz_invalidations(NEW.group_id);
        RETURN NEW;
    END IF;
    RETURN OLD;
END;
$$;

CREATE TRIGGER document_group_acl_realtime_outbox
BEFORE INSERT OR UPDATE OR DELETE ON document_group_acl
FOR EACH ROW
EXECUTE FUNCTION realtime_document_group_acl_outbox_trigger();

CREATE OR REPLACE FUNCTION realtime_workspace_group_delete_outbox_trigger()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    -- Only an authorization-bearing group needs a refresh; groups with no
    -- document grants do not change any effective document role.
    IF EXISTS (
        SELECT 1 FROM document_group_acl WHERE group_id = OLD.id
    ) THEN
        PERFORM enqueue_group_authz_invalidations(OLD.id);
    END IF;
    RETURN OLD;
END;
$$;

CREATE TRIGGER workspace_groups_delete_realtime_outbox
BEFORE DELETE ON workspace_groups
FOR EACH ROW
EXECUTE FUNCTION realtime_workspace_group_delete_outbox_trigger();

CREATE OR REPLACE FUNCTION realtime_document_boundary_outbox_trigger()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        PERFORM enqueue_document_authz_invalidations(OLD.id, OLD.workspace_id);
        RETURN OLD;
    END IF;

    IF OLD.deleted_at IS DISTINCT FROM NEW.deleted_at
       OR OLD.workspace_id IS DISTINCT FROM NEW.workspace_id
       OR OLD.owner_user_id IS DISTINCT FROM NEW.owner_user_id THEN
        PERFORM enqueue_document_authz_invalidations(OLD.id, OLD.workspace_id);
        IF OLD.workspace_id IS DISTINCT FROM NEW.workspace_id
           OR OLD.owner_user_id IS DISTINCT FROM NEW.owner_user_id THEN
            PERFORM enqueue_realtime_authz_invalidation(
                NEW.workspace_id,
                NEW.owner_user_id,
                NULL
            );
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER documents_realtime_boundary_outbox
BEFORE UPDATE OR DELETE ON documents
FOR EACH ROW
EXECUTE FUNCTION realtime_document_boundary_outbox_trigger();

CREATE OR REPLACE FUNCTION realtime_workspace_boundary_outbox_trigger()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    IF TG_OP = 'DELETE'
       OR OLD.deleted_at IS DISTINCT FROM NEW.deleted_at THEN
        PERFORM enqueue_workspace_authz_invalidations(OLD.id);
    END IF;
    IF TG_OP = 'DELETE' THEN
        RETURN OLD;
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER workspaces_realtime_boundary_outbox
BEFORE UPDATE OR DELETE ON workspaces
FOR EACH ROW
EXECUTE FUNCTION realtime_workspace_boundary_outbox_trigger();
