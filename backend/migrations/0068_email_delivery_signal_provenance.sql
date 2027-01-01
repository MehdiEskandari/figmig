-- Preserve how a downstream email outcome was learned. Provider acceptance
-- (SMTP 250 / SendGrid enqueue) remains separate from delivery or bounce
-- evidence, and mailbox observation must never masquerade as a provider event.
ALTER TABLE email_delivery_receipts
    ADD COLUMN delivery_signal text,
    ADD COLUMN bounce_signal text;

-- Existing rows predate explicit provenance. Keep them truthful rather than
-- inferring a signal from a filename or provider name.
UPDATE email_delivery_receipts
SET delivery_signal = 'legacy_unclassified'
WHERE delivery_status = 'delivered';

UPDATE email_delivery_receipts
SET bounce_signal = 'legacy_unclassified'
WHERE delivery_status = 'bounced';

ALTER TABLE email_delivery_receipts
    ADD CONSTRAINT email_delivery_receipts_delivery_signal_check CHECK (
        delivery_signal IS NULL
        OR delivery_signal IN (
            'provider_webhook',
            'provider_event_api',
            'rfc3464_dsn',
            'gmail_mailbox_observation',
            'mailbox_observation',
            'legacy_unclassified'
        )
    ),
    ADD CONSTRAINT email_delivery_receipts_bounce_signal_check CHECK (
        bounce_signal IS NULL
        OR bounce_signal IN (
            'provider_webhook',
            'provider_event_api',
            'rfc3464_dsn',
            'legacy_unclassified'
        )
    ),
    ADD CONSTRAINT email_delivery_receipts_outcome_provenance_check CHECK (
        (delivery_status = 'accepted'
            AND delivery_signal IS NULL
            AND bounce_signal IS NULL)
        OR (delivery_status = 'delivered'
            AND delivery_signal IS NOT NULL
            AND bounce_signal IS NULL
            AND evidence_ref IS NOT NULL)
        OR (delivery_status = 'bounced'
            AND delivery_signal IS NULL
            AND bounce_signal IS NOT NULL
            AND evidence_ref IS NOT NULL)
    );
