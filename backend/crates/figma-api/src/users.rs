//! User repository (sqlx queries against the `users` table).

use chrono::{DateTime, Utc};
use figma_storage::PgPool;
use uuid::Uuid;

/// Row shape returned by lookups. `password_hash` is the encoded Argon2id PHC
/// string stored as raw bytes; callers convert to `&str` when verifying.
#[derive(Debug, Clone, sqlx::FromRow)]
pub struct UserRow {
    pub id: Uuid,
    pub email: String,
    pub password_hash: Option<Vec<u8>>,
    pub display_name: String,
    pub avatar_url: Option<String>,
    pub created_at: DateTime<Utc>,
    pub role: String,
    pub language: String,
    pub settings: serde_json::Value,
    pub totp_secret: Option<String>,
    pub totp_enabled_at: Option<DateTime<Utc>>,
    pub disabled_at: Option<DateTime<Utc>>,
    pub disabled_reason: Option<String>,
    /// M15.x: UI theme override ("light"|"dark"|"system"). NULL =
    /// no server-side preference; client falls back to localStorage
    /// / system color-scheme.
    pub theme: Option<String>,
}

pub async fn find_by_email(pool: &PgPool, email: &str) -> sqlx::Result<Option<UserRow>> {
    sqlx::query_as::<_, UserRow>(
        r#"
        SELECT
            id,
            email::text AS email,
            password_hash,
            display_name,
            avatar_url,
            created_at,
            role,
            language,
            settings,
            totp_secret,
            totp_enabled_at,
            disabled_at,
            disabled_reason,
            theme
        FROM users
        WHERE email = $1::citext
        "#,
    )
    .bind(email)
    .fetch_optional(pool)
    .await
}

pub async fn find_by_id(pool: &PgPool, id: Uuid) -> sqlx::Result<Option<UserRow>> {
    sqlx::query_as::<_, UserRow>(
        r#"
        SELECT
            id,
            email::text AS email,
            password_hash,
            display_name,
            avatar_url,
            created_at,
            role,
            language,
            settings,
            totp_secret,
            totp_enabled_at,
            disabled_at,
            disabled_reason,
            theme
        FROM users
        WHERE id = $1
        "#,
    )
    .bind(id)
    .fetch_optional(pool)
    .await
}

/// Whether the account has independently proved control of its email address.
/// Kept as a separate projection so legacy DTOs do not accidentally expose a
/// new identity attribute while security-sensitive call sites can fail closed.
pub async fn email_is_verified(pool: &PgPool, id: Uuid) -> sqlx::Result<bool> {
    sqlx::query_scalar::<_, bool>(
        r#"
        SELECT email_verified_at IS NOT NULL
        FROM users
        WHERE id = $1
        "#,
    )
    .bind(id)
    .fetch_optional(pool)
    .await
    .map(|value| value.unwrap_or(false))
}

/// Update mutable profile columns. Each parameter follows
/// PATCH semantics: `display_name` is `Some(new)` to set or
/// `None` to leave unchanged; `avatar_url_set` is `Some(Some(s))`
/// to set, `Some(None)` to clear, `None` to leave unchanged.
///
/// Returns `Ok(false)` when nothing was passed (caller should
/// short-circuit to a plain re-fetch).
#[allow(clippy::option_option, clippy::too_many_arguments)]
pub async fn update_profile(
    pool: &PgPool,
    id: Uuid,
    display_name: Option<&str>,
    avatar_url_set: Option<Option<&str>>,
    role: Option<&str>,
    language: Option<&str>,
    settings: Option<&serde_json::Value>,
    // M15.x: tri-state UI theme. `Some(Some("dark"))` overrides;
    // `Some(None)` clears the override (back to client default);
    // `None` leaves the column untouched.
    theme_set: Option<Option<&str>>,
) -> sqlx::Result<bool> {
    let mut touched = false;
    if let Some(name) = display_name {
        sqlx::query!(
            r#"UPDATE users SET display_name = $1 WHERE id = $2"#,
            name,
            id,
        )
        .execute(pool)
        .await?;
        touched = true;
    }
    if let Some(avatar) = avatar_url_set {
        sqlx::query!(
            r#"UPDATE users SET avatar_url = $1 WHERE id = $2"#,
            avatar,
            id,
        )
        .execute(pool)
        .await?;
        touched = true;
    }
    if let Some(role_val) = role {
        sqlx::query!(r#"UPDATE users SET role = $1 WHERE id = $2"#, role_val, id,)
            .execute(pool)
            .await?;
        touched = true;
    }
    if let Some(lang) = language {
        sqlx::query!(r#"UPDATE users SET language = $1 WHERE id = $2"#, lang, id,)
            .execute(pool)
            .await?;
        touched = true;
    }
    if let Some(settings_val) = settings {
        sqlx::query!(
            r#"UPDATE users SET settings = $1 WHERE id = $2"#,
            settings_val,
            id,
        )
        .execute(pool)
        .await?;
        touched = true;
    }
    if let Some(theme_opt) = theme_set {
        sqlx::query!(
            r#"UPDATE users SET theme = $1 WHERE id = $2"#,
            theme_opt,
            id,
        )
        .execute(pool)
        .await?;
        touched = true;
    }
    Ok(touched)
}

pub async fn insert(
    pool: &PgPool,
    id: Uuid,
    email: &str,
    password_hash: &[u8],
    display_name: &str,
    avatar_url: Option<&str>,
) -> sqlx::Result<()> {
    sqlx::query!(
        r#"
        INSERT INTO users (id, email, password_hash, display_name, avatar_url)
        VALUES ($1, $2::citext, $3, $4, $5)
        "#,
        id,
        email,
        password_hash,
        display_name,
        avatar_url
    )
    .execute(pool)
    .await?;
    Ok(())
}

/// M16+: phone-number lookup. Match against the canonical E.164
/// stored in `users.phone_e164` — the column is nullable so we
/// only ever match users who have completed a phone-OTP verify.
/// Returns the same UserRow shape as `find_by_email`, so callers
/// can mint a JWT session via the regular path.
pub async fn find_by_phone(pool: &PgPool, phone_e164: &str) -> sqlx::Result<Option<UserRow>> {
    sqlx::query_as::<_, UserRow>(
        r#"
        SELECT
            id,
            email::text AS email,
            password_hash,
            display_name,
            avatar_url,
            created_at,
            role,
            language,
            settings,
            totp_secret,
            totp_enabled_at,
            disabled_at,
            disabled_reason,
            theme
        FROM users
        WHERE phone_e164 = $1
        "#,
    )
    .bind(phone_e164)
    .fetch_optional(pool)
    .await
}

/// M16+: create a phone-only user. The `email` column is NOT NULL
/// UNIQUE on the existing schema, so callers pass a synthetic
/// `phone:+989..@phone.local` so emails sent to the user still
/// have somewhere to land (and the multi-account popover gets a
/// recognizable handle). `phone_verified_at = now()` stamps the
/// row as already-verified — phone-OTP verification IS the user's
/// proof of email-equivalent ownership.
pub async fn insert_phone_user(
    pool: &PgPool,
    id: Uuid,
    phone_e164: &str,
    synthetic_email: &str,
    password_hash_placeholder: &[u8],
    display_name: &str,
) -> sqlx::Result<()> {
    sqlx::query!(
        r#"
        INSERT INTO users (
            id, email, password_hash, display_name, avatar_url,
            phone_e164, phone_verified_at
        )
        VALUES ($1, $2::citext, $3, $4, NULL, $5, now())
        "#,
        id,
        synthetic_email,
        password_hash_placeholder,
        display_name,
        phone_e164,
    )
    .execute(pool)
    .await?;
    Ok(())
}

/// Mark an existing user's phone as verified. Used when an
/// already-registered email/OAuth user logs in via phone OTP and
/// the phone matches no one — the calling handler creates a phone-
/// only user. If the phone happens to already be on a row we just
/// flip the verified-at timestamp.
pub async fn mark_phone_verified(
    pool: &PgPool,
    user_id: Uuid,
    phone_e164: &str,
) -> sqlx::Result<()> {
    sqlx::query!(
        r#"
        UPDATE users
        SET phone_e164 = $2,
            phone_verified_at = now()
        WHERE id = $1
        "#,
        user_id,
        phone_e164,
    )
    .execute(pool)
    .await?;
    Ok(())
}

/// Replace the stored Argon2id hash. Used by the logged-in
/// "change my password" flow (`POST /v1/me/password`); the reset
/// flow rolls its own UPDATE inside a TX with `password_reset_tokens`
/// so it can mark the token used in the same write.
pub async fn update_password_hash(
    pool: &PgPool,
    user_id: Uuid,
    new_hash: &[u8],
) -> sqlx::Result<()> {
    sqlx::query!(
        r#"UPDATE users SET password_hash = $1 WHERE id = $2"#,
        new_hash,
        user_id,
    )
    .execute(pool)
    .await?;
    Ok(())
}

/// M16+: third-party OAuth login (Google / GitHub). Looks up an
/// `oauth_identity_links` row by (provider, provider_uid) and
/// returns the linked user. On miss, creates a fresh `users` row
/// (random scrypt-strength password placeholder so the column is
/// non-null) plus the link row in a single transaction, then
/// returns the new user.
///
/// `verified_email` is `Some` only when the upstream IdP explicitly attests
/// mailbox ownership. Unverified or absent provider emails must be passed as
/// `None`; in that case we synthesize a placeholder
/// `<provider>-<uid>@oauth.local` so the `users.email` NOT NULL
/// + UNIQUE constraints are satisfied without auto-linking an unrelated local
/// account. A verified provider email also verifies a matching local account.
pub async fn find_or_create_oauth_user(
    pool: &PgPool,
    provider: &str,
    provider_uid: &str,
    verified_email: Option<&str>,
    display_name: Option<&str>,
    password_hash_placeholder: &[u8],
) -> sqlx::Result<UserRow> {
    // Fast path: existing link.
    if let Some(row) = sqlx::query!(
        r#"
        SELECT user_id
        FROM oauth_identity_links
        WHERE provider = $1 AND provider_uid = $2
        "#,
        provider,
        provider_uid
    )
    .fetch_optional(pool)
    .await?
    {
        if let Some(user) = find_by_id(pool, row.user_id).await? {
            return Ok(user);
        }
        // Link is orphaned (user_id pointed at a deleted row).
        // Treat as miss and fall through to create.
    }

    // If the IdP-provided email matches an existing user, link to
    // it instead of creating a duplicate account. Mirrors what
    // every major IdP federation does.
    let verified_email = verified_email
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_owned);
    let resolved_email_owned: String = verified_email
        .clone()
        .unwrap_or_else(|| format!("{}-{}@oauth.local", provider, provider_uid));
    let resolved_email: &str = resolved_email_owned.as_str();

    let mut tx = pool.begin().await?;

    // Serialize first-link creation for one upstream identity. Without this,
    // two callbacks carrying different profile snapshots could race past the
    // fast path; the loser of `ON CONFLICT DO NOTHING` could then receive a
    // session for a user that never owned the provider link.
    let identity_lock = format!("oauth-identity:{provider}:{provider_uid}");
    sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))")
        .bind(&identity_lock)
        .execute(&mut *tx)
        .await?;
    if let Some(linked_user_id) = sqlx::query_scalar::<_, Uuid>(
        r#"
        SELECT user_id
        FROM oauth_identity_links
        WHERE provider = $1 AND provider_uid = $2
        "#,
    )
    .bind(provider)
    .bind(provider_uid)
    .fetch_optional(&mut *tx)
    .await?
    {
        tx.commit().await?;
        return find_by_id(pool, linked_user_id)
            .await?
            .ok_or(sqlx::Error::RowNotFound);
    }

    let existing_by_email = sqlx::query!(
        r#"SELECT id FROM users WHERE email = $1::citext"#,
        resolved_email
    )
    .fetch_optional(&mut *tx)
    .await?;

    let user_id = if let Some(row) = existing_by_email {
        // The provider assertion is itself independent proof of mailbox
        // control, so an older/local account becomes verified as part of the
        // same transaction that links the provider identity.
        if verified_email.is_some() {
            sqlx::query(
                r#"
                UPDATE users
                SET email_verified_at = COALESCE(email_verified_at, now())
                WHERE id = $1
                "#,
            )
            .bind(row.id)
            .execute(&mut *tx)
            .await?;
        }
        row.id
    } else {
        let new_id = Uuid::new_v4();
        let display = display_name
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_owned)
            .unwrap_or_else(|| {
                resolved_email
                    .split('@')
                    .next()
                    .unwrap_or("User")
                    .to_owned()
            });
        sqlx::query(
            r#"
            INSERT INTO users (
                id, email, password_hash, display_name, avatar_url,
                email_verified_at
            )
            VALUES (
                $1, $2::citext, $3, $4, NULL,
                CASE WHEN $5::boolean THEN now() ELSE NULL END
            )
            "#,
        )
        .bind(new_id)
        .bind(resolved_email)
        .bind(password_hash_placeholder)
        .bind(display)
        .bind(verified_email.is_some())
        .execute(&mut *tx)
        .await?;
        new_id
    };

    // The transaction-scoped identity lock above makes link ownership
    // deterministic even across concurrent callbacks.
    let link_id = Uuid::new_v4();
    sqlx::query(
        r#"
        INSERT INTO oauth_identity_links (id, user_id, provider, provider_uid, email)
        VALUES ($1, $2, $3, $4, $5)
        "#,
    )
    .bind(link_id)
    .bind(user_id)
    .bind(provider)
    .bind(provider_uid)
    .bind(verified_email.as_deref())
    .execute(&mut *tx)
    .await?;

    tx.commit().await?;

    // Re-fetch the canonical row (handles both freshly-created and
    // already-existing branches uniformly).
    find_by_id(pool, user_id)
        .await?
        .ok_or_else(|| sqlx::Error::RowNotFound)
}

/// Best-effort touch of `users.last_seen_at`. Drives the "Online"
/// pill the admin People panel surfaces alongside the existing
/// `last_active_at` (= latest session.created_at) signal.
///
/// TODO: wire from `middleware.rs::auth` with a Redis SETNX
/// `user:touched:<id>` (TTL 60s) to throttle UPDATEs to once-per-
/// minute-per-user. Touching on every authenticated request without
/// a throttle would be a write-amplification nightmare. Not landed
/// in this task — see follow-up.
#[allow(dead_code)]
pub async fn touch_last_seen(pool: &PgPool, user_id: Uuid) -> sqlx::Result<()> {
    sqlx::query!(
        r#"UPDATE users SET last_seen_at = now() WHERE id = $1"#,
        user_id
    )
    .execute(pool)
    .await?;
    Ok(())
}

pub async fn is_disabled(pool: &PgPool, user_id: Uuid) -> sqlx::Result<bool> {
    let disabled = sqlx::query_scalar::<_, bool>(
        r#"SELECT COALESCE(disabled_at IS NOT NULL, FALSE) FROM users WHERE id = $1"#,
    )
    .bind(user_id)
    .fetch_optional(pool)
    .await?
    .unwrap_or(false);
    Ok(disabled)
}
