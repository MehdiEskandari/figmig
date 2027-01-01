//! Email changes require the current password and proof of the new mailbox.
use crate::{
    error::ApiError,
    middleware::{check_user_rate_limit, AuthClaims},
    state::AppState,
};
use axum::{extract::State, http::StatusCode, Json};
use chrono::{DateTime, Utc};
use rand::{rngs::OsRng, Rng};
use serde::Deserialize;
use uuid::Uuid;

#[derive(Deserialize)]
pub struct Request {
    email: String,
    current_password: String,
}
#[derive(Deserialize)]
pub struct Confirm {
    code: String,
}
#[derive(sqlx::FromRow)]
struct Pending {
    old_email: String,
    new_email: String,
    code_hash: String,
    attempts: i32,
    expires_at: DateTime<Utc>,
}
fn interactive(claims: &AuthClaims) -> Result<Uuid, ApiError> {
    if claims.scopes.is_some() {
        return Err(ApiError::Forbidden);
    }
    claims.user_id()
}
fn normalize_email(value: &str) -> Result<String, ApiError> {
    let email = value.trim().to_ascii_lowercase();
    let parts: Vec<_> = email.split('@').collect();
    if email.len() > 254
        || parts.len() != 2
        || parts[0].is_empty()
        || !parts[1].contains('.')
        || parts[1].starts_with('.')
        || parts[1].ends_with('.')
        || email.chars().any(|c| c.is_whitespace() || c.is_control())
    {
        return Err(ApiError::BadRequest("Enter a valid email address".into()));
    }
    crate::email_verification::ensure_verifiable_address(&email)?;
    Ok(email)
}
fn code_matches(stored: &str, user: Uuid, code: &str) -> bool {
    if code.len() != 6 || !code.bytes().all(|c| c.is_ascii_digit()) {
        return false;
    }
    let hash = crate::tokens::sha256_hex(&format!("{user}:{code}"));
    stored.len() == hash.len()
        && stored
            .bytes()
            .zip(hash.bytes())
            .fold(0u8, |diff, (a, b)| diff | (a ^ b))
            == 0
}
pub async fn request(
    State(state): State<AppState>,
    claims: AuthClaims,
    Json(req): Json<Request>,
) -> Result<StatusCode, ApiError> {
    let id = interactive(&claims)?;
    let email = normalize_email(&req.email)?;
    check_user_rate_limit(&state.redis, id, "email_change", 1, 5).await?;
    let user = crate::users::find_by_id(&state.pg, id)
        .await?
        .ok_or(ApiError::NotFound)?;
    let hash = user
        .password_hash
        .as_deref()
        .and_then(|b| std::str::from_utf8(b).ok())
        .ok_or(ApiError::InvalidCredentials)?;
    if !state
        .hasher
        .verify(&req.current_password, hash)
        .unwrap_or(false)
    {
        return Err(ApiError::InvalidCredentials);
    }
    if user.email.eq_ignore_ascii_case(&email) {
        return Err(ApiError::BadRequest("This is already your email".into()));
    }
    crate::email_verification::ensure_issuance_ready()?;
    let exists: bool =
        sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM users WHERE email = $1::citext)")
            .bind(&email)
            .fetch_one(&state.pg)
            .await?;
    if exists {
        return Err(ApiError::Conflict("This email is already in use".into()));
    }
    let code = format!("{:06}", OsRng.gen_range(0..1_000_000u32));
    let code_hash = crate::tokens::sha256_hex(&format!("{id}:{code}"));
    sqlx::query("INSERT INTO email_change_requests (user_id,old_email,new_email,code_hash,expires_at) VALUES ($1,$2::citext,$3::citext,$4,now()+interval '15 minutes') ON CONFLICT (user_id) DO UPDATE SET old_email=EXCLUDED.old_email,new_email=EXCLUDED.new_email,code_hash=EXCLUDED.code_hash,attempts=0,expires_at=EXCLUDED.expires_at,created_at=now()")
        .bind(id).bind(&user.email).bind(&email).bind(&code_hash).execute(&state.pg).await?;
    let body = format!("Your Figmig email change code is {code}.\n\nIt expires in 15 minutes. If you did not request this change, ignore this email. Your current email stays unchanged until confirmation.");
    if crate::email::send(crate::email::Email {
        to: &email,
        subject: "Confirm your new Figmig email",
        body_text: &body,
        body_html: None,
    })
    .await
    .is_err()
    {
        sqlx::query("DELETE FROM email_change_requests WHERE user_id=$1 AND code_hash=$2")
            .bind(id)
            .bind(code_hash)
            .execute(&state.pg)
            .await?;
        return Err(ApiError::ServiceUnavailable(
            "Could not send confirmation email. Your email has not changed.".into(),
        ));
    }
    Ok(StatusCode::NO_CONTENT)
}
pub async fn confirm(
    State(state): State<AppState>,
    claims: AuthClaims,
    Json(req): Json<Confirm>,
) -> Result<StatusCode, ApiError> {
    let id = interactive(&claims)?;
    check_user_rate_limit(&state.redis, id, "email_change_confirm", 10, 30).await?;
    let mut tx = state.pg.begin().await?;
    let current: String =
        sqlx::query_scalar("SELECT email::text FROM users WHERE id=$1 FOR UPDATE")
            .bind(id)
            .fetch_optional(&mut *tx)
            .await?
            .ok_or(ApiError::NotFound)?;
    let pending = sqlx::query_as::<_,Pending>("SELECT old_email::text,new_email::text,code_hash,attempts,expires_at FROM email_change_requests WHERE user_id=$1 FOR UPDATE").bind(id).fetch_optional(&mut *tx).await?.ok_or_else(||ApiError::BadRequest("Request a new confirmation code".into()))?;
    if pending.expires_at <= Utc::now()
        || pending.attempts >= 5
        || !current.eq_ignore_ascii_case(&pending.old_email)
    {
        return Err(ApiError::BadRequest(
            "Code expired. Request a new code.".into(),
        ));
    }
    if !code_matches(&pending.code_hash, id, req.code.trim()) {
        sqlx::query("UPDATE email_change_requests SET attempts=attempts+1 WHERE user_id=$1")
            .bind(id)
            .execute(&mut *tx)
            .await?;
        tx.commit().await?;
        return Err(ApiError::BadRequest("Incorrect code".into()));
    }
    if let Err(error) =
        sqlx::query("UPDATE users SET email=$2::citext,email_verified_at=now() WHERE id=$1")
            .bind(id)
            .bind(&pending.new_email)
            .execute(&mut *tx)
            .await
    {
        if error
            .as_database_error()
            .is_some_and(|e| e.is_unique_violation())
        {
            return Err(ApiError::Conflict("This email is already in use".into()));
        }
        return Err(error.into());
    }
    sqlx::query("DELETE FROM email_change_requests WHERE user_id=$1")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn addresses_are_validated_and_normalized() {
        assert_eq!(
            normalize_email(" Me@Example.com ").unwrap(),
            "me@example.com"
        );
        for value in [
            "a",
            "a@@b.com",
            "@b.com",
            "a@b",
            "a b@c.com",
            "a\n@b.com",
            "a@oauth.local",
        ] {
            assert!(normalize_email(value).is_err());
        }
    }
    #[test]
    fn codes_are_bound_to_the_account_and_exactly_six_digits() {
        let id = Uuid::new_v4();
        let hash = crate::tokens::sha256_hex(&format!("{id}:012345"));
        assert!(code_matches(&hash, id, "012345"));
        assert!(!code_matches(&hash, Uuid::new_v4(), "012345"));
        for code in ["12345", "012344", "0123450", "abcdef"] {
            assert!(!code_matches(&hash, id, code));
        }
    }
}
