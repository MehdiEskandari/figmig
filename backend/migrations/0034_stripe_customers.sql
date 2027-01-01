-- Stripe customer / subscription mirror per workspace.
--
-- One row per workspace that has ever entered the Stripe checkout
-- flow. The row is created lazily on the first
-- `POST /v1/billing/checkout` call when no customer exists for the
-- workspace, and is then updated by Stripe webhooks
-- (`customer.subscription.{updated,deleted}` +
-- `checkout.session.completed`) to mirror the live subscription
-- state. The viewer + admin UIs read `workspaces.plan` directly;
-- this table is the bookkeeping for the `current_plan` /
-- `current_period_end` Stripe drives.

CREATE TABLE stripe_customers (
    workspace_id        UUID PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
    stripe_customer_id  TEXT NOT NULL UNIQUE,
    stripe_subscription_id  TEXT,
    current_plan        TEXT NOT NULL DEFAULT 'free',
    current_period_end  TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);
