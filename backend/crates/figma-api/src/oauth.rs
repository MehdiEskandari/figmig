//! OAuth 2.1 with required PKCE.
//!
//! Endpoints:
//!   Developer side (auth required — owner of the app):
//!     POST   /v1/oauth/apps                        create
//!     GET    /v1/oauth/apps                        list-mine
//!     GET    /v1/oauth/apps/:id                    show
//!     PATCH  /v1/oauth/apps/:id                    update
//!     DELETE /v1/oauth/apps/:id                    drop
//!     POST   /v1/oauth/apps/:id/regenerate-secret  rotate secret
//!
//!   Authorization flow:
//!     POST   /v1/oauth/authorize   end-user bearer-auth + PKCE-challenge,
//!                                  returns redirect_url with `?code=…`
//!     POST   /v1/oauth/token       public, PKCE-verifier exchange, returns
//!                                  access_token (fmoa_* hash-stored)
//!
//!   User side:
//!     GET    /v1/me/connected-apps             list grants
//!     DELETE /v1/me/connected-apps/:id         revoke a grant
//!
//! Token usage: middleware::AuthClaims also routes `fmoa_*` bearers
//! through `repo::lookup_active_token` (see middleware.rs).

use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::Json;
use base64::Engine;
use chrono::{DateTime, Duration, Utc};
use figma_protocol::rest::{
    ConnectedAppResponse, ConnectedAppsListResponse, CreateOAuthAppRequest, OAuthAppResponse,
    OAuthAppWithSecretResponse, OAuthAppsListResponse, OAuthAuthorizeRequest,
    OAuthAuthorizeResponse, OAuthTokenRequest, OAuthTokenResponse, UpdateOAuthAppRequest,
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
const MAX_DESCRIPTION_LEN: usize = 800;
const MAX_URL_LEN: usize = 2048;
const MAX_REDIRECT_URIS: usize = 10;
const SECRET_BYTES: usize = 32;
const CODE_BYTES: usize = 32;
const TOKEN_BYTES: usize = 32;
pub const TOKEN_PREFIX: &str = "fmoa_";
const CODE_TTL_SECS: i64 = 300; // 5 minutes
const TOKEN_TTL_SECS: i64 = 60 * 60 * 24 * 30; // 30 days

// ── Developer-side CRUD ───────────────────────────────────────

pub async fn create_app(
    State(state): State<AppState>,
    claims: AuthClaims,
    Json(req): Json<CreateOAuthAppRequest>,
) -> Result<(StatusCode, Json<OAuthAppWithSecretResponse>), ApiError> {
    let user_id = claims.user_id()?;
    let name = req.name.trim();
    validate_name(name)?;
    let description = req.description.trim();
    if description.chars().count() > MAX_DESCRIPTION_LEN {
        return Err(ApiError::BadRequest(format!(
            "description longer than {MAX_DESCRIPTION_LEN} characters"
        )));
    }
    let homepage = req
        .homepage_url
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());
    let logo = req
        .logo_url
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());
    validate_url(homepage)?;
    validate_url(logo)?;
    let redirect_uris = sanitize_redirect_uris(&req.redirect_uris)?;
    let id = Uuid::now_v7();
    let client_id = format!("fmid_{}", random_b64url(16));
    let client_secret = format!("fmcs_{}", random_b64url(SECRET_BYTES));
    let client_secret_hash = sha256_hex(&client_secret);
    let row = repo::insert(
        &state.pg,
        id,
        &client_id,
        &client_secret_hash,
        name,
        description,
        homepage,
        logo,
        &redirect_uris,
        user_id,
    )
    .await?;
    Ok((
        StatusCode::CREATED,
        Json(OAuthAppWithSecretResponse {
            app: into_app_dto(row),
            client_secret,
        }),
    ))
}

pub async fn list_apps(
    State(state): State<AppState>,
    claims: AuthClaims,
) -> Result<Json<OAuthAppsListResponse>, ApiError> {
    let user_id = claims.user_id()?;
    let rows = repo::list_for_owner(&state.pg, user_id).await?;
    Ok(Json(OAuthAppsListResponse {
        apps: rows.into_iter().map(into_app_dto).collect(),
    }))
}

pub async fn get_app(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(id): Path<Uuid>,
) -> Result<Json<OAuthAppResponse>, ApiError> {
    let user_id = claims.user_id()?;
    let row = repo::find(&state.pg, id).await?.ok_or(ApiError::NotFound)?;
    if row.owner_user_id != user_id {
        return Err(ApiError::Forbidden);
    }
    Ok(Json(into_app_dto(row)))
}

pub async fn update_app(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(id): Path<Uuid>,
    Json(req): Json<UpdateOAuthAppRequest>,
) -> Result<Json<OAuthAppResponse>, ApiError> {
    let user_id = claims.user_id()?;
    let row = repo::find(&state.pg, id).await?.ok_or(ApiError::NotFound)?;
    if row.owner_user_id != user_id {
        return Err(ApiError::Forbidden);
    }
    if let Some(name) = req.name.as_deref() {
        validate_name(name.trim())?;
        repo::set_name(&state.pg, id, name.trim()).await?;
    }
    if let Some(desc) = req.description.as_deref() {
        if desc.chars().count() > MAX_DESCRIPTION_LEN {
            return Err(ApiError::BadRequest(format!(
                "description longer than {MAX_DESCRIPTION_LEN} characters"
            )));
        }
        repo::set_description(&state.pg, id, desc.trim()).await?;
    }
    if let Some(home) = req.homepage_url.as_deref() {
        let t = home.trim();
        let v = if t.is_empty() { None } else { Some(t) };
        validate_url(v)?;
        repo::set_homepage(&state.pg, id, v).await?;
    }
    if let Some(logo) = req.logo_url.as_deref() {
        let t = logo.trim();
        let v = if t.is_empty() { None } else { Some(t) };
        validate_url(v)?;
        repo::set_logo(&state.pg, id, v).await?;
    }
    if let Some(uris) = req.redirect_uris.as_ref() {
        let sanitized = sanitize_redirect_uris(uris)?;
        repo::set_redirect_uris(&state.pg, id, &sanitized).await?;
    }
    let updated = repo::find(&state.pg, id).await?.ok_or(ApiError::NotFound)?;
    Ok(Json(into_app_dto(updated)))
}

pub async fn delete_app(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(id): Path<Uuid>,
) -> Result<StatusCode, ApiError> {
    let user_id = claims.user_id()?;
    let row = repo::find(&state.pg, id).await?.ok_or(ApiError::NotFound)?;
    if row.owner_user_id != user_id {
        return Err(ApiError::Forbidden);
    }
    repo::delete(&state.pg, id).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn regenerate_secret(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(id): Path<Uuid>,
) -> Result<Json<OAuthAppWithSecretResponse>, ApiError> {
    let user_id = claims.user_id()?;
    let row = repo::find(&state.pg, id).await?.ok_or(ApiError::NotFound)?;
    if row.owner_user_id != user_id {
        return Err(ApiError::Forbidden);
    }
    let client_secret = format!("fmcs_{}", random_b64url(SECRET_BYTES));
    let hash = sha256_hex(&client_secret);
    repo::set_secret_hash(&state.pg, id, &hash).await?;
    let refreshed = repo::find(&state.pg, id).await?.ok_or(ApiError::NotFound)?;
    Ok(Json(OAuthAppWithSecretResponse {
        app: into_app_dto(refreshed),
        client_secret,
    }))
}

// ── Authorization flow ───────────────────────────────────────

pub async fn authorize(
    State(state): State<AppState>,
    claims: AuthClaims,
    Json(req): Json<OAuthAuthorizeRequest>,
) -> Result<Json<OAuthAuthorizeResponse>, ApiError> {
    let user_id = claims.user_id()?;
    if req.code_challenge_method != "S256" {
        return Err(ApiError::BadRequest(
            "code_challenge_method must be S256".into(),
        ));
    }
    if req.code_challenge.is_empty() {
        return Err(ApiError::BadRequest("code_challenge is required".into()));
    }
    let app = repo::find_by_client_id(&state.pg, &req.client_id)
        .await?
        .ok_or_else(|| ApiError::BadRequest("unknown client_id".into()))?;
    if !app.redirect_uris.iter().any(|u| u == &req.redirect_uri) {
        return Err(ApiError::BadRequest(
            "redirect_uri does not match a registered URI for this app".into(),
        ));
    }
    let scopes = normalize_scopes(&req.scopes)?;
    // Upsert the authorization row (one active row per user×app).
    repo::upsert_authorization(&state.pg, user_id, app.id, &scopes).await?;
    // Mint a short-lived code.
    let code = format!("fmac_{}", random_b64url(CODE_BYTES));
    let code_hash = sha256_hex(&code);
    let expires_at = Utc::now() + Duration::seconds(CODE_TTL_SECS);
    repo::insert_authorization_code(
        &state.pg,
        &code_hash,
        app.id,
        user_id,
        &scopes,
        &req.redirect_uri,
        &req.code_challenge,
        &req.code_challenge_method,
        expires_at,
    )
    .await?;
    let mut url = req.redirect_uri.clone();
    let sep = if url.contains('?') { '&' } else { '?' };
    url.push(sep);
    url.push_str("code=");
    url.push_str(&urlencoded(&code));
    if let Some(state_val) = &req.state {
        url.push_str("&state=");
        url.push_str(&urlencoded(state_val));
    }
    Ok(Json(OAuthAuthorizeResponse { redirect_url: url }))
}

pub async fn token(
    State(state): State<AppState>,
    Json(req): Json<OAuthTokenRequest>,
) -> Result<Json<OAuthTokenResponse>, ApiError> {
    if req.grant_type != "authorization_code" {
        return Err(ApiError::BadRequest(format!(
            "unsupported grant_type: {}",
            req.grant_type
        )));
    }
    let code_hash = sha256_hex(&req.code);
    let code_row = repo::find_authorization_code(&state.pg, &code_hash)
        .await?
        .ok_or_else(|| ApiError::BadRequest("invalid or expired code".into()))?;
    if code_row.consumed_at.is_some() {
        return Err(ApiError::BadRequest("code already used".into()));
    }
    if code_row.expires_at < Utc::now() {
        return Err(ApiError::BadRequest("code expired".into()));
    }
    if code_row.redirect_uri != req.redirect_uri {
        return Err(ApiError::BadRequest("redirect_uri mismatch".into()));
    }
    // PKCE verify: SHA256(code_verifier) urlsafe-base64-no-pad must
    // equal the stored code_challenge.
    if code_row.code_challenge_method != "S256"
        || !verify_pkce(&req.code_verifier, &code_row.code_challenge)
    {
        return Err(ApiError::BadRequest("code_verifier mismatch".into()));
    }
    let app = repo::find(&state.pg, code_row.app_id)
        .await?
        .ok_or_else(|| ApiError::BadRequest("app gone".into()))?;
    if app.client_id != req.client_id {
        return Err(ApiError::BadRequest("client_id mismatch".into()));
    }
    // Mark consumed BEFORE minting the token so a re-use returns 400.
    repo::consume_authorization_code(&state.pg, &code_hash).await?;

    // Fetch the active authorization row to anchor the token to.
    let authz_id = repo::find_active_authorization(&state.pg, code_row.user_id, app.id)
        .await?
        .ok_or_else(|| ApiError::Internal(anyhow::anyhow!("missing authorization row")))?;

    let access_token = format!("{TOKEN_PREFIX}{}", random_b64url(TOKEN_BYTES));
    let token_hash = sha256_hex(&access_token);
    let token_id = Uuid::now_v7();
    let expires_at = Utc::now() + Duration::seconds(TOKEN_TTL_SECS);
    repo::insert_access_token(&state.pg, token_id, authz_id, &token_hash, expires_at).await?;
    figma_observability::audit::record_security_event(figma_observability::audit::SecurityEvent {
        action: "oauth.token.granted",
        actor_user_id: Some(code_row.user_id),
        target: Some(format!("app={}, authz={authz_id}", app.id)),
        note: None,
    });
    figma_observability::audit::count_event("figma_oauth_token_granted_total");
    Ok(Json(OAuthTokenResponse {
        access_token,
        token_type: "Bearer".to_string(),
        expires_in: TOKEN_TTL_SECS,
        scopes: code_row.scopes,
    }))
}

// ── User-side connected apps ──────────────────────────────────

pub async fn list_connected_apps(
    State(state): State<AppState>,
    claims: AuthClaims,
) -> Result<Json<ConnectedAppsListResponse>, ApiError> {
    let user_id = claims.user_id()?;
    let rows = repo::list_connected_for_user(&state.pg, user_id).await?;
    Ok(Json(ConnectedAppsListResponse {
        connected: rows
            .into_iter()
            .map(|c| ConnectedAppResponse {
                authorization_id: c.authorization_id,
                app_id: c.app_id,
                app_name: c.app_name,
                app_homepage_url: c.app_homepage_url,
                app_logo_url: c.app_logo_url,
                scopes: c.scopes,
                created_at: c.created_at,
                last_used_at: c.last_used_at,
            })
            .collect(),
    }))
}

pub async fn revoke_connected_app(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(authorization_id): Path<Uuid>,
) -> Result<StatusCode, ApiError> {
    let user_id = claims.user_id()?;
    let touched = repo::revoke_authorization(&state.pg, user_id, authorization_id).await?;
    if touched {
        figma_observability::audit::record_security_event(
            figma_observability::audit::SecurityEvent {
                action: "oauth.token.revoked",
                actor_user_id: Some(user_id),
                target: Some(authorization_id.to_string()),
                note: None,
            },
        );
        figma_observability::audit::count_event("figma_oauth_token_revoked_total");
        Ok(StatusCode::NO_CONTENT)
    } else {
        Err(ApiError::NotFound)
    }
}

// ── helpers ───────────────────────────────────────────────────

fn validate_name(name: &str) -> Result<(), ApiError> {
    if name.is_empty() {
        return Err(ApiError::BadRequest("name must not be empty".into()));
    }
    if name.chars().count() > MAX_NAME_LEN {
        return Err(ApiError::BadRequest(format!(
            "name longer than {MAX_NAME_LEN} characters"
        )));
    }
    Ok(())
}

fn validate_url(opt: Option<&str>) -> Result<(), ApiError> {
    let Some(url) = opt else { return Ok(()) };
    if url.len() > MAX_URL_LEN {
        return Err(ApiError::BadRequest(format!(
            "url longer than {MAX_URL_LEN} characters"
        )));
    }
    if !(url.starts_with("http://") || url.starts_with("https://")) {
        return Err(ApiError::BadRequest(
            "url must start with http:// or https://".into(),
        ));
    }
    Ok(())
}

fn sanitize_redirect_uris(input: &[String]) -> Result<Vec<String>, ApiError> {
    if input.is_empty() {
        return Err(ApiError::BadRequest(
            "at least one redirect_uri is required".into(),
        ));
    }
    if input.len() > MAX_REDIRECT_URIS {
        return Err(ApiError::BadRequest(format!(
            "at most {MAX_REDIRECT_URIS} redirect_uris"
        )));
    }
    let mut out = Vec::with_capacity(input.len());
    for raw in input {
        let t = raw.trim();
        if t.is_empty() {
            continue;
        }
        validate_url(Some(t))?;
        if !out.contains(&t.to_owned()) {
            out.push(t.to_owned());
        }
    }
    if out.is_empty() {
        return Err(ApiError::BadRequest(
            "at least one redirect_uri is required".into(),
        ));
    }
    Ok(out)
}

fn normalize_scopes(scopes: &[String]) -> Result<Vec<String>, ApiError> {
    let mut out: Vec<String> = scopes
        .iter()
        .map(|s| s.trim().to_lowercase())
        .filter(|s| !s.is_empty())
        .collect();
    out.sort();
    out.dedup();
    if out.is_empty() {
        out.push("current_user:read".to_string());
    }
    for scope in &out {
        if scope == "*" {
            return Err(ApiError::BadRequest(
                "OAuth scope '*' is not allowed; request explicit scopes".into(),
            ));
        }
        crate::tokens::validate_scope(scope)?;
    }
    Ok(out)
}

fn verify_pkce(verifier: &str, challenge: &str) -> bool {
    let digest = Sha256::digest(verifier.as_bytes());
    let computed = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(digest);
    computed == challenge
}

fn random_b64url(byte_len: usize) -> String {
    let mut bytes = vec![0u8; byte_len];
    OsRng.fill_bytes(&mut bytes);
    base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(bytes)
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

fn urlencoded(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for byte in s.as_bytes() {
        let c = *byte as char;
        if c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.' | '~') {
            out.push(c);
        } else {
            out.push_str(&format!("%{byte:02X}"));
        }
    }
    out
}

fn into_app_dto(row: repo::AppRow) -> OAuthAppResponse {
    // The stored verifier is private even in the app owner's response.
    drop(row.client_secret_hash);
    OAuthAppResponse {
        id: row.id,
        client_id: row.client_id,
        name: row.name,
        description: row.description,
        homepage_url: row.homepage_url,
        logo_url: row.logo_url,
        redirect_uris: row.redirect_uris,
        owner_user_id: row.owner_user_id,
        created_at: row.created_at,
        updated_at: row.updated_at,
    }
}

// ── Repo ──────────────────────────────────────────────────────

pub(crate) mod repo {
    use super::*;

    pub struct AppRow {
        pub id: Uuid,
        pub client_id: String,
        pub client_secret_hash: String,
        pub name: String,
        pub description: String,
        pub homepage_url: Option<String>,
        pub logo_url: Option<String>,
        pub redirect_uris: Vec<String>,
        pub owner_user_id: Uuid,
        pub created_at: DateTime<Utc>,
        pub updated_at: DateTime<Utc>,
    }

    pub struct CodeRow {
        pub app_id: Uuid,
        pub user_id: Uuid,
        pub scopes: Vec<String>,
        pub redirect_uri: String,
        pub code_challenge: String,
        pub code_challenge_method: String,
        pub expires_at: DateTime<Utc>,
        pub consumed_at: Option<DateTime<Utc>>,
    }

    pub struct ConnectedAppRow {
        pub authorization_id: Uuid,
        pub app_id: Uuid,
        pub app_name: String,
        pub app_homepage_url: Option<String>,
        pub app_logo_url: Option<String>,
        pub scopes: Vec<String>,
        pub created_at: DateTime<Utc>,
        pub last_used_at: Option<DateTime<Utc>>,
    }

    #[allow(clippy::too_many_arguments)]
    pub async fn insert(
        pool: &PgPool,
        id: Uuid,
        client_id: &str,
        client_secret_hash: &str,
        name: &str,
        description: &str,
        homepage_url: Option<&str>,
        logo_url: Option<&str>,
        redirect_uris: &[String],
        owner_user_id: Uuid,
    ) -> Result<AppRow, ApiError> {
        sqlx::query!(
            r#"
            INSERT INTO oauth_apps
                (id, client_id, client_secret_hash, name, description,
                 homepage_url, logo_url, redirect_uris, owner_user_id)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
            "#,
            id,
            client_id,
            client_secret_hash,
            name,
            description,
            homepage_url,
            logo_url,
            redirect_uris,
            owner_user_id,
        )
        .execute(pool)
        .await?;
        find(pool, id).await?.ok_or(ApiError::NotFound)
    }

    pub async fn find(pool: &PgPool, id: Uuid) -> Result<Option<AppRow>, ApiError> {
        Ok(sqlx::query_as!(
            AppRow,
            r#"
            SELECT id, client_id, client_secret_hash, name, description,
                   homepage_url, logo_url, redirect_uris, owner_user_id,
                   created_at, updated_at
            FROM oauth_apps WHERE id = $1
            "#,
            id,
        )
        .fetch_optional(pool)
        .await?)
    }

    pub async fn find_by_client_id(
        pool: &PgPool,
        client_id: &str,
    ) -> Result<Option<AppRow>, ApiError> {
        Ok(sqlx::query_as!(
            AppRow,
            r#"
            SELECT id, client_id, client_secret_hash, name, description,
                   homepage_url, logo_url, redirect_uris, owner_user_id,
                   created_at, updated_at
            FROM oauth_apps WHERE client_id = $1
            "#,
            client_id,
        )
        .fetch_optional(pool)
        .await?)
    }

    pub async fn list_for_owner(
        pool: &PgPool,
        owner_user_id: Uuid,
    ) -> Result<Vec<AppRow>, ApiError> {
        Ok(sqlx::query_as!(
            AppRow,
            r#"
            SELECT id, client_id, client_secret_hash, name, description,
                   homepage_url, logo_url, redirect_uris, owner_user_id,
                   created_at, updated_at
            FROM oauth_apps
            WHERE owner_user_id = $1
            ORDER BY created_at DESC
            "#,
            owner_user_id,
        )
        .fetch_all(pool)
        .await?)
    }

    pub async fn delete(pool: &PgPool, id: Uuid) -> Result<(), ApiError> {
        sqlx::query!(r#"DELETE FROM oauth_apps WHERE id = $1"#, id)
            .execute(pool)
            .await?;
        Ok(())
    }

    pub async fn set_name(pool: &PgPool, id: Uuid, name: &str) -> Result<(), ApiError> {
        sqlx::query!(
            r#"UPDATE oauth_apps SET name = $2, updated_at = now() WHERE id = $1"#,
            id,
            name,
        )
        .execute(pool)
        .await?;
        Ok(())
    }

    pub async fn set_description(
        pool: &PgPool,
        id: Uuid,
        description: &str,
    ) -> Result<(), ApiError> {
        sqlx::query!(
            r#"UPDATE oauth_apps SET description = $2, updated_at = now() WHERE id = $1"#,
            id,
            description,
        )
        .execute(pool)
        .await?;
        Ok(())
    }

    pub async fn set_homepage(
        pool: &PgPool,
        id: Uuid,
        homepage_url: Option<&str>,
    ) -> Result<(), ApiError> {
        sqlx::query!(
            r#"UPDATE oauth_apps SET homepage_url = $2, updated_at = now() WHERE id = $1"#,
            id,
            homepage_url,
        )
        .execute(pool)
        .await?;
        Ok(())
    }

    pub async fn set_logo(pool: &PgPool, id: Uuid, logo_url: Option<&str>) -> Result<(), ApiError> {
        sqlx::query!(
            r#"UPDATE oauth_apps SET logo_url = $2, updated_at = now() WHERE id = $1"#,
            id,
            logo_url,
        )
        .execute(pool)
        .await?;
        Ok(())
    }

    pub async fn set_redirect_uris(
        pool: &PgPool,
        id: Uuid,
        uris: &[String],
    ) -> Result<(), ApiError> {
        sqlx::query!(
            r#"UPDATE oauth_apps SET redirect_uris = $2, updated_at = now() WHERE id = $1"#,
            id,
            uris,
        )
        .execute(pool)
        .await?;
        Ok(())
    }

    pub async fn set_secret_hash(pool: &PgPool, id: Uuid, hash: &str) -> Result<(), ApiError> {
        sqlx::query!(
            r#"UPDATE oauth_apps SET client_secret_hash = $2, updated_at = now() WHERE id = $1"#,
            id,
            hash,
        )
        .execute(pool)
        .await?;
        Ok(())
    }

    pub async fn upsert_authorization(
        pool: &PgPool,
        user_id: Uuid,
        app_id: Uuid,
        scopes: &[String],
    ) -> Result<(), ApiError> {
        // If an active row exists, refresh scopes; else insert new.
        let existing = sqlx::query!(
            r#"SELECT id FROM oauth_authorizations
               WHERE user_id = $1 AND app_id = $2 AND revoked_at IS NULL"#,
            user_id,
            app_id,
        )
        .fetch_optional(pool)
        .await?;
        if let Some(row) = existing {
            sqlx::query!(
                r#"UPDATE oauth_authorizations SET scopes = $2 WHERE id = $1"#,
                row.id,
                scopes,
            )
            .execute(pool)
            .await?;
        } else {
            let id = Uuid::now_v7();
            sqlx::query!(
                r#"INSERT INTO oauth_authorizations (id, user_id, app_id, scopes)
                   VALUES ($1, $2, $3, $4)"#,
                id,
                user_id,
                app_id,
                scopes,
            )
            .execute(pool)
            .await?;
        }
        Ok(())
    }

    pub async fn find_active_authorization(
        pool: &PgPool,
        user_id: Uuid,
        app_id: Uuid,
    ) -> Result<Option<Uuid>, ApiError> {
        let row = sqlx::query!(
            r#"SELECT id FROM oauth_authorizations
               WHERE user_id = $1 AND app_id = $2 AND revoked_at IS NULL"#,
            user_id,
            app_id,
        )
        .fetch_optional(pool)
        .await?;
        Ok(row.map(|r| r.id))
    }

    pub async fn revoke_authorization(
        pool: &PgPool,
        user_id: Uuid,
        authorization_id: Uuid,
    ) -> Result<bool, ApiError> {
        let res = sqlx::query!(
            r#"UPDATE oauth_authorizations
               SET revoked_at = now()
               WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL"#,
            authorization_id,
            user_id,
        )
        .execute(pool)
        .await?;
        Ok(res.rows_affected() > 0)
    }

    pub async fn list_connected_for_user(
        pool: &PgPool,
        user_id: Uuid,
    ) -> Result<Vec<ConnectedAppRow>, ApiError> {
        Ok(sqlx::query_as!(
            ConnectedAppRow,
            r#"
            SELECT
                a.id AS "authorization_id!: Uuid",
                ap.id AS "app_id!: Uuid",
                ap.name AS "app_name!: String",
                ap.homepage_url AS "app_homepage_url?: String",
                ap.logo_url AS "app_logo_url?: String",
                a.scopes AS "scopes!: Vec<String>",
                a.created_at AS "created_at!: DateTime<Utc>",
                (
                    SELECT MAX(t.last_used_at)
                    FROM oauth_access_tokens t
                    WHERE t.authorization_id = a.id
                ) AS "last_used_at?: DateTime<Utc>"
            FROM oauth_authorizations a
            JOIN oauth_apps ap ON ap.id = a.app_id
            WHERE a.user_id = $1 AND a.revoked_at IS NULL
            ORDER BY a.created_at DESC
            "#,
            user_id,
        )
        .fetch_all(pool)
        .await?)
    }

    #[allow(clippy::too_many_arguments)]
    pub async fn insert_authorization_code(
        pool: &PgPool,
        code_hash: &str,
        app_id: Uuid,
        user_id: Uuid,
        scopes: &[String],
        redirect_uri: &str,
        code_challenge: &str,
        code_challenge_method: &str,
        expires_at: DateTime<Utc>,
    ) -> Result<(), ApiError> {
        sqlx::query!(
            r#"
            INSERT INTO oauth_authorization_codes
                (code_hash, app_id, user_id, scopes, redirect_uri,
                 code_challenge, code_challenge_method, expires_at)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
            "#,
            code_hash,
            app_id,
            user_id,
            scopes,
            redirect_uri,
            code_challenge,
            code_challenge_method,
            expires_at,
        )
        .execute(pool)
        .await?;
        Ok(())
    }

    pub async fn find_authorization_code(
        pool: &PgPool,
        code_hash: &str,
    ) -> Result<Option<CodeRow>, ApiError> {
        Ok(sqlx::query_as!(
            CodeRow,
            r#"
            SELECT app_id, user_id, scopes, redirect_uri,
                   code_challenge, code_challenge_method,
                   expires_at, consumed_at
            FROM oauth_authorization_codes WHERE code_hash = $1
            "#,
            code_hash,
        )
        .fetch_optional(pool)
        .await?)
    }

    pub async fn consume_authorization_code(
        pool: &PgPool,
        code_hash: &str,
    ) -> Result<(), ApiError> {
        sqlx::query!(
            r#"UPDATE oauth_authorization_codes SET consumed_at = now() WHERE code_hash = $1"#,
            code_hash,
        )
        .execute(pool)
        .await?;
        Ok(())
    }

    pub async fn insert_access_token(
        pool: &PgPool,
        id: Uuid,
        authorization_id: Uuid,
        token_hash: &str,
        expires_at: DateTime<Utc>,
    ) -> Result<(), ApiError> {
        sqlx::query!(
            r#"
            INSERT INTO oauth_access_tokens (id, authorization_id, token_hash, expires_at)
            VALUES ($1, $2, $3, $4)
            "#,
            id,
            authorization_id,
            token_hash,
            expires_at,
        )
        .execute(pool)
        .await?;
        Ok(())
    }

    /// Used by middleware::AuthClaims when a `fmoa_*` bearer comes
    /// in. Returns `(token_id, user_id, scopes)` on success: token exists,
    /// is not expired, and its parent authorization is not revoked.
    pub async fn lookup_active_token(
        pool: &PgPool,
        token_hash: &str,
    ) -> Result<Option<(Uuid, Uuid, Vec<String>)>, ApiError> {
        let row = sqlx::query_as::<_, (Uuid, Uuid, Vec<String>)>(
            r#"
            SELECT t.id AS token_id,
                   a.user_id,
                   COALESCE(a.scopes, ARRAY[]::text[]) AS scopes
            FROM oauth_access_tokens t
            JOIN oauth_authorizations a ON a.id = t.authorization_id
            WHERE t.token_hash = $1
              AND t.expires_at > now()
              AND a.revoked_at IS NULL
            "#,
        )
        .bind(token_hash)
        .fetch_optional(pool)
        .await?;
        Ok(row)
    }

    pub async fn touch_token(pool: &PgPool, id: Uuid) {
        let _ = sqlx::query!(
            r#"UPDATE oauth_access_tokens SET last_used_at = now() WHERE id = $1"#,
            id,
        )
        .execute(pool)
        .await;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pkce_s256_round_trips() {
        // Standard RFC 7636 example:
        //   verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"
        //   challenge = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"
        let verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
        let challenge = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";
        assert!(verify_pkce(verifier, challenge));
        assert!(!verify_pkce(verifier, "wrong"));
    }

    #[test]
    fn url_encoded_replaces_unsafe_chars() {
        assert_eq!(urlencoded("a/b c"), "a%2Fb%20c");
        assert_eq!(urlencoded("simple"), "simple");
    }

    #[test]
    fn normalize_scopes_dedups_and_lowers() {
        let r = normalize_scopes(&["User".into(), " files ".into(), "files".into()])
            .expect("valid legacy aliases");
        assert_eq!(r, vec!["files".to_string(), "user".to_string()]);
    }

    #[test]
    fn normalize_scopes_defaults_to_current_user_read() {
        let r = normalize_scopes(&[]).expect("default scope");
        assert_eq!(r, vec!["current_user:read".to_string()]);
    }

    #[test]
    fn normalize_scopes_rejects_unknown_and_wildcard() {
        assert!(normalize_scopes(&["unknown:all".into()]).is_err());
        assert!(normalize_scopes(&["*".into()]).is_err());
    }
}
