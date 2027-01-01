//! Authenticated edge gate for converter-backed `/jobs/<id>/...` assets.
//!
//! Browser image/font/video requests cannot attach the API bearer header. An
//! authenticated bootstrap therefore mints a short-lived HttpOnly cookie. The
//! nginx `auth_request` subrequest resolves that cookie, maps the job back to a
//! live document, and runs the normal document ACL before proxying a byte.

use axum::extract::State;
use axum::http::header::{COOKIE, SET_COOKIE};
use axum::http::{HeaderMap, HeaderValue, StatusCode};
use axum::response::{IntoResponse, Response};
use base64::Engine;
use chrono::{DateTime, Utc};
use figma_domain::documents::DocRole;
use rand::rngs::OsRng;
use rand::RngCore;
use redis::AsyncCommands;
use serde::Deserialize;
use sha2::{Digest, Sha256};
use uuid::Uuid;

use crate::error::ApiError;
use crate::middleware::{check_user_rate_limit, require_scope, AuthClaims};
use crate::permissions::require_document_role;
use crate::state::AppState;

const COOKIE_NAME: &str = "__Host-figmig_job_access";
const REDIS_PREFIX: &str = "security:job-asset-session:";
const ACL_CACHE_PREFIX: &str = "security:job-asset-allow:";
const SESSION_BYTES: usize = 32;
const SESSION_TTL_SECS: u64 = 10 * 60;
const ACL_CACHE_TTL_SECS: u64 = 5;
const UNATTACHED_JOB_OWNER_PREFIX: &str = "security:unattached-job-owner:";
const UNATTACHED_JOB_TTL_SECS: u64 = 60 * 60;
const ORIGINAL_URI_HEADER: &str = "x-figmig-original-uri";

#[derive(Debug, Clone, Copy)]
enum Principal {
    User(Uuid),
    Share { token_id: Uuid, document_id: Uuid },
}

fn sha256_hex(input: &str) -> String {
    use std::fmt::Write;

    let digest = Sha256::digest(input.as_bytes());
    let mut hex = String::with_capacity(digest.len() * 2);
    for byte in digest {
        let _ = write!(hex, "{byte:02x}");
    }
    hex
}

fn mint_secret() -> String {
    let mut bytes = [0_u8; SESSION_BYTES];
    OsRng.fill_bytes(&mut bytes);
    base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(bytes)
}

fn session_key(secret: &str) -> String {
    format!("{REDIS_PREFIX}{}", sha256_hex(secret))
}

fn cookie_header(secret: &str, ttl_secs: u64) -> Result<HeaderValue, ApiError> {
    HeaderValue::from_str(&format!(
        "{COOKIE_NAME}={secret}; Path=/; Max-Age={ttl_secs}; HttpOnly; Secure; SameSite=Strict"
    ))
    .map_err(|error| ApiError::Internal(anyhow::anyhow!("build job asset cookie: {error}")))
}

async fn store_principal(
    state: &AppState,
    principal: Principal,
    ttl_secs: u64,
) -> Result<HeaderValue, ApiError> {
    let secret = mint_secret();
    let value = match principal {
        Principal::User(user_id) => format!("user:{user_id}"),
        Principal::Share {
            token_id,
            document_id,
        } => format!("share:{token_id}:{document_id}"),
    };
    let mut conn = state
        .redis
        .get()
        .await
        .map_err(|error| ApiError::ServiceUnavailable(format!("job asset session: {error}")))?;
    conn.set_ex::<_, _, ()>(session_key(&secret), value, ttl_secs)
        .await
        .map_err(|error| ApiError::ServiceUnavailable(format!("job asset session: {error}")))?;
    cookie_header(&secret, ttl_secs)
}

/// Mint/refresh the browser's authenticated job-asset session. The fixed
/// cookie name deliberately replaces any capability minted for another login
/// or share in the same browser cookie jar. Asset requests cannot otherwise
/// identify which tab/account initiated a subresource fetch.
pub async fn mint_user_session(
    State(state): State<AppState>,
    claims: AuthClaims,
) -> Result<(StatusCode, HeaderMap), ApiError> {
    require_scope(&claims, "docs:read")?;
    let user_id = claims.user_id()?;
    let cookie = store_principal(&state, Principal::User(user_id), SESSION_TTL_SECS).await?;
    let mut headers = HeaderMap::new();
    headers.insert(SET_COOKIE, cookie);
    headers.insert(
        axum::http::header::CACHE_CONTROL,
        HeaderValue::from_static("private, no-store"),
    );
    Ok((StatusCode::NO_CONTENT, headers))
}

#[derive(Debug, Deserialize)]
pub struct ClaimJobRequest {
    pub job_id: String,
}

/// Bind a just-created converter job to the authenticated uploader while the
/// direct `/design/` flow has not yet created a durable document row. `SET NX`
/// prevents a second account from taking over a capability it happens to see.
pub async fn claim_unattached_job(
    State(state): State<AppState>,
    claims: AuthClaims,
    axum::Json(req): axum::Json<ClaimJobRequest>,
) -> Result<StatusCode, ApiError> {
    require_scope(&claims, "docs:write")?;
    let user_id = claims.user_id()?;
    check_user_rate_limit(&state.redis, user_id, "claim_converter_job", 10, 60).await?;
    let job_uri = format!("/jobs/{}/manifest.json", req.job_id);
    let job_id = job_id_from_uri(&job_uri)
        .ok_or_else(|| ApiError::BadRequest("invalid converter job id".into()))?;
    let key = format!("{UNATTACHED_JOB_OWNER_PREFIX}{job_id}");
    let mut conn = state
        .redis
        .get()
        .await
        .map_err(|error| ApiError::ServiceUnavailable(format!("job asset claim: {error}")))?;
    let inserted: Option<String> = redis::cmd("SET")
        .arg(&key)
        .arg(user_id.to_string())
        .arg("NX")
        .arg("EX")
        .arg(UNATTACHED_JOB_TTL_SECS)
        .query_async(&mut conn)
        .await
        .map_err(|error| ApiError::ServiceUnavailable(format!("job asset claim: {error}")))?;
    if inserted.as_deref() == Some("OK") {
        return Ok(StatusCode::NO_CONTENT);
    }
    let owner: Option<String> = conn
        .get(&key)
        .await
        .map_err(|error| ApiError::ServiceUnavailable(format!("job asset claim: {error}")))?;
    if owner.as_deref() == Some(user_id.to_string().as_str()) {
        let _: () = conn
            .expire(&key, UNATTACHED_JOB_TTL_SECS as i64)
            .await
            .map_err(|error| ApiError::ServiceUnavailable(format!("job asset claim: {error}")))?;
        Ok(StatusCode::NO_CONTENT)
    } else {
        Err(ApiError::Forbidden)
    }
}

/// Production imports rewrite converter job URLs onto the private application
/// network. Require the uploader's pre-import claim before doing that rewrite,
/// so knowing another job id cannot attach its manifest to an attacker's new
/// document. Development without the private converter base keeps its legacy
/// direct-import behavior.
pub async fn require_import_job_claim(
    state: &AppState,
    user_id: Uuid,
    manifest_url: &reqwest::Url,
) -> Result<(), ApiError> {
    if std::env::var_os("FIGMIG_CONVERTER_INTERNAL_BASE_URL").is_none()
        || !manifest_url.path().starts_with("/jobs/")
    {
        return Ok(());
    }
    let job_id = job_id_from_uri(manifest_url.path())
        .ok_or_else(|| ApiError::BadRequest("invalid converter job URL".into()))?;
    let mut conn = state
        .redis
        .get()
        .await
        .map_err(|error| ApiError::ServiceUnavailable(format!("job asset claim: {error}")))?;
    let owner: Option<String> = conn
        .get(format!("{UNATTACHED_JOB_OWNER_PREFIX}{job_id}"))
        .await
        .map_err(|error| ApiError::ServiceUnavailable(format!("job asset claim: {error}")))?;
    if owner.as_deref() == Some(user_id.to_string().as_str()) {
        Ok(())
    } else {
        Err(ApiError::Forbidden)
    }
}

/// Mint a document-bound cookie after an anonymous public-share token has
/// already passed its database lookup. Revocation is rechecked at the edge.
pub async fn mint_share_session_cookie(
    state: &AppState,
    share_token_id: Uuid,
    document_id: Uuid,
    expires_at: Option<DateTime<Utc>>,
) -> Result<HeaderValue, ApiError> {
    let remaining = expires_at
        .map(|deadline| (deadline - Utc::now()).num_seconds().max(1) as u64)
        .unwrap_or(SESSION_TTL_SECS);
    let ttl = remaining.min(SESSION_TTL_SECS);
    store_principal(
        state,
        Principal::Share {
            token_id: share_token_id,
            document_id,
        },
        ttl,
    )
    .await
}

fn cookie_secret(headers: &HeaderMap) -> Option<String> {
    let mut found = None;
    for value in headers.get_all(COOKIE) {
        let value = value.to_str().ok()?;
        for part in value.split(';') {
            let Some((name, value)) = part.trim().split_once('=') else {
                continue;
            };
            if name != COOKIE_NAME {
                continue;
            }
            // Duplicate authoritative cookies are ambiguous and therefore
            // rejected instead of choosing an attacker-controlled ordering.
            if found.is_some()
                || value.len() != 43
                || !value
                    .chars()
                    .all(|ch| ch.is_ascii_alphanumeric() || matches!(ch, '_' | '-'))
            {
                return None;
            }
            found = Some(value.to_owned());
        }
    }
    found
}

fn job_id_from_uri(uri: &str) -> Option<&str> {
    let path = uri.split('?').next()?;
    let lowercase_path = path.to_ascii_lowercase();
    if ["%2e", "%2f", "%5c"]
        .iter()
        .any(|encoded_separator| lowercase_path.contains(encoded_separator))
    {
        return None;
    }
    let mut segments = path.trim_start_matches('/').split('/');
    if segments.next()? != "jobs" {
        return None;
    }
    let job_id = segments.next()?;
    if !matches!(job_id.len(), 12 | 32)
        || !job_id
            .bytes()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
    {
        return None;
    }
    let tail: Vec<&str> = segments.collect();
    if tail
        .iter()
        .any(|segment| segment.is_empty() || matches!(*segment, "." | ".."))
    {
        return None;
    }
    let valid_asset_path = matches!(tail.as_slice(), ["manifest.json" | "manifest.browser.json"])
        || matches!(tail.as_slice(), ["manifest-nodes", shard]
            if shard.as_bytes().len() == 10
                && &shard.as_bytes()[5..] == b".json"
                && shard.as_bytes()[..5].iter().all(u8::is_ascii_digit))
        || matches!(tail.as_slice(), ["assets", _first, ..]);
    if !valid_asset_path {
        return None;
    }
    Some(job_id)
}

fn parse_principal(raw: &str) -> Option<Principal> {
    let mut parts = raw.split(':');
    match parts.next()? {
        "user" => Some(Principal::User(Uuid::parse_str(parts.next()?).ok()?)),
        "share" => Some(Principal::Share {
            token_id: Uuid::parse_str(parts.next()?).ok()?,
            document_id: Uuid::parse_str(parts.next()?).ok()?,
        }),
        _ => None,
    }
}

async fn document_ids_for_job(state: &AppState, job_id: &str) -> Result<Vec<Uuid>, ApiError> {
    // Anchor the converter path immediately after the URL authority. A mere
    // `/jobs/<id>/` string in an attacker-controlled query parameter must not
    // create an ACL relationship to that job.
    let marker = format!(r"^https?://[^/?#]+/jobs/{job_id}/");
    let candidates = sqlx::query_as::<_, (Uuid, Option<String>, Option<String>)>(
        r#"
        SELECT id, manifest_url, thumbnail_url
        FROM documents
        WHERE deleted_at IS NULL
          AND (manifest_url ~ $1 OR thumbnail_url ~ $1)
        LIMIT 256
        "#,
    )
    .bind(marker)
    .fetch_all(&state.pg)
    .await
    .map_err(ApiError::from)?;
    Ok(candidates
        .into_iter()
        .filter_map(|(document_id, manifest_url, thumbnail_url)| {
            let references_job = manifest_url
                .as_deref()
                .into_iter()
                .chain(thumbnail_url.as_deref())
                .filter_map(|value| reqwest::Url::parse(value).ok())
                .any(|url| job_id_from_uri(url.path()) == Some(job_id));
            references_job.then_some(document_id)
        })
        .collect())
}

async fn principal_can_read_job(
    state: &AppState,
    principal: Principal,
    job_id: &str,
) -> Result<bool, ApiError> {
    let document_ids = document_ids_for_job(state, job_id).await?;
    match principal {
        Principal::User(user_id) => {
            if document_ids.is_empty() {
                let mut conn = state.redis.get().await.map_err(|error| {
                    ApiError::ServiceUnavailable(format!("job asset owner lookup: {error}"))
                })?;
                let owner: Option<String> = conn
                    .get(format!("{UNATTACHED_JOB_OWNER_PREFIX}{job_id}"))
                    .await
                    .map_err(|error| {
                        ApiError::ServiceUnavailable(format!("job asset owner lookup: {error}"))
                    })?;
                return Ok(owner.as_deref() == Some(user_id.to_string().as_str()));
            }
            for document_id in document_ids {
                match require_document_role(&state.pg, user_id, document_id, DocRole::Viewer).await
                {
                    Ok(_) => return Ok(true),
                    Err(ApiError::NotFound | ApiError::Forbidden) => {}
                    Err(error) => return Err(error),
                }
            }
            Ok(false)
        }
        Principal::Share {
            token_id,
            document_id,
        } => {
            if !document_ids.contains(&document_id) {
                return Ok(false);
            }
            let active = sqlx::query_scalar::<_, bool>(
                r#"
                SELECT EXISTS(
                    SELECT 1 FROM share_tokens
                    WHERE id = $1
                      AND document_id = $2
                      AND revoked_at IS NULL
                      AND (expires_at IS NULL OR expires_at > now())
                )
                "#,
            )
            .bind(token_id)
            .bind(document_id)
            .fetch_one(&state.pg)
            .await?;
            Ok(active)
        }
    }
}

async fn verify_one_session(
    state: &AppState,
    secret: &str,
    job_id: &str,
) -> Result<bool, ApiError> {
    let digest = sha256_hex(secret);
    let mut conn = state
        .redis
        .get()
        .await
        .map_err(|error| ApiError::ServiceUnavailable(format!("job asset verify: {error}")))?;
    let cache_key = format!("{ACL_CACHE_PREFIX}{digest}:{job_id}");
    let cached: Option<String> = conn
        .get(&cache_key)
        .await
        .map_err(|error| ApiError::ServiceUnavailable(format!("job asset verify: {error}")))?;
    if cached.as_deref() == Some("1") {
        return Ok(true);
    }
    let raw: Option<String> = conn
        .get(session_key(secret))
        .await
        .map_err(|error| ApiError::ServiceUnavailable(format!("job asset verify: {error}")))?;
    let Some(principal) = raw.as_deref().and_then(parse_principal) else {
        return Ok(false);
    };
    drop(conn);

    if !principal_can_read_job(state, principal, job_id).await? {
        return Ok(false);
    }

    let mut conn = state
        .redis
        .get()
        .await
        .map_err(|error| ApiError::ServiceUnavailable(format!("job asset verify: {error}")))?;
    let _: () = conn
        .set_ex(cache_key, "1", ACL_CACHE_TTL_SECS)
        .await
        .map_err(|error| ApiError::ServiceUnavailable(format!("job asset verify: {error}")))?;
    Ok(true)
}

/// Internal nginx `auth_request` target. It intentionally returns only 204,
/// 401, 403, or 503 and never discloses whether the requested job exists.
pub async fn verify_edge_session(State(state): State<AppState>, headers: HeaderMap) -> Response {
    let Some(job_id) = headers
        .get(ORIGINAL_URI_HEADER)
        .and_then(|value| value.to_str().ok())
        .and_then(job_id_from_uri)
    else {
        return StatusCode::FORBIDDEN.into_response();
    };
    let Some(secret) = cookie_secret(&headers) else {
        return StatusCode::UNAUTHORIZED.into_response();
    };
    match verify_one_session(&state, &secret, job_id).await {
        Ok(true) => StatusCode::NO_CONTENT.into_response(),
        Ok(false) => StatusCode::FORBIDDEN.into_response(),
        Err(error) => {
            tracing::warn!(error = ?error, "job asset authorization unavailable");
            StatusCode::SERVICE_UNAVAILABLE.into_response()
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn job_path_parser_is_strict() {
        assert_eq!(
            job_id_from_uri("/jobs/0123456789abcdef0123456789abcdef/manifest.json?x=1"),
            Some("0123456789abcdef0123456789abcdef")
        );
        assert_eq!(job_id_from_uri("/jobs/../../secrets"), None);
        assert_eq!(
            job_id_from_uri("/jobs/0123456789ab/assets/%2e%2e/%2e%2e/abcdefabcdef/manifest.json"),
            None
        );
        assert_eq!(
            job_id_from_uri("/jobs/0123456789ab/assets/../../abcdefabcdef/manifest.json"),
            None
        );
        assert_eq!(job_id_from_uri("/jobs/ABCDEF123456/manifest.json"), None);
        assert_eq!(job_id_from_uri("/v1/jobs/0123456789ab"), None);
    }

    #[test]
    fn cookie_parser_accepts_only_one_fixed_authoritative_cookie() {
        let mut headers = HeaderMap::new();
        headers.insert(
            COOKIE,
            HeaderValue::from_str(&format!(
                "other=x; {COOKIE_NAME}_u_{}={}; {COOKIE_NAME}={}",
                "0".repeat(32),
                "b".repeat(43),
                "a".repeat(43)
            ))
            .unwrap(),
        );
        assert_eq!(cookie_secret(&headers), Some("a".repeat(43)));

        headers.insert(
            COOKIE,
            HeaderValue::from_str(&format!(
                "{COOKIE_NAME}={}; {COOKIE_NAME}={}",
                "a".repeat(43),
                "b".repeat(43)
            ))
            .unwrap(),
        );
        assert_eq!(cookie_secret(&headers), None);

        headers.insert(
            COOKIE,
            HeaderValue::from_str(&format!("{COOKIE_NAME}=short")).unwrap(),
        );
        assert_eq!(cookie_secret(&headers), None);
    }

    #[test]
    fn minted_cookie_has_one_account_independent_name() {
        let first = cookie_header(&"a".repeat(43), SESSION_TTL_SECS).unwrap();
        let second = cookie_header(&"b".repeat(43), SESSION_TTL_SECS).unwrap();
        assert!(first
            .to_str()
            .unwrap()
            .starts_with(&format!("{COOKIE_NAME}=")));
        assert!(second
            .to_str()
            .unwrap()
            .starts_with(&format!("{COOKIE_NAME}=")));
        assert!(!first.to_str().unwrap().contains("_u_"));
        assert!(!second.to_str().unwrap().contains("_s_"));
    }
}
