//! Per-user notification *preferences* (separate from the feed in
//! `notifications.rs`). Keys are free-form dotted identifiers
//! (e.g. `"email.comments"`, `"email.mentions"`); the frontend
//! owns the catalog. Rows default to `enabled = TRUE`, and an
//! absent row is treated by the client as enabled — so we only
//! ever persist explicit choices.
//!
//! Two endpoints:
//!
//! * `GET  /v1/me/notification-prefs` → `{ prefs: { key: bool, … } }`
//! * `PATCH /v1/me/notification-prefs` → 204; body
//!   `{ prefs: { key: bool, … } }` upserts each pair in a single
//!   transaction.

use axum::extract::State;
use axum::http::StatusCode;
use axum::Json;
use figma_protocol::rest::{NotificationPrefsResponse, PatchNotificationPrefsRequest};
use std::collections::HashMap;

use crate::error::ApiError;
use crate::middleware::AuthClaims;
use crate::state::AppState;

pub async fn get_prefs(
    State(state): State<AppState>,
    claims: AuthClaims,
) -> Result<Json<NotificationPrefsResponse>, ApiError> {
    let user_id = claims.user_id()?;
    let rows = sqlx::query!(
        r#"
        SELECT key, enabled
        FROM user_notification_prefs
        WHERE user_id = $1
        "#,
        user_id,
    )
    .fetch_all(&state.pg)
    .await?;

    let mut prefs: HashMap<String, bool> = HashMap::with_capacity(rows.len());
    for row in rows {
        prefs.insert(row.key, row.enabled);
    }
    Ok(Json(NotificationPrefsResponse { prefs }))
}

pub async fn patch_prefs(
    State(state): State<AppState>,
    claims: AuthClaims,
    Json(req): Json<PatchNotificationPrefsRequest>,
) -> Result<StatusCode, ApiError> {
    let user_id = claims.user_id()?;

    // Empty body is a no-op — accept it so the client can fire a
    // PATCH after a debounce even when nothing changed.
    if req.prefs.is_empty() {
        return Ok(StatusCode::NO_CONTENT);
    }

    // Single TX so a multi-key PATCH is atomic.
    let mut tx = state.pg.begin().await?;
    for (key, enabled) in &req.prefs {
        sqlx::query!(
            r#"
            INSERT INTO user_notification_prefs (user_id, key, enabled, updated_at)
            VALUES ($1, $2, $3, now())
            ON CONFLICT (user_id, key) DO UPDATE
              SET enabled    = EXCLUDED.enabled,
                  updated_at = now()
            "#,
            user_id,
            key,
            enabled,
        )
        .execute(&mut *tx)
        .await?;
    }
    tx.commit().await?;

    Ok(StatusCode::NO_CONTENT)
}
