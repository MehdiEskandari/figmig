//! Personal access tokens (M13.23).
//!
//! Metadata-only for this milestone: tokens are stored, listed,
//! and revoked, but the bearer-auth path (figma_api::middleware)
//! still accepts only JWTs. M14 will widen the extractor to
//! recognize PATs and validate them via `repo::touch`.

use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::Json;
use base64::Engine;
use chrono::{DateTime, Utc};
use figma_protocol::rest::{
    CreateTokenRequest, CreateTokenResponse, TokenEntryResponse, TokensListResponse,
};
use figma_storage::PgPool;
use rand::rngs::OsRng;
use rand::RngCore;
use sha2::{Digest, Sha256};
use uuid::Uuid;

use crate::error::ApiError;
use crate::middleware::AuthClaims;
use crate::state::AppState;

const MAX_NAME_LEN: usize = 80;
const TOKEN_BYTES: usize = 32;
/// `fmpat_` (figma-mig personal access token) prefix on every
/// secret so administrators can grep audit logs.
pub const TOKEN_DISPLAY_PREFIX: &str = "fmpat_";
const PREFIX_VISIBLE_CHARS: usize = 8;

/// Baseline scopes minted when the create request omits `scopes`
/// or sends a null/empty array. Mirrors the column default in
/// migration `0040_pat_scopes.sql` so existing PATs and new ones
/// without an explicit scope list end up identical.
pub const DEFAULT_SCOPES: &[&str] = &["docs:read", "docs:write", "members:read"];

/// Allowed `<resource>:<level>` pairs for PAT scopes. Validated at
/// `create_token` time so a bad payload never reaches the DB. The
/// `*` wildcard (full-privilege token) is handled separately in
/// `validate_scope`.
const ALLOWED_RESOURCES: &[&str] = &["docs", "members", "workspace", "comments", "share", "admin"];
const ALLOWED_LEVELS: &[&str] = &["read", "write", "admin"];

/// Figma-compatible names exposed by the Settings UI and common API clients.
/// The middleware maps these fine-grained names onto concrete route
/// capabilities; accepting them here prevents the UI from minting a token the
/// API subsequently rejects.
const ALLOWED_EXACT_SCOPES: &[&str] = &[
    "current_user:read",
    "file_comments:read",
    "file_comments:write",
    "file_content:read",
    "file_content:write",
    "file_metadata:read",
    "file_versions:read",
    "library_assets:read",
    "library_content:read",
    "team_library_content:read",
    "file_dev_resources:read",
    "file_dev_resources:write",
    "projects:read",
    "projects:write",
    "webhooks:read",
    "webhooks:write",
    // Legacy OAuth clients used these two names. They remain read-only aliases
    // in middleware instead of silently retaining the former implicit-all
    // behavior.
    "user",
    "files",
];

/// Validate a single scope string. Accepts either the literal `*`
/// (full-privilege wildcard) or `<resource>:<level>` where the
/// halves are drawn from `ALLOWED_RESOURCES` + `ALLOWED_LEVELS`.
pub(crate) fn validate_scope(scope: &str) -> Result<(), ApiError> {
    if scope == "*" {
        return Ok(());
    }
    if ALLOWED_EXACT_SCOPES.contains(&scope) {
        return Ok(());
    }
    let Some((resource, level)) = scope.split_once(':') else {
        return Err(ApiError::BadRequest(format!(
            "scope '{scope}' must match '<resource>:<level>' (got no ':')",
        )));
    };
    if !ALLOWED_RESOURCES.contains(&resource) {
        return Err(ApiError::BadRequest(format!(
            "scope '{scope}' has unknown resource '{resource}'; allowed: {}",
            ALLOWED_RESOURCES.join(", "),
        )));
    }
    if !ALLOWED_LEVELS.contains(&level) {
        return Err(ApiError::BadRequest(format!(
            "scope '{scope}' has unknown level '{level}'; allowed: {}",
            ALLOWED_LEVELS.join(", "),
        )));
    }
    Ok(())
}

/// Resolve the scopes the caller asked for into the concrete list
/// that gets persisted. `None` or an empty vector falls back to the
/// baseline triplet; otherwise every entry is validated against
/// `validate_scope`. Duplicates are preserved verbatim — Postgres
/// will keep the array as-given.
fn resolve_scopes(requested: Option<Vec<String>>) -> Result<Vec<String>, ApiError> {
    let mut scopes = match requested {
        Some(list) if !list.is_empty() => list,
        _ => return Ok(DEFAULT_SCOPES.iter().map(|s| s.to_string()).collect()),
    };
    for scope in &mut scopes {
        *scope = scope.trim().to_ascii_lowercase();
    }
    scopes.retain(|scope| !scope.is_empty());
    scopes.sort();
    scopes.dedup();
    if scopes.is_empty() {
        return Ok(DEFAULT_SCOPES.iter().map(|s| s.to_string()).collect());
    }
    for scope in &scopes {
        validate_scope(scope)?;
    }
    Ok(scopes)
}

pub async fn list_tokens(
    State(state): State<AppState>,
    claims: AuthClaims,
) -> Result<Json<TokensListResponse>, ApiError> {
    let user_id = claims.user_id()?;
    let rows = repo::list_for_user(&state.pg, user_id).await?;
    let tokens = rows.into_iter().map(into_dto).collect();
    Ok(Json(TokensListResponse { tokens }))
}

pub async fn create_token(
    State(state): State<AppState>,
    claims: AuthClaims,
    Json(req): Json<CreateTokenRequest>,
) -> Result<(StatusCode, Json<CreateTokenResponse>), ApiError> {
    let user_id = claims.user_id()?;
    let name = req.name.trim();
    if name.is_empty() {
        return Err(ApiError::BadRequest("name must not be empty".into()));
    }
    if name.chars().count() > MAX_NAME_LEN {
        return Err(ApiError::BadRequest(format!(
            "name longer than {MAX_NAME_LEN} characters",
        )));
    }
    if let Some(exp) = req.expires_at {
        if exp <= Utc::now() {
            return Err(ApiError::BadRequest(
                "expires_at must be in the future".into(),
            ));
        }
    }
    // M16+: validate + resolve the scope list before minting any
    // secret. Bad input never touches the DB so the audit log only
    // records successful creations.
    let scopes = resolve_scopes(req.scopes)?;
    let secret = mint_secret();
    let hash = sha256_hex(&secret);
    let prefix = secret
        .chars()
        .take(TOKEN_DISPLAY_PREFIX.len() + PREFIX_VISIBLE_CHARS)
        .collect::<String>();
    let id = Uuid::now_v7();
    let row = repo::insert(
        &state.pg,
        id,
        user_id,
        name,
        &hash,
        &prefix,
        req.expires_at,
        &scopes,
    )
    .await?;
    figma_observability::audit::record_security_event(figma_observability::audit::SecurityEvent {
        action: "pat.created",
        actor_user_id: Some(user_id),
        target: Some(row.id.to_string()),
        note: Some(name),
    });
    figma_observability::audit::count_event("figma_pat_created_total");
    Ok((
        StatusCode::CREATED,
        Json(CreateTokenResponse {
            id: row.id,
            name: row.name,
            secret,
            token_prefix: row.token_prefix,
            created_at: row.created_at,
            expires_at: row.expires_at,
            scopes: row.scopes,
        }),
    ))
}

pub async fn revoke_token(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(token_id): Path<Uuid>,
) -> Result<StatusCode, ApiError> {
    let user_id = claims.user_id()?;
    let revoked = repo::revoke(&state.pg, user_id, token_id).await?;
    if revoked {
        figma_observability::audit::record_security_event(
            figma_observability::audit::SecurityEvent {
                action: "pat.revoked",
                actor_user_id: Some(user_id),
                target: Some(token_id.to_string()),
                note: None,
            },
        );
        figma_observability::audit::count_event("figma_pat_revoked_total");
        Ok(StatusCode::NO_CONTENT)
    } else {
        Err(ApiError::NotFound)
    }
}

// ── Repo ───────────────────────────────────────────────────────────────────

pub(crate) struct TokenRow {
    pub id: Uuid,
    pub name: String,
    pub token_prefix: String,
    pub created_at: DateTime<Utc>,
    pub last_used_at: Option<DateTime<Utc>>,
    pub expires_at: Option<DateTime<Utc>>,
    /// M16+: scopes attached to this PAT. Backed by the
    /// `personal_access_tokens.scopes TEXT[]` column added in
    /// migration 0040. Always non-null at rest (the column has a
    /// `NOT NULL DEFAULT`), but materialised as `Vec<String>` here
    /// so a future "scopes was migrated away" sqlx revision doesn't
    /// surprise callers.
    pub scopes: Vec<String>,
}

pub(crate) mod repo {
    use super::*;

    pub async fn list_for_user(pool: &PgPool, user_id: Uuid) -> Result<Vec<TokenRow>, ApiError> {
        // `scopes` is `NOT NULL DEFAULT ARRAY[...]` at the DB level
        // but sqlx's macro infers `Option<Vec<String>>` for any
        // `TEXT[]` column unless we override it. Coerce via
        // COALESCE+`!` so the row type is `Vec<String>` and a
        // null-value never sneaks through to the API.
        Ok(sqlx::query_as!(
            TokenRow,
            r#"
            SELECT id,
                   name,
                   token_prefix,
                   created_at,
                   last_used_at,
                   expires_at,
                   COALESCE(scopes, ARRAY[]::text[]) AS "scopes!: Vec<String>"
            FROM personal_access_tokens
            WHERE user_id = $1 AND revoked_at IS NULL
            ORDER BY created_at DESC
            "#,
            user_id,
        )
        .fetch_all(pool)
        .await?)
    }

    pub async fn insert(
        pool: &PgPool,
        id: Uuid,
        user_id: Uuid,
        name: &str,
        token_hash: &str,
        token_prefix: &str,
        expires_at: Option<DateTime<Utc>>,
        scopes: &[String],
    ) -> Result<TokenRow, ApiError> {
        // The unique partial index on (user_id, name) WHERE revoked_at
        // IS NULL surfaces duplicates as a 409 with a clear message
        // rather than letting sqlx propagate a generic constraint
        // violation.
        let row = sqlx::query_as!(
            TokenRow,
            r#"
            INSERT INTO personal_access_tokens
                (id, user_id, name, token_hash, token_prefix, expires_at, scopes)
            VALUES ($1, $2, $3, $4, $5, $6, $7)
            RETURNING id,
                      name,
                      token_prefix,
                      created_at,
                      last_used_at,
                      expires_at,
                      COALESCE(scopes, ARRAY[]::text[]) AS "scopes!: Vec<String>"
            "#,
            id,
            user_id,
            name,
            token_hash,
            token_prefix,
            expires_at,
            scopes,
        )
        .fetch_one(pool)
        .await
        .map_err(|e| match &e {
            sqlx::Error::Database(db)
                if db.constraint() == Some("personal_access_tokens_user_name_uniq") =>
            {
                ApiError::Conflict(format!("a token named '{name}' already exists"))
            }
            _ => ApiError::from(e),
        })?;
        Ok(row)
    }

    /// M14.1 + M16: bearer-auth lookup. Returns
    /// `(token_id, user_id, scopes)` when the hash matches a live
    /// (non-revoked, non-expired) token. The middleware stashes
    /// `scopes` on `AuthClaims` so per-route `require_scope` checks
    /// can gate access without a second query. Caller bumps
    /// `last_used_at` via [`touch`] after successful auth.
    pub async fn lookup_active(
        pool: &PgPool,
        hash: &str,
    ) -> Result<Option<(Uuid, Uuid, Vec<String>)>, ApiError> {
        let row = sqlx::query!(
            r#"
            SELECT id,
                   user_id,
                   COALESCE(scopes, ARRAY[]::text[]) AS "scopes!: Vec<String>"
            FROM personal_access_tokens
            WHERE token_hash = $1
              AND revoked_at IS NULL
              AND (expires_at IS NULL OR expires_at > now())
            "#,
            hash,
        )
        .fetch_optional(pool)
        .await?;
        Ok(row.map(|r| (r.id, r.user_id, r.scopes)))
    }

    /// M14.1: fire-and-forget update of `last_used_at`. Don't
    /// propagate errors; the auth check already succeeded so a
    /// failed touch shouldn't reject the request.
    pub async fn touch(pool: &PgPool, id: Uuid) {
        let _ = sqlx::query!(
            r#"UPDATE personal_access_tokens SET last_used_at = now() WHERE id = $1"#,
            id,
        )
        .execute(pool)
        .await;
    }

    pub async fn revoke(pool: &PgPool, user_id: Uuid, id: Uuid) -> Result<bool, ApiError> {
        let res = sqlx::query!(
            r#"
            UPDATE personal_access_tokens
            SET revoked_at = now()
            WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL
            "#,
            id,
            user_id,
        )
        .execute(pool)
        .await?;
        Ok(res.rows_affected() > 0)
    }
}

fn into_dto(row: TokenRow) -> TokenEntryResponse {
    TokenEntryResponse {
        id: row.id,
        name: row.name,
        token_prefix: row.token_prefix,
        created_at: row.created_at,
        last_used_at: row.last_used_at,
        expires_at: row.expires_at,
        scopes: row.scopes,
    }
}

fn mint_secret() -> String {
    let mut bytes = [0u8; TOKEN_BYTES];
    OsRng.fill_bytes(&mut bytes);
    let encoded = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(bytes);
    format!("{TOKEN_DISPLAY_PREFIX}{encoded}")
}

pub fn sha256_hex(input: &str) -> String {
    use std::fmt::Write;
    let digest = Sha256::digest(input.as_bytes());
    let mut hex = String::with_capacity(digest.len() * 2);
    for byte in digest {
        let _ = write!(hex, "{byte:02x}");
    }
    hex
}
