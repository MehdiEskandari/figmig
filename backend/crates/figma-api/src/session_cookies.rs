//! Browser refresh-session cookie helpers.
//!
//! API clients may continue to send refresh tokens in JSON. Production
//! browsers instead receive the rotating refresh credential in an HttpOnly,
//! SameSite cookie and only keep the short-lived access JWT in tab storage.

use axum::http::header::{COOKIE, SET_COOKIE};
use axum::http::{HeaderMap, HeaderValue};
use figma_protocol::rest::TokenResponse;

use crate::error::ApiError;

const REFRESH_COOKIE: &str = "figmig_refresh";

pub fn secure_session_cookies_enabled() -> bool {
    matches!(
        std::env::var("FIGMIG_SECURE_SESSION_COOKIES")
            .unwrap_or_default()
            .trim()
            .to_ascii_lowercase()
            .as_str(),
        "1" | "true" | "yes" | "on"
    )
}

pub fn token_response(
    response: TokenResponse,
    refresh_ttl_secs: i64,
) -> Result<(HeaderMap, TokenResponse), ApiError> {
    token_response_with_policy(response, refresh_ttl_secs, secure_session_cookies_enabled())
}

fn token_response_with_policy(
    mut response: TokenResponse,
    refresh_ttl_secs: i64,
    secure: bool,
) -> Result<(HeaderMap, TokenResponse), ApiError> {
    let refresh_token = response.refresh_token.clone();
    let mut headers = HeaderMap::new();
    headers.insert(
        SET_COOKIE,
        refresh_cookie_with_policy(&refresh_token, refresh_ttl_secs.max(1), secure)?,
    );
    if secure {
        response.refresh_token.clear();
    }
    Ok((headers, response))
}

pub fn request_refresh_token<'a>(headers: &'a HeaderMap, body_token: &'a str) -> Option<&'a str> {
    let body_token = body_token.trim();
    if !body_token.is_empty() {
        return Some(body_token);
    }
    cookie_value(headers, REFRESH_COOKIE)
}

pub fn clear_refresh_cookie_headers() -> Result<HeaderMap, ApiError> {
    let mut headers = HeaderMap::new();
    headers.insert(SET_COOKIE, clear_refresh_cookie()?);
    Ok(headers)
}

pub fn insert_refresh_cookie(
    headers: &mut HeaderMap,
    refresh_token: &str,
    refresh_ttl_secs: i64,
) -> Result<(), ApiError> {
    headers.insert(
        SET_COOKIE,
        refresh_cookie(refresh_token, refresh_ttl_secs.max(1))?,
    );
    Ok(())
}

fn cookie_value<'a>(headers: &'a HeaderMap, name: &str) -> Option<&'a str> {
    headers
        .get(COOKIE)
        .and_then(|value| value.to_str().ok())
        .and_then(|raw| {
            raw.split(';').find_map(|entry| {
                let (candidate, value) = entry.trim().split_once('=')?;
                (candidate == name && !value.is_empty()).then_some(value)
            })
        })
}

fn refresh_cookie(token: &str, ttl_secs: i64) -> Result<HeaderValue, ApiError> {
    refresh_cookie_with_policy(token, ttl_secs, secure_session_cookies_enabled())
}

fn refresh_cookie_with_policy(
    token: &str,
    ttl_secs: i64,
    secure: bool,
) -> Result<HeaderValue, ApiError> {
    let secure = if secure { "; Secure" } else { "" };
    HeaderValue::from_str(&format!(
        "{REFRESH_COOKIE}={token}; Path=/v1/auth; Max-Age={ttl_secs}; HttpOnly; SameSite=Strict{secure}",
    ))
    .map_err(|error| ApiError::Internal(anyhow::anyhow!("refresh cookie: {error}")))
}

fn clear_refresh_cookie() -> Result<HeaderValue, ApiError> {
    let secure = if secure_session_cookies_enabled() {
        "; Secure"
    } else {
        ""
    };
    HeaderValue::from_str(&format!(
        "{REFRESH_COOKIE}=; Path=/v1/auth; Max-Age=0; HttpOnly; SameSite=Strict{secure}",
    ))
    .map_err(|error| ApiError::Internal(anyhow::anyhow!("clear refresh cookie: {error}")))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn request_prefers_explicit_api_token_then_cookie() {
        let mut headers = HeaderMap::new();
        headers.insert(
            COOKIE,
            HeaderValue::from_static("theme=dark; figmig_refresh=cookie-token; other=1"),
        );
        assert_eq!(
            request_refresh_token(&headers, "body-token"),
            Some("body-token")
        );
        assert_eq!(request_refresh_token(&headers, ""), Some("cookie-token"));
    }

    #[test]
    fn refresh_cookie_is_httponly_strict_and_narrowly_scoped() {
        let serialized = refresh_cookie("opaque", 600).unwrap();
        let serialized = serialized.to_str().unwrap();
        assert!(serialized.starts_with("figmig_refresh=opaque;"));
        assert!(serialized.contains("Path=/v1/auth"));
        assert!(serialized.contains("Max-Age=600"));
        assert!(serialized.contains("HttpOnly"));
        assert!(serialized.contains("SameSite=Strict"));
    }

    #[test]
    fn clearing_refresh_cookie_uses_the_same_scope() {
        let serialized = clear_refresh_cookie().unwrap();
        let serialized = serialized.to_str().unwrap();
        assert!(serialized.starts_with("figmig_refresh=;"));
        assert!(serialized.contains("Path=/v1/auth"));
        assert!(serialized.contains("Max-Age=0"));
        assert!(serialized.contains("HttpOnly"));
    }

    #[test]
    fn production_policy_redacts_refresh_body_and_sets_secure_cookie() {
        let response = TokenResponse::bearer("access".into(), 900, "refresh".into());
        let (headers, response) = token_response_with_policy(response, 3_600, true).unwrap();
        assert!(response.refresh_token.is_empty());
        let serialized = headers.get(SET_COOKIE).unwrap().to_str().unwrap();
        assert!(serialized.contains("figmig_refresh=refresh"));
        assert!(serialized.contains("; Secure"));
        assert!(!serde_json::to_string(&response)
            .unwrap()
            .contains("refresh_token"));
    }
}
