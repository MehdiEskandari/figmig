//! `ApiError` — the single error type produced by every handler.

use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::Json;
use figma_protocol::rest::ErrorResponse;

#[derive(Debug, thiserror::Error)]
pub enum ApiError {
    #[error("invalid credentials")]
    InvalidCredentials,

    #[error("invalid refresh token")]
    InvalidRefreshToken,

    #[error("missing or malformed authorization")]
    MissingAuth,

    #[error("invalid token")]
    InvalidToken,

    #[error("not found")]
    NotFound,

    #[error("forbidden")]
    Forbidden,

    #[error("conflict: {0}")]
    Conflict(String),

    #[error("rate limited")]
    RateLimited,

    /// M16.x: per-IP / per-email auth rate limit triggered. Carries a
    /// caller-visible message + the conservative retry-after estimate
    /// (seconds until the soonest bucket rolls over) so the response
    /// body can include `retry_after_seconds`.
    #[error("too many requests: {0}")]
    TooManyRequests(String, u64),

    #[error("bad request: {0}")]
    BadRequest(String),

    /// Returned when a required downstream is unreachable or has no
    /// candidates available — e.g. no live realtime nodes in the
    /// requested pool. Mapped to HTTP 503.
    #[error("service unavailable: {0}")]
    ServiceUnavailable(String),

    /// M14.10: the workspace's plan caps this operation. Mapped to
    /// HTTP 402 Payment Required so a client can show an upgrade
    /// affordance distinct from a generic 403 forbidden.
    #[error("plan limit exceeded: {0}")]
    PlanLimitExceeded(String),

    /// M14.7: password verified but the user has 2FA enabled and
    /// the request didn't include a valid totp code (or it was
    /// missing). Distinct code so the login UI can re-prompt for
    /// the second factor without confusing the user with the
    /// generic "wrong password" message.
    #[error("two-factor code required")]
    TotpRequired,
    #[error("two-factor code invalid")]
    TotpInvalid,

    #[error("internal error")]
    Internal(#[from] anyhow::Error),
}

impl ApiError {
    fn parts(&self) -> (StatusCode, &'static str) {
        match self {
            Self::InvalidCredentials => (StatusCode::UNAUTHORIZED, "invalid_credentials"),
            Self::InvalidRefreshToken => (StatusCode::UNAUTHORIZED, "invalid_refresh_token"),
            Self::MissingAuth => (StatusCode::UNAUTHORIZED, "missing_authorization"),
            Self::InvalidToken => (StatusCode::UNAUTHORIZED, "invalid_token"),
            Self::NotFound => (StatusCode::NOT_FOUND, "not_found"),
            Self::Forbidden => (StatusCode::FORBIDDEN, "forbidden"),
            Self::Conflict(_) => (StatusCode::CONFLICT, "conflict"),
            Self::RateLimited => (StatusCode::TOO_MANY_REQUESTS, "rate_limited"),
            Self::TooManyRequests(_, _) => (StatusCode::TOO_MANY_REQUESTS, "rate_limited"),
            Self::BadRequest(_) => (StatusCode::BAD_REQUEST, "bad_request"),
            Self::ServiceUnavailable(_) => (StatusCode::SERVICE_UNAVAILABLE, "service_unavailable"),
            Self::PlanLimitExceeded(_) => (StatusCode::PAYMENT_REQUIRED, "plan_limit_exceeded"),
            Self::TotpRequired => (StatusCode::UNAUTHORIZED, "totp_required"),
            Self::TotpInvalid => (StatusCode::UNAUTHORIZED, "totp_invalid"),
            Self::Internal(_) => (StatusCode::INTERNAL_SERVER_ERROR, "internal_error"),
        }
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        let (status, code) = self.parts();
        if let Self::Internal(error) = &self {
            tracing::error!(%error, "internal server error");
        }
        // `TooManyRequests` has a richer body shape than the standard
        // `{code,message}` so the client can show a sensible
        // "try again in N seconds" message without parsing prose.
        if let Self::TooManyRequests(message, retry_after_seconds) = &self {
            let body = serde_json::json!({
                "code": code,
                "message": message,
                "retry_after_seconds": *retry_after_seconds,
            });
            return (status, Json(body)).into_response();
        }
        let message = match &self {
            Self::Internal(_) => "internal error".to_string(),
            other => other.to_string(),
        };
        (status, Json(ErrorResponse::new(code, message))).into_response()
    }
}

impl From<sqlx::Error> for ApiError {
    fn from(error: sqlx::Error) -> Self {
        Self::Internal(anyhow::Error::new(error))
    }
}
