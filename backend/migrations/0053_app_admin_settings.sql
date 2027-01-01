-- Singleton, product-owner managed runtime settings.
--
-- Non-secret values stay in JSON documents so individual provider schemas can
-- evolve without a migration for every field. Provider credentials are kept in
-- dedicated encrypted columns and are never returned by the admin API.

CREATE TABLE app_admin_settings (
    singleton                 BOOLEAN     PRIMARY KEY DEFAULT TRUE CHECK (singleton),
    general                   JSONB       NOT NULL DEFAULT '{}'::jsonb,
    sms                       JSONB       NOT NULL DEFAULT '{}'::jsonb,
    billing                   JSONB       NOT NULL DEFAULT '{}'::jsonb,
    sms_api_key_encrypted     TEXT,
    stripe_secret_encrypted   TEXT,
    stripe_webhook_encrypted  TEXT,
    updated_at                TIMESTAMPTZ NOT NULL DEFAULT now()
);
