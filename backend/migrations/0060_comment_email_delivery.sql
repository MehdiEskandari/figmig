-- Durable, grouped comment-email delivery.
--
-- Figma groups comment notifications and sends them every 30 minutes. The
-- source-event table is populated by database triggers so a process crash
-- after a comment/reaction commit cannot silently lose the outbound event.
-- The API dispatcher later expands closed time windows into one recipient +
-- document batch, claims batches with a lease, and records retry/sent state.

CREATE TABLE comment_email_events (
    id                     UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    document_id            UUID        NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    comment_id             UUID        NOT NULL REFERENCES comments(id) ON DELETE CASCADE,
    actor_user_id          UUID        REFERENCES users(id) ON DELETE SET NULL,
    event_kind             TEXT        NOT NULL CHECK (
        event_kind IN ('new_comment', 'reply', 'reaction', 'mention_edit')
    ),
    body_snapshot          TEXT        NOT NULL DEFAULT '',
    previous_body_snapshot TEXT,
    emoji                  TEXT,
    created_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
    expanded_at            TIMESTAMPTZ,
    CHECK (
        (event_kind = 'reaction' AND emoji IS NOT NULL)
        OR
        (event_kind <> 'reaction' AND emoji IS NULL)
    )
);

CREATE INDEX comment_email_events_unexpanded_idx
    ON comment_email_events (created_at, id)
    WHERE expanded_at IS NULL;

CREATE INDEX comment_email_events_comment_idx
    ON comment_email_events (comment_id, created_at DESC);

CREATE TABLE comment_email_batches (
    id                UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    recipient_user_id UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    document_id       UUID        NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    window_start      TIMESTAMPTZ NOT NULL,
    window_end        TIMESTAMPTZ NOT NULL,
    available_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    claimed_at        TIMESTAMPTZ,
    claim_token       UUID,
    sent_at           TIMESTAMPTZ,
    cancelled_at      TIMESTAMPTZ,
    attempt_count     INTEGER     NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
    last_error        TEXT,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (recipient_user_id, document_id, window_start)
);

CREATE INDEX comment_email_batches_ready_idx
    ON comment_email_batches (available_at, window_start, id)
    WHERE sent_at IS NULL AND cancelled_at IS NULL;

CREATE INDEX comment_email_batches_claim_idx
    ON comment_email_batches (claimed_at)
    WHERE sent_at IS NULL AND cancelled_at IS NULL;

CREATE TABLE comment_email_batch_events (
    batch_id UUID NOT NULL REFERENCES comment_email_batches(id) ON DELETE CASCADE,
    event_id UUID NOT NULL REFERENCES comment_email_events(id) ON DELETE CASCADE,
    reason   TEXT NOT NULL CHECK (reason IN ('everything', 'thread', 'mention')),
    PRIMARY KEY (batch_id, event_id)
);

CREATE INDEX comment_email_batch_events_event_idx
    ON comment_email_batch_events (event_id, batch_id);

-- Supports the automatic "two or more comments on this file" subscription
-- rule without scanning every comment in the document for each candidate.
CREATE INDEX comments_document_author_created_idx
    ON comments (document_id, author_user_id, created_at)
    WHERE author_user_id IS NOT NULL;

CREATE OR REPLACE FUNCTION enqueue_comment_email_event()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    INSERT INTO comment_email_events (
        document_id,
        comment_id,
        actor_user_id,
        event_kind,
        body_snapshot
    )
    VALUES (
        NEW.document_id,
        NEW.id,
        NEW.author_user_id,
        CASE WHEN NEW.parent_id IS NULL THEN 'new_comment' ELSE 'reply' END,
        NEW.body
    );
    RETURN NEW;
END;
$$;

CREATE TRIGGER comments_enqueue_email_event
AFTER INSERT ON comments
FOR EACH ROW
EXECUTE FUNCTION enqueue_comment_email_event();

-- Body edits only produce notifications for newly-added @mentions. Keeping
-- both snapshots lets the dispatcher calculate the set difference without
-- depending on the best-effort comment_mentions mirror.
CREATE OR REPLACE FUNCTION enqueue_comment_mention_edit_email_event()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    INSERT INTO comment_email_events (
        document_id,
        comment_id,
        actor_user_id,
        event_kind,
        body_snapshot,
        previous_body_snapshot
    )
    VALUES (
        NEW.document_id,
        NEW.id,
        NEW.author_user_id,
        'mention_edit',
        NEW.body,
        OLD.body
    );
    RETURN NEW;
END;
$$;

CREATE TRIGGER comments_enqueue_mention_edit_email_event
AFTER UPDATE OF body ON comments
FOR EACH ROW
WHEN (OLD.body IS DISTINCT FROM NEW.body)
EXECUTE FUNCTION enqueue_comment_mention_edit_email_event();

CREATE OR REPLACE FUNCTION enqueue_comment_reaction_email_event()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    owning_document_id UUID;
BEGIN
    SELECT document_id
      INTO owning_document_id
      FROM comments
     WHERE id = NEW.comment_id;

    IF owning_document_id IS NOT NULL THEN
        INSERT INTO comment_email_events (
            document_id,
            comment_id,
            actor_user_id,
            event_kind,
            emoji
        )
        VALUES (
            owning_document_id,
            NEW.comment_id,
            NEW.user_id,
            'reaction',
            NEW.emoji
        );
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER comment_reactions_enqueue_email_event
AFTER INSERT ON comment_reactions
FOR EACH ROW
EXECUTE FUNCTION enqueue_comment_reaction_email_event();

-- A reaction removed before any batch is delivered should not produce a
-- stale email. Deleting the source event cascades it out of unsent batches.
-- Once any recipient has received it, retain the event for auditability.
CREATE OR REPLACE FUNCTION cancel_comment_reaction_email_event()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    DELETE FROM comment_email_events e
     WHERE e.comment_id = OLD.comment_id
       AND e.actor_user_id = OLD.user_id
       AND e.event_kind = 'reaction'
       AND e.emoji = OLD.emoji
       AND NOT EXISTS (
           SELECT 1
             FROM comment_email_batch_events item
             JOIN comment_email_batches batch ON batch.id = item.batch_id
            WHERE item.event_id = e.id
              AND batch.sent_at IS NOT NULL
       );
    RETURN OLD;
END;
$$;

CREATE TRIGGER comment_reactions_cancel_email_event
AFTER DELETE ON comment_reactions
FOR EACH ROW
EXECUTE FUNCTION cancel_comment_reaction_email_event();
