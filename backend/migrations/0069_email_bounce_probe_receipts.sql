-- Give controlled production bounce probes their own truthful receipt flow.
ALTER TABLE email_delivery_receipts
    DROP CONSTRAINT email_delivery_receipts_flow_check;

ALTER TABLE email_delivery_receipts
    ADD CONSTRAINT email_delivery_receipts_flow_check CHECK (
        flow IN (
            'comment_activity',
            'comment_mention',
            'comment_reply',
            'digest',
            'password_reset',
            'document_invite',
            'bounce_probe'
        )
    );
