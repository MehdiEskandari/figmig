//! Per-user UI-state preferences (Phase 2 of the persistence
//! pass). A single JSONB blob on `users.ui_prefs`; the frontend
//! owns the schema so adding a new persisted UI selection never
//! requires a migration.
//!
//! Two endpoints:
//!
//! * `GET /v1/me/ui-preferences` → `{ prefs: { …arbitrary keys… } }`
//!   Returns `{}` when the column is NULL (fresh user).
//!
//! * `PATCH /v1/me/ui-preferences` → 204; body
//!   `{ prefs: { … } }` SHALLOW-merges incoming keys into the
//!   stored blob. Keys with a `null` value are removed. Empty
//!   body is a no-op so the client can fire a PATCH after a
//!   debounce even when nothing changed.

use axum::extract::State;
use axum::http::StatusCode;
use axum::Json;
use figma_protocol::rest::{PatchUiPrefsRequest, UiPrefsResponse};
use serde_json::{Map as JsonMap, Value as JsonValue};

use crate::error::ApiError;
use crate::middleware::AuthClaims;
use crate::state::AppState;

pub async fn get_prefs(
    State(state): State<AppState>,
    claims: AuthClaims,
) -> Result<Json<UiPrefsResponse>, ApiError> {
    let user_id = claims.user_id()?;
    let row = sqlx::query!(r#"SELECT ui_prefs FROM users WHERE id = $1"#, user_id,)
        .fetch_optional(&state.pg)
        .await?;

    let prefs = match row.and_then(|r| r.ui_prefs) {
        Some(JsonValue::Object(map)) => map,
        // Any non-object (NULL, scalar, array — shouldn't happen
        // since only this handler writes the column) is normalized
        // to {} so the client always sees a clean object.
        _ => JsonMap::new(),
    };
    Ok(Json(UiPrefsResponse {
        prefs: JsonValue::Object(prefs),
    }))
}

pub async fn patch_prefs(
    State(state): State<AppState>,
    claims: AuthClaims,
    Json(req): Json<PatchUiPrefsRequest>,
) -> Result<StatusCode, ApiError> {
    let user_id = claims.user_id()?;

    // Accept the empty-body no-op so a debounced client can fire
    // without checking whether the user actually changed anything.
    let incoming = match req.prefs {
        JsonValue::Object(m) => m,
        JsonValue::Null => return Ok(StatusCode::NO_CONTENT),
        _ => {
            return Err(ApiError::BadRequest("prefs must be a JSON object".into()));
        }
    };
    if incoming.is_empty() {
        return Ok(StatusCode::NO_CONTENT);
    }

    // Read-modify-write in a single tx. JSONB merge is cheap, and
    // the column is per-user so contention is limited to the same
    // user's parallel tabs — `FOR UPDATE` serializes those.
    let mut tx = state.pg.begin().await?;
    let row = sqlx::query!(
        r#"SELECT ui_prefs FROM users WHERE id = $1 FOR UPDATE"#,
        user_id,
    )
    .fetch_optional(&mut *tx)
    .await?
    .ok_or(ApiError::NotFound)?;

    let mut current: JsonMap<String, JsonValue> = match row.ui_prefs {
        Some(JsonValue::Object(m)) => m,
        _ => JsonMap::new(),
    };
    for (key, value) in incoming {
        if value.is_null() {
            current.remove(&key);
        } else {
            current.insert(key, value);
        }
    }

    let merged = JsonValue::Object(current);
    sqlx::query!(
        r#"UPDATE users SET ui_prefs = $2 WHERE id = $1"#,
        user_id,
        merged,
    )
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;

    Ok(StatusCode::NO_CONTENT)
}
