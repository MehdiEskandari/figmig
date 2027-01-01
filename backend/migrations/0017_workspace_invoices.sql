-- M15.x: workspace invoices, surfaced in the admin Billing →
-- Invoice history panel.
--
-- Real billing infra (Stripe) isn't wired yet; for now the row set
-- is *seeded deterministically* from `workspaces.created_at` by a
-- one-shot backfill: one invoice per month from creation up to the
-- previous full month, status `paid`, amount = $0 (free plan
-- baseline). When Stripe ships, the same table receives webhook
-- rows; the seeded zero-amount rows are harmless history.
--
-- Status values are intentionally Stripe-compatible
-- (paid|open|void|uncollectible) so the eventual migration is a
-- column-level swap, not a schema change.
CREATE TABLE workspace_invoices (
    id              UUID PRIMARY KEY,
    workspace_id    UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    -- Human-readable invoice number ("INV-2024-001", etc.). We
    -- generate sequential per-workspace until Stripe owns this.
    number          TEXT NOT NULL,
    -- Period the invoice covers (inclusive start, exclusive end).
    period_start    TIMESTAMPTZ NOT NULL,
    period_end      TIMESTAMPTZ NOT NULL,
    -- Issued / paid timestamps. Both populated for seeded rows;
    -- paid_at is NULL on Stripe's `open` invoices.
    issued_at       TIMESTAMPTZ NOT NULL,
    paid_at         TIMESTAMPTZ,
    amount_cents    BIGINT NOT NULL DEFAULT 0,
    currency        TEXT NOT NULL DEFAULT 'USD',
    status          TEXT NOT NULL DEFAULT 'paid'
                    CHECK (status IN ('paid','open','void','uncollectible')),
    pdf_url         TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Listing invoices for the admin panel ("newest first").
CREATE INDEX workspace_invoices_by_workspace_idx
    ON workspace_invoices (workspace_id, issued_at DESC);

-- Per-workspace invoice numbers are unique so the human-facing
-- "INV-2024-001" stays stable for the admin UI.
CREATE UNIQUE INDEX workspace_invoices_number_unique_idx
    ON workspace_invoices (workspace_id, number);
