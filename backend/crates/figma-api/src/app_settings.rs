//! Owner-managed product settings with environment-variable precedence.
//!
//! Secrets are AES-256-GCM encrypted before they reach Postgres and are never
//! returned by the API. Deployments can keep using environment variables; an
//! explicitly present env var always wins and the admin UI marks that field as
//! locked by the deployment.

use aes_gcm::aead::{Aead, KeyInit, Payload};
use aes_gcm::{Aes256Gcm, Nonce};
use axum::extract::State;
use axum::http::HeaderMap;
use axum::Json;
use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine;
use chrono::{DateTime, Utc};
use rand::RngCore;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use sqlx::FromRow;

use crate::app_admin::require_app_admin;
use crate::app_admin_ops::record_admin_audit;
use crate::error::ApiError;
use crate::state::AppState;

const SMSIR_DEFAULT_BASE: &str = "https://api.sms.ir";

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(default)]
pub struct GeneralSettings {
    pub product_name: String,
    pub support_email: String,
    pub public_base_url: String,
    pub default_locale: String,
    pub default_timezone: String,
    pub public_signup_enabled: bool,
}

impl Default for GeneralSettings {
    fn default() -> Self {
        Self {
            product_name: "Figmig".into(),
            support_email: String::new(),
            public_base_url: String::new(),
            default_locale: "en".into(),
            default_timezone: "UTC".into(),
            // Public password signup is unsafe until the deployment has an
            // externally-delivering email provider and explicitly enables the
            // independent verification flow.
            public_signup_enabled: false,
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(default)]
pub struct SmsSettings {
    pub enabled: bool,
    pub template_id: i64,
    pub code_parameter: String,
    pub base_url: String,
    pub timeout_ms: u64,
    pub otp_ttl_seconds: u64,
    pub resend_after_seconds: u64,
    pub max_attempts: u32,
}

impl Default for SmsSettings {
    fn default() -> Self {
        Self {
            enabled: false,
            template_id: 0,
            code_parameter: "Code".into(),
            base_url: SMSIR_DEFAULT_BASE.into(),
            timeout_ms: 5_000,
            otp_ttl_seconds: 120,
            resend_after_seconds: 60,
            max_attempts: 5,
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize, Default)]
#[serde(default)]
pub struct BillingSettings {
    pub enabled: bool,
    pub professional_price_id: String,
    pub team_price_id: String,
    pub enterprise_price_id: String,
}

#[derive(Clone, Debug)]
pub struct SmsRuntimeConfig {
    pub enabled: bool,
    pub api_key: String,
    pub template_id: i64,
    pub code_parameter: String,
    pub base_url: String,
    pub timeout_ms: u64,
    pub otp_ttl_seconds: u64,
    pub resend_after_seconds: u64,
    pub max_attempts: u32,
}

#[derive(Clone, Debug)]
pub struct BillingRuntimeConfig {
    pub enabled: bool,
    pub secret_key: String,
    pub webhook_secret: String,
    pub professional_price_id: String,
    pub team_price_id: String,
    pub enterprise_price_id: String,
}

impl BillingRuntimeConfig {
    pub fn price_for_plan(&self, plan: &str) -> Option<&str> {
        match plan {
            "professional" => Some(self.professional_price_id.as_str()),
            "team" => Some(self.team_price_id.as_str()),
            "enterprise" => Some(self.enterprise_price_id.as_str()),
            _ => None,
        }
        .filter(|value| !value.is_empty())
    }

    pub fn plan_for_price(&self, price_id: &str) -> Option<&'static str> {
        [
            (&self.professional_price_id, "professional"),
            (&self.team_price_id, "team"),
            (&self.enterprise_price_id, "enterprise"),
        ]
        .into_iter()
        .find_map(|(candidate, plan)| {
            (candidate == price_id && !candidate.is_empty()).then_some(plan)
        })
    }
}

#[derive(Debug, FromRow)]
struct SettingsRow {
    general: serde_json::Value,
    sms: serde_json::Value,
    billing: serde_json::Value,
    sms_api_key_encrypted: Option<String>,
    stripe_secret_encrypted: Option<String>,
    stripe_webhook_encrypted: Option<String>,
    updated_at: DateTime<Utc>,
}

#[derive(Debug, Deserialize)]
pub struct SaveSmsSettings {
    pub enabled: bool,
    pub template_id: i64,
    pub code_parameter: String,
    pub base_url: String,
    pub timeout_ms: u64,
    pub otp_ttl_seconds: u64,
    pub resend_after_seconds: u64,
    pub max_attempts: u32,
    #[serde(default)]
    pub api_key: Option<String>,
    #[serde(default)]
    pub clear_api_key: bool,
}

#[derive(Debug, Deserialize)]
pub struct SaveBillingSettings {
    pub enabled: bool,
    pub professional_price_id: String,
    pub team_price_id: String,
    pub enterprise_price_id: String,
    #[serde(default)]
    pub secret_key: Option<String>,
    #[serde(default)]
    pub webhook_secret: Option<String>,
    #[serde(default)]
    pub clear_secret_key: bool,
    #[serde(default)]
    pub clear_webhook_secret: bool,
}

#[derive(Debug, Deserialize)]
pub struct SmsTestRequest {
    #[serde(default = "credentials_mode")]
    pub mode: String,
    pub phone: Option<String>,
}

fn credentials_mode() -> String {
    "credentials".into()
}

fn env_value(name: &str) -> Option<String> {
    std::env::var(name)
        .ok()
        .map(|value| value.trim().to_owned())
}

fn env_nonempty(name: &str) -> Option<String> {
    env_value(name).filter(|value| !value.is_empty())
}

fn env_bool(name: &str) -> Option<bool> {
    env_value(name).and_then(|value| match value.to_ascii_lowercase().as_str() {
        "true" | "1" | "yes" | "on" => Some(true),
        "false" | "0" | "no" | "off" => Some(false),
        _ => None,
    })
}

fn env_parse<T: std::str::FromStr>(name: &str) -> Option<T> {
    env_nonempty(name).and_then(|value| value.parse().ok())
}

async fn load_row(pool: &figma_storage::PgPool) -> Result<Option<SettingsRow>, ApiError> {
    sqlx::query_as::<_, SettingsRow>(
        r#"
        SELECT general, sms, billing, sms_api_key_encrypted,
               stripe_secret_encrypted, stripe_webhook_encrypted, updated_at
        FROM app_admin_settings
        WHERE singleton = TRUE
        "#,
    )
    .fetch_optional(pool)
    .await
    .map_err(ApiError::from)
}

fn decode_section<T: for<'de> Deserialize<'de> + Default>(value: &serde_json::Value) -> T {
    serde_json::from_value(value.clone()).unwrap_or_default()
}

fn settings_key() -> Result<[u8; 32], ApiError> {
    let material = env_nonempty("FIGMA_SETTINGS_MASTER_KEY")
        .or_else(|| env_nonempty("FIGMA_ADMIN_OTP_PEPPER"))
        .ok_or_else(|| {
            ApiError::ServiceUnavailable(
                "set FIGMA_SETTINGS_MASTER_KEY before storing provider secrets".into(),
            )
        })?;
    if material.len() < 24 {
        return Err(ApiError::ServiceUnavailable(
            "FIGMA_SETTINGS_MASTER_KEY must contain at least 24 characters".into(),
        ));
    }
    let digest = Sha256::digest(format!("figma-admin-settings:v1:{material}"));
    let mut key = [0_u8; 32];
    key.copy_from_slice(&digest);
    Ok(key)
}

fn encrypt_secret(secret: &str, label: &str) -> Result<String, ApiError> {
    let key = settings_key()?;
    let cipher = Aes256Gcm::new_from_slice(&key)
        .map_err(|error| ApiError::Internal(anyhow::anyhow!("settings cipher: {error}")))?;
    let mut nonce_bytes = [0_u8; 12];
    rand::rngs::OsRng.fill_bytes(&mut nonce_bytes);
    let encrypted = cipher
        .encrypt(
            Nonce::from_slice(&nonce_bytes),
            Payload {
                msg: secret.as_bytes(),
                aad: label.as_bytes(),
            },
        )
        .map_err(|_| ApiError::Internal(anyhow::anyhow!("encrypt settings secret")))?;
    let mut envelope = nonce_bytes.to_vec();
    envelope.extend(encrypted);
    Ok(format!("v1:{}", BASE64.encode(envelope)))
}

fn decrypt_secret(value: Option<&str>, label: &str) -> Result<String, ApiError> {
    let Some(value) = value.filter(|value| !value.is_empty()) else {
        return Ok(String::new());
    };
    let encoded = value.strip_prefix("v1:").ok_or_else(|| {
        ApiError::Internal(anyhow::anyhow!("unsupported settings secret envelope"))
    })?;
    let envelope = BASE64
        .decode(encoded)
        .map_err(|error| ApiError::Internal(anyhow::anyhow!("decode settings secret: {error}")))?;
    if envelope.len() < 29 {
        return Err(ApiError::Internal(anyhow::anyhow!(
            "invalid settings secret envelope"
        )));
    }
    let key = settings_key()?;
    let cipher = Aes256Gcm::new_from_slice(&key)
        .map_err(|error| ApiError::Internal(anyhow::anyhow!("settings cipher: {error}")))?;
    let clear = cipher
        .decrypt(
            Nonce::from_slice(&envelope[..12]),
            Payload {
                msg: &envelope[12..],
                aad: label.as_bytes(),
            },
        )
        .map_err(|_| ApiError::Internal(anyhow::anyhow!("decrypt settings secret")))?;
    String::from_utf8(clear)
        .map_err(|error| ApiError::Internal(anyhow::anyhow!("settings secret utf8: {error}")))
}

fn validate_url(value: &str, field: &str, allow_empty: bool) -> Result<(), ApiError> {
    if allow_empty && value.is_empty() {
        return Ok(());
    }
    let lower = value.to_ascii_lowercase();
    let secure = lower.starts_with("https://");
    let loopback = lower.starts_with("http://127.0.0.1") || lower.starts_with("http://localhost");
    if !secure && !loopback {
        return Err(ApiError::BadRequest(format!(
            "{field} must use https (http is allowed only for localhost)"
        )));
    }
    Ok(())
}

fn validate_general(value: &GeneralSettings) -> Result<(), ApiError> {
    let name_len = value.product_name.trim().chars().count();
    if !(2..=80).contains(&name_len) {
        return Err(ApiError::BadRequest(
            "product_name must be 2–80 characters".into(),
        ));
    }
    if !value.support_email.is_empty()
        && (!value.support_email.contains('@') || value.support_email.len() > 254)
    {
        return Err(ApiError::BadRequest("support_email is not valid".into()));
    }
    validate_url(&value.public_base_url, "public_base_url", true)?;
    if value.default_locale.is_empty() || value.default_locale.len() > 20 {
        return Err(ApiError::BadRequest("default_locale is not valid".into()));
    }
    if value.default_timezone.is_empty()
        || value.default_timezone.len() > 64
        || value.default_timezone.chars().any(char::is_whitespace)
    {
        return Err(ApiError::BadRequest("default_timezone is not valid".into()));
    }
    Ok(())
}

fn validate_sms(value: &SmsSettings) -> Result<(), ApiError> {
    validate_url(value.base_url.trim_end_matches('/'), "base_url", false)?;
    if value.enabled && value.template_id <= 0 {
        return Err(ApiError::BadRequest(
            "template_id is required when SMS login is enabled".into(),
        ));
    }
    let mut chars = value.code_parameter.chars();
    if value.code_parameter.len() > 32
        || !chars.next().is_some_and(|c| c.is_ascii_alphabetic())
        || !chars.all(|c| c.is_ascii_alphanumeric() || c == '_')
    {
        return Err(ApiError::BadRequest(
            "code_parameter must start with a letter and contain only letters, numbers, or _"
                .into(),
        ));
    }
    if !(1_000..=30_000).contains(&value.timeout_ms) {
        return Err(ApiError::BadRequest(
            "timeout_ms must be between 1000 and 30000".into(),
        ));
    }
    if !(60..=600).contains(&value.otp_ttl_seconds) {
        return Err(ApiError::BadRequest(
            "otp_ttl_seconds must be between 60 and 600".into(),
        ));
    }
    if !(15..=300).contains(&value.resend_after_seconds) {
        return Err(ApiError::BadRequest(
            "resend_after_seconds must be between 15 and 300".into(),
        ));
    }
    if !(3..=10).contains(&value.max_attempts) {
        return Err(ApiError::BadRequest(
            "max_attempts must be between 3 and 10".into(),
        ));
    }
    Ok(())
}

fn validate_price(value: &str, field: &str) -> Result<(), ApiError> {
    if !value.is_empty() && !value.starts_with("price_") {
        return Err(ApiError::BadRequest(format!(
            "{field} must be a Stripe price_ id"
        )));
    }
    Ok(())
}

fn validate_billing(value: &BillingSettings) -> Result<(), ApiError> {
    validate_price(&value.professional_price_id, "professional_price_id")?;
    validate_price(&value.team_price_id, "team_price_id")?;
    validate_price(&value.enterprise_price_id, "enterprise_price_id")?;
    Ok(())
}

pub async fn load_general_settings(
    pool: &figma_storage::PgPool,
) -> Result<GeneralSettings, ApiError> {
    let mut settings: GeneralSettings = load_row(pool)
        .await?
        .map(|row| decode_section(&row.general))
        .unwrap_or_default();
    if let Some(value) = env_nonempty("FIGMA_PRODUCT_NAME") {
        settings.product_name = value;
    }
    if let Some(value) = env_nonempty("SUPPORT_EMAIL") {
        settings.support_email = value;
    }
    if let Some(value) = env_nonempty("PUBLIC_BASE_URL") {
        settings.public_base_url = value;
    }
    if let Some(value) = env_nonempty("DEFAULT_LOCALE") {
        settings.default_locale = value;
    }
    if let Some(value) = env_nonempty("DEFAULT_TIMEZONE") {
        settings.default_timezone = value;
    }
    if let Some(value) = env_bool("PUBLIC_SIGNUP_ENABLED") {
        settings.public_signup_enabled = value;
    }
    Ok(settings)
}

/// Deployment-level gate for issuing mailbox-verification credentials. This
/// is deliberately opt-in and separate from the owner-managed signup toggle:
/// enabling signup in the database cannot silently activate an incomplete or
/// non-delivering identity flow.
pub fn email_verification_issuance_enabled() -> bool {
    env_bool("EMAIL_VERIFICATION_ENABLED").unwrap_or(false)
}

/// Anonymous bearer-link sharing is intentionally opt-in. The beta release is
/// invite-only; a deployment must explicitly enable this surface after its
/// ingress, abuse controls, expiry policy, and support process are qualified.
pub fn public_share_enabled() -> bool {
    env_bool("PUBLIC_SHARE_ENABLED").unwrap_or(false)
}

pub async fn load_sms_runtime_config(
    pool: &figma_storage::PgPool,
) -> Result<SmsRuntimeConfig, ApiError> {
    let row = load_row(pool).await?;
    let saved: SmsSettings = row
        .as_ref()
        .map(|row| decode_section(&row.sms))
        .unwrap_or_default();
    let api_key = if let Some(value) = env_nonempty("SMSIR_API_KEY") {
        value
    } else {
        decrypt_secret(
            row.as_ref()
                .and_then(|row| row.sms_api_key_encrypted.as_deref()),
            "smsir-api-key",
        )?
    };
    Ok(SmsRuntimeConfig {
        enabled: env_bool("SMSIR_ENABLED").unwrap_or(saved.enabled),
        api_key,
        template_id: env_parse("SMSIR_TEMPLATE_ID").unwrap_or(saved.template_id),
        code_parameter: env_nonempty("SMSIR_CODE_PARAMETER").unwrap_or(saved.code_parameter),
        base_url: env_nonempty("SMSIR_BASE_URL")
            .unwrap_or(saved.base_url)
            .trim_end_matches('/')
            .to_owned(),
        timeout_ms: env_parse("SMSIR_TIMEOUT_MS").unwrap_or(saved.timeout_ms),
        otp_ttl_seconds: env_parse("PHONE_OTP_TTL_SECONDS").unwrap_or(saved.otp_ttl_seconds),
        resend_after_seconds: env_parse("PHONE_OTP_RESEND_SECONDS")
            .unwrap_or(saved.resend_after_seconds),
        max_attempts: env_parse("PHONE_OTP_MAX_ATTEMPTS").unwrap_or(saved.max_attempts),
    })
}

pub async fn load_billing_runtime_config(
    pool: &figma_storage::PgPool,
) -> Result<BillingRuntimeConfig, ApiError> {
    let row = load_row(pool).await?;
    let saved: BillingSettings = row
        .as_ref()
        .map(|row| decode_section(&row.billing))
        .unwrap_or_default();
    let secret_key = if let Some(value) = env_nonempty("STRIPE_SECRET_KEY") {
        value
    } else {
        decrypt_secret(
            row.as_ref()
                .and_then(|row| row.stripe_secret_encrypted.as_deref()),
            "stripe-secret-key",
        )?
    };
    let webhook_secret = if let Some(value) = env_nonempty("STRIPE_WEBHOOK_SECRET") {
        value
    } else {
        decrypt_secret(
            row.as_ref()
                .and_then(|row| row.stripe_webhook_encrypted.as_deref()),
            "stripe-webhook-secret",
        )?
    };
    let has_saved_row = row.is_some();
    Ok(BillingRuntimeConfig {
        enabled: env_bool("STRIPE_ENABLED").unwrap_or(if has_saved_row {
            saved.enabled
        } else {
            !secret_key.is_empty()
        }),
        secret_key,
        webhook_secret,
        professional_price_id: env_nonempty("STRIPE_PRICE_PROFESSIONAL")
            .unwrap_or(saved.professional_price_id),
        team_price_id: env_nonempty("STRIPE_PRICE_TEAM").unwrap_or(saved.team_price_id),
        enterprise_price_id: env_nonempty("STRIPE_PRICE_ENTERPRISE")
            .unwrap_or(saved.enterprise_price_id),
    })
}

fn env_locks(names: &[&str]) -> serde_json::Value {
    serde_json::Value::Object(
        names
            .iter()
            .map(|name| {
                (
                    (*name).to_owned(),
                    serde_json::Value::Bool(std::env::var_os(name).is_some()),
                )
            })
            .collect(),
    )
}

pub async fn get_settings(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<serde_json::Value>, ApiError> {
    require_app_admin(&state, &headers).await?;
    let row = load_row(&state.pg).await?;
    let general = load_general_settings(&state.pg).await?;
    let sms = load_sms_runtime_config(&state.pg).await?;
    let billing = load_billing_runtime_config(&state.pg).await?;
    let sms_api_configured = !sms.api_key.is_empty();
    let stripe_secret_configured = !billing.secret_key.is_empty();
    let stripe_webhook_configured = !billing.webhook_secret.is_empty();
    Ok(Json(serde_json::json!({
        "general": general,
        "sms": {
            "enabled": sms.enabled,
            "template_id": sms.template_id,
            "code_parameter": sms.code_parameter,
            "base_url": sms.base_url,
            "timeout_ms": sms.timeout_ms,
            "otp_ttl_seconds": sms.otp_ttl_seconds,
            "resend_after_seconds": sms.resend_after_seconds,
            "max_attempts": sms.max_attempts,
            "api_key_configured": sms_api_configured,
            "api_key_source": if env_nonempty("SMSIR_API_KEY").is_some() { "environment" } else if sms_api_configured { "database" } else { "none" },
            "ready": sms.enabled && sms_api_configured && sms.template_id > 0,
            "docs_url": "https://sms.ir/rest-api/"
        },
        "billing": {
            "enabled": billing.enabled,
            "professional_price_id": billing.professional_price_id,
            "team_price_id": billing.team_price_id,
            "enterprise_price_id": billing.enterprise_price_id,
            "secret_key_configured": stripe_secret_configured,
            "webhook_secret_configured": stripe_webhook_configured,
            "secret_key_source": if env_nonempty("STRIPE_SECRET_KEY").is_some() { "environment" } else if stripe_secret_configured { "database" } else { "none" },
            "webhook_secret_source": if env_nonempty("STRIPE_WEBHOOK_SECRET").is_some() { "environment" } else if stripe_webhook_configured { "database" } else { "none" },
            "ready": billing.enabled && stripe_secret_configured && stripe_webhook_configured && billing.price_for_plan("professional").is_some() && billing.price_for_plan("team").is_some() && billing.price_for_plan("enterprise").is_some(),
            "webhook_path": "/v1/billing/webhook",
            "docs_url": "https://docs.stripe.com/keys"
        },
        "locks": {
            "general": env_locks(&["FIGMA_PRODUCT_NAME", "SUPPORT_EMAIL", "PUBLIC_BASE_URL", "DEFAULT_LOCALE", "DEFAULT_TIMEZONE", "PUBLIC_SIGNUP_ENABLED"]),
            "sms": env_locks(&["SMSIR_ENABLED", "SMSIR_API_KEY", "SMSIR_TEMPLATE_ID", "SMSIR_CODE_PARAMETER", "SMSIR_BASE_URL", "SMSIR_TIMEOUT_MS", "PHONE_OTP_TTL_SECONDS", "PHONE_OTP_RESEND_SECONDS", "PHONE_OTP_MAX_ATTEMPTS"]),
            "billing": env_locks(&["STRIPE_ENABLED", "STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET", "STRIPE_PRICE_PROFESSIONAL", "STRIPE_PRICE_TEAM", "STRIPE_PRICE_ENTERPRISE"])
        },
        "updated_at": row.map(|row| row.updated_at),
        "secret_storage_ready": settings_key().is_ok()
    })))
}

pub async fn save_general(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(mut value): Json<GeneralSettings>,
) -> Result<Json<serde_json::Value>, ApiError> {
    require_app_admin(&state, &headers).await?;
    value.product_name = value.product_name.trim().to_owned();
    value.support_email = value.support_email.trim().to_ascii_lowercase();
    value.public_base_url = value
        .public_base_url
        .trim()
        .trim_end_matches('/')
        .to_owned();
    value.default_locale = value.default_locale.trim().to_owned();
    value.default_timezone = value.default_timezone.trim().to_owned();
    validate_general(&value)?;
    let json = serde_json::to_value(&value)
        .map_err(|error| ApiError::Internal(anyhow::anyhow!("encode general settings: {error}")))?;
    sqlx::query(
        r#"INSERT INTO app_admin_settings (singleton, general)
           VALUES (TRUE, $1)
           ON CONFLICT (singleton) DO UPDATE SET general = EXCLUDED.general, updated_at = now()"#,
    )
    .bind(json)
    .execute(&state.pg)
    .await?;
    record_admin_audit(
        &state,
        "settings.general_updated",
        "settings",
        Some("general".into()),
        Some("General settings".into()),
        None,
        serde_json::json!({ "public_signup_enabled": value.public_signup_enabled }),
    )
    .await?;
    Ok(Json(
        serde_json::json!({ "ok": true, "message": "General settings saved." }),
    ))
}

pub async fn save_sms(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(request): Json<SaveSmsSettings>,
) -> Result<Json<serde_json::Value>, ApiError> {
    require_app_admin(&state, &headers).await?;
    let value = SmsSettings {
        enabled: request.enabled,
        template_id: request.template_id,
        code_parameter: request.code_parameter.trim().to_owned(),
        base_url: request.base_url.trim().trim_end_matches('/').to_owned(),
        timeout_ms: request.timeout_ms,
        otp_ttl_seconds: request.otp_ttl_seconds,
        resend_after_seconds: request.resend_after_seconds,
        max_attempts: request.max_attempts,
    };
    validate_sms(&value)?;
    let existing = load_row(&state.pg).await?;
    let secret = request
        .api_key
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty());
    let encrypted = if request.clear_api_key {
        None
    } else if let Some(secret) = secret {
        Some(encrypt_secret(secret, "smsir-api-key")?)
    } else {
        existing.and_then(|row| row.sms_api_key_encrypted)
    };
    if value.enabled && env_nonempty("SMSIR_API_KEY").is_none() && encrypted.is_none() {
        return Err(ApiError::BadRequest(
            "an SMS.ir API key is required when SMS login is enabled".into(),
        ));
    }
    let json = serde_json::to_value(&value)
        .map_err(|error| ApiError::Internal(anyhow::anyhow!("encode sms settings: {error}")))?;
    sqlx::query(
        r#"INSERT INTO app_admin_settings (singleton, sms, sms_api_key_encrypted)
           VALUES (TRUE, $1, $2)
           ON CONFLICT (singleton) DO UPDATE
           SET sms = EXCLUDED.sms, sms_api_key_encrypted = EXCLUDED.sms_api_key_encrypted, updated_at = now()"#,
    )
    .bind(json)
    .bind(encrypted)
    .execute(&state.pg)
    .await?;
    record_admin_audit(&state, "settings.sms_updated", "settings", Some("sms".into()), Some("SMS.ir settings".into()), None, serde_json::json!({ "enabled": value.enabled, "template_id": value.template_id, "secret_changed": secret.is_some() || request.clear_api_key })).await?;
    Ok(Json(
        serde_json::json!({ "ok": true, "message": "SMS settings saved." }),
    ))
}

pub async fn save_billing(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(request): Json<SaveBillingSettings>,
) -> Result<Json<serde_json::Value>, ApiError> {
    require_app_admin(&state, &headers).await?;
    let value = BillingSettings {
        enabled: request.enabled,
        professional_price_id: request.professional_price_id.trim().to_owned(),
        team_price_id: request.team_price_id.trim().to_owned(),
        enterprise_price_id: request.enterprise_price_id.trim().to_owned(),
    };
    validate_billing(&value)?;
    let existing = load_row(&state.pg).await?;
    let old_secret = existing
        .as_ref()
        .and_then(|row| row.stripe_secret_encrypted.clone());
    let old_webhook = existing
        .as_ref()
        .and_then(|row| row.stripe_webhook_encrypted.clone());
    let secret_value = request
        .secret_key
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty());
    let webhook_value = request
        .webhook_secret
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty());
    let secret = if request.clear_secret_key {
        None
    } else if let Some(secret) = secret_value {
        Some(encrypt_secret(secret, "stripe-secret-key")?)
    } else {
        old_secret
    };
    let webhook = if request.clear_webhook_secret {
        None
    } else if let Some(secret) = webhook_value {
        Some(encrypt_secret(secret, "stripe-webhook-secret")?)
    } else {
        old_webhook
    };
    if value.enabled && env_nonempty("STRIPE_SECRET_KEY").is_none() && secret.is_none() {
        return Err(ApiError::BadRequest(
            "a Stripe secret key is required when billing is enabled".into(),
        ));
    }
    let json = serde_json::to_value(&value)
        .map_err(|error| ApiError::Internal(anyhow::anyhow!("encode billing settings: {error}")))?;
    sqlx::query(
        r#"INSERT INTO app_admin_settings (singleton, billing, stripe_secret_encrypted, stripe_webhook_encrypted)
           VALUES (TRUE, $1, $2, $3)
           ON CONFLICT (singleton) DO UPDATE
           SET billing = EXCLUDED.billing, stripe_secret_encrypted = EXCLUDED.stripe_secret_encrypted,
               stripe_webhook_encrypted = EXCLUDED.stripe_webhook_encrypted, updated_at = now()"#,
    )
    .bind(json)
    .bind(secret)
    .bind(webhook)
    .execute(&state.pg)
    .await?;
    record_admin_audit(&state, "settings.billing_updated", "settings", Some("billing".into()), Some("Billing settings".into()), None, serde_json::json!({ "enabled": value.enabled, "secret_changed": secret_value.is_some() || request.clear_secret_key, "webhook_secret_changed": webhook_value.is_some() || request.clear_webhook_secret })).await?;
    Ok(Json(
        serde_json::json!({ "ok": true, "message": "Billing settings saved." }),
    ))
}

pub async fn test_sms(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(request): Json<SmsTestRequest>,
) -> Result<Json<serde_json::Value>, ApiError> {
    require_app_admin(&state, &headers).await?;
    let config = load_sms_runtime_config(&state.pg).await?;
    if config.api_key.is_empty() {
        return Err(ApiError::BadRequest("save an SMS.ir API key first".into()));
    }
    let http = reqwest::Client::builder()
        .timeout(std::time::Duration::from_millis(config.timeout_ms))
        .build()
        .map_err(|error| ApiError::Internal(anyhow::anyhow!("build SMS.ir client: {error}")))?;
    let result = if request.mode == "delivery" {
        let phone = request.phone.as_deref().unwrap_or("");
        let (_, provider_mobile) = normalize_iran_mobile(phone)?;
        let code = format!("{:06}", rand::thread_rng().next_u32() % 1_000_000);
        smsir_send_verify(&config, &provider_mobile, &code).await?;
        serde_json::json!({ "ok": true, "message": "SMS.ir accepted the test verification message.", "mode": "delivery" })
    } else if request.mode == "credentials" {
        let response = http
            .get(format!("{}/v1/credit", config.base_url))
            .header("Accept", "application/json")
            .header("x-api-key", &config.api_key)
            .send()
            .await
            .map_err(|error| {
                ApiError::ServiceUnavailable(format!("could not reach SMS.ir: {error}"))
            })?;
        let status = response.status();
        let body: serde_json::Value = response.json().await.unwrap_or_default();
        if !status.is_success() || body.get("status").and_then(serde_json::Value::as_i64) != Some(1)
        {
            return Err(ApiError::ServiceUnavailable(
                body.get("message")
                    .and_then(serde_json::Value::as_str)
                    .unwrap_or("SMS.ir rejected the credentials")
                    .to_owned(),
            ));
        }
        serde_json::json!({ "ok": true, "message": "SMS.ir credentials are valid.", "mode": "credentials", "credit": body.get("data").cloned().unwrap_or_default() })
    } else {
        return Err(ApiError::BadRequest(
            "mode must be credentials or delivery".into(),
        ));
    };
    record_admin_audit(
        &state,
        "settings.sms_tested",
        "settings",
        Some("sms".into()),
        Some("SMS.ir settings".into()),
        None,
        serde_json::json!({ "mode": request.mode }),
    )
    .await?;
    Ok(Json(result))
}

pub async fn test_billing(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<serde_json::Value>, ApiError> {
    require_app_admin(&state, &headers).await?;
    let config = load_billing_runtime_config(&state.pg).await?;
    if config.secret_key.is_empty() {
        return Err(ApiError::BadRequest(
            "save a Stripe secret key first".into(),
        ));
    }
    let response = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(10))
        .build()
        .map_err(|error| ApiError::Internal(anyhow::anyhow!("build Stripe client: {error}")))?
        .get("https://api.stripe.com/v1/account")
        .basic_auth(&config.secret_key, Some(""))
        .send()
        .await
        .map_err(|error| {
            ApiError::ServiceUnavailable(format!("could not reach Stripe: {error}"))
        })?;
    let status = response.status();
    let body: serde_json::Value = response.json().await.unwrap_or_default();
    if !status.is_success() {
        let message = body
            .pointer("/error/message")
            .and_then(serde_json::Value::as_str)
            .unwrap_or("Stripe rejected the secret key");
        return Err(ApiError::ServiceUnavailable(message.to_owned()));
    }
    record_admin_audit(
        &state,
        "settings.billing_tested",
        "settings",
        Some("billing".into()),
        Some("Billing settings".into()),
        None,
        serde_json::json!({}),
    )
    .await?;
    Ok(Json(serde_json::json!({
        "ok": true,
        "message": "Stripe credentials are valid.",
        "account_id": body.get("id"),
        "country": body.get("country"),
        "default_currency": body.get("default_currency")
    })))
}

pub fn normalize_iran_mobile(raw: &str) -> Result<(String, String), ApiError> {
    let mut folded = String::with_capacity(raw.len());
    for ch in raw.chars() {
        let code = ch as u32;
        if (0x06F0..=0x06F9).contains(&code) {
            folded.push(char::from(b'0' + (code - 0x06F0) as u8));
        } else if (0x0660..=0x0669).contains(&code) {
            folded.push(char::from(b'0' + (code - 0x0660) as u8));
        } else if ch.is_ascii_digit() {
            folded.push(ch);
        }
    }
    let national = folded
        .strip_prefix("0098")
        .or_else(|| folded.strip_prefix("98"))
        .or_else(|| folded.strip_prefix('0'))
        .unwrap_or(&folded);
    if national.len() != 10
        || !national.starts_with('9')
        || !national.chars().all(|c| c.is_ascii_digit())
    {
        return Err(ApiError::BadRequest(
            "phone must be a valid Iranian mobile (09XXXXXXXXX)".into(),
        ));
    }
    Ok((format!("+98{national}"), national.to_owned()))
}

#[derive(Serialize)]
struct SmsIrVerifyRequest<'a> {
    mobile: &'a str,
    #[serde(rename = "templateId")]
    template_id: i64,
    parameters: Vec<SmsIrParam<'a>>,
}

#[derive(Serialize)]
struct SmsIrParam<'a> {
    name: &'a str,
    value: &'a str,
}

pub async fn smsir_send_verify(
    config: &SmsRuntimeConfig,
    provider_mobile: &str,
    code: &str,
) -> Result<(), ApiError> {
    if config.api_key.is_empty() || config.template_id <= 0 {
        return Err(ApiError::ServiceUnavailable(
            "SMS provider not configured".into(),
        ));
    }
    let response = reqwest::Client::builder()
        .timeout(std::time::Duration::from_millis(config.timeout_ms))
        .build()
        .map_err(|error| ApiError::Internal(anyhow::anyhow!("build SMS.ir client: {error}")))?
        .post(format!("{}/v1/send/verify", config.base_url))
        .header("Content-Type", "application/json")
        .header("Accept", "application/json")
        .header("x-api-key", &config.api_key)
        .json(&SmsIrVerifyRequest {
            mobile: provider_mobile,
            template_id: config.template_id,
            parameters: vec![SmsIrParam {
                name: &config.code_parameter,
                value: code,
            }],
        })
        .send()
        .await
        .map_err(|error| {
            tracing::warn!(?error, "SMS.ir send failed");
            ApiError::ServiceUnavailable("could not send SMS".into())
        })?;
    let status = response.status();
    let body: serde_json::Value = response.json().await.unwrap_or_default();
    if !status.is_success() || body.get("status").and_then(serde_json::Value::as_i64) != Some(1) {
        tracing::warn!(http_status = %status, provider = ?body, "SMS.ir rejected verify send");
        return Err(ApiError::ServiceUnavailable("could not send SMS".into()));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_local_and_persian_mobile_numbers() {
        assert_eq!(
            normalize_iran_mobile("0912 345 6789").unwrap().0,
            "+989123456789"
        );
        assert_eq!(
            normalize_iran_mobile("+۹۸ ۹۱۲ ۳۴۵ ۶۷۸۹").unwrap().1,
            "9123456789"
        );
        assert!(normalize_iran_mobile("02112345678").is_err());
    }

    #[test]
    fn settings_defaults_are_safe() {
        let general = GeneralSettings::default();
        assert!(!general.public_signup_enabled);
        let sms = SmsSettings::default();
        assert!(!sms.enabled);
        assert_eq!(sms.code_parameter, "Code");
        assert_eq!(sms.otp_ttl_seconds, 120);
        assert!(validate_sms(&sms).is_ok());
    }
}
