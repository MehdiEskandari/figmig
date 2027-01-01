//! Opt-in Community identity. Never expose email, settings, or private files.
use crate::{error::ApiError, middleware::AuthClaims, state::AppState};
use axum::{
    extract::{Path, State},
    Json,
};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Serialize, sqlx::FromRow)]
pub struct PublicProfile {
    pub handle: String,
    pub display_name: String,
    pub avatar_url: Option<String>,
}
#[derive(Deserialize)]
pub struct ClaimProfile {
    pub handle: String,
}

fn normalize_handle(value: &str) -> Result<String, ApiError> {
    let handle = value.trim().to_ascii_lowercase();
    if handle.is_empty()
        || handle.len() > 15
        || !handle
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || c == b'_')
    {
        return Err(ApiError::BadRequest(
            "Use 1–15 letters, numbers, or underscores".into(),
        ));
    }
    Ok(handle)
}
async fn profile_for_user(state: &AppState, id: Uuid) -> Result<Option<PublicProfile>, ApiError> {
    Ok(sqlx::query_as::<_, PublicProfile>(
        "SELECT p.handle, u.display_name, u.avatar_url FROM community_profiles p JOIN users u ON u.id = p.user_id WHERE p.user_id = $1 AND u.disabled_at IS NULL"
    ).bind(id).fetch_optional(&state.pg).await?)
}
pub async fn mine(
    State(state): State<AppState>,
    claims: AuthClaims,
) -> Result<Json<Option<PublicProfile>>, ApiError> {
    crate::middleware::require_scope(&claims, "current_user:read")?;
    Ok(Json(profile_for_user(&state, claims.user_id()?).await?))
}
pub async fn claim(
    State(state): State<AppState>,
    claims: AuthClaims,
    Json(req): Json<ClaimProfile>,
) -> Result<Json<PublicProfile>, ApiError> {
    // Publishing requires an interactive session, not a PAT.
    if claims.scopes.is_some() {
        return Err(ApiError::Forbidden);
    }
    let id = claims.user_id()?;
    let handle = normalize_handle(&req.handle)?;
    if let Some(existing) = profile_for_user(&state, id).await? {
        if existing.handle == handle {
            return Ok(Json(existing));
        }
        return Err(ApiError::Conflict(
            "You already have a Community profile".into(),
        ));
    }
    let result = sqlx::query("INSERT INTO community_profiles (user_id, handle) VALUES ($1, $2)")
        .bind(id)
        .bind(&handle)
        .execute(&state.pg)
        .await;
    if let Err(error) = result {
        if error
            .as_database_error()
            .is_some_and(|e| e.is_unique_violation())
        {
            return Err(ApiError::Conflict("This handle is already taken".into()));
        }
        return Err(error.into());
    }
    Ok(Json(
        profile_for_user(&state, id)
            .await?
            .ok_or(ApiError::NotFound)?,
    ))
}
pub async fn public_profile(
    State(state): State<AppState>,
    Path(handle): Path<String>,
) -> Result<Json<PublicProfile>, ApiError> {
    let handle = normalize_handle(&handle)?;
    let profile = sqlx::query_as::<_, PublicProfile>(
        "SELECT p.handle, u.display_name, u.avatar_url FROM community_profiles p JOIN users u ON u.id = p.user_id WHERE p.handle = $1 AND u.disabled_at IS NULL"
    ).bind(handle).fetch_optional(&state.pg).await?.ok_or(ApiError::NotFound)?;
    Ok(Json(profile))
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn handles_are_canonical_and_bounded() {
        assert_eq!(normalize_handle(" My_Name9 ").unwrap(), "my_name9");
        for invalid in [
            "",
            " ",
            "x/y",
            "<script>",
            "méhdi",
            "a.b",
            "abcdefghijklmnop",
        ] {
            assert!(normalize_handle(invalid).is_err(), "{invalid}");
        }
    }
    #[test]
    fn public_projection_has_no_private_fields() {
        let value = serde_json::to_value(PublicProfile {
            handle: "test".into(),
            display_name: "Test".into(),
            avatar_url: None,
        })
        .unwrap();
        assert_eq!(value.as_object().unwrap().len(), 3);
        assert!(value.get("email").is_none());
        assert!(value.get("user_id").is_none());
    }
}
