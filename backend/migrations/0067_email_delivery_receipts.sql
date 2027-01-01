-- Redacted provider acceptance and delivery evidence for transactional mail.
-- Never store the recipient local-part, subject, or message body here.
CREATE TABLE email_delivery_receipts (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    flow text NOT NULL CHECK (
        flow IN (
            'comment_activity',
            'comment_mention',
            'comment_reply',
            'digest',
            'password_reset',
            'document_invite'
        )
    ),
    source_kind text NOT NULL,
    source_id uuid,
    recipient_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
    recipient_domain text NOT NULL CHECK (recipient_domain <> ''),
    provider text NOT NULL CHECK (provider IN ('log', 'smtp', 'sendgrid')),
    provider_message_id text,
    provider_response_code integer CHECK (
        provider_response_code IS NULL
        OR provider_response_code BETWEEN 100 AND 599
    ),
    accepted_at timestamptz NOT NULL,
    delivery_status text NOT NULL DEFAULT 'accepted' CHECK (
        delivery_status IN ('accepted', 'delivered', 'bounced')
    ),
    delivered_at timestamptz,
    bounced_at timestamptz,
    evidence_ref text,
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK (delivered_at IS NULL OR delivered_at >= accepted_at),
    CHECK (bounced_at IS NULL OR bounced_at >= accepted_at),
    CHECK (delivery_status <> 'delivered' OR delivered_at IS NOT NULL),
    CHECK (delivery_status <> 'bounced' OR bounced_at IS NOT NULL)
);

CREATE INDEX email_delivery_receipts_flow_accepted_idx
    ON email_delivery_receipts (flow, accepted_at DESC);

CREATE INDEX email_delivery_receipts_provider_message_idx
    ON email_delivery_receipts (provider, provider_message_id)
    WHERE provider_message_id IS NOT NULL;
