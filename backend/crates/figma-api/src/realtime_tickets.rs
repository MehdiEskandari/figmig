//! Browser-safe ticket minting for the read-only user-events WebSocket.

use axum::extract::State;
use axum::http::{header::CACHE_CONTROL, HeaderMap, HeaderValue};
use axum::Json;
use base64::Engine;
use rand::rngs::OsRng;
use rand::RngCore;
use serde::Serialize;

use crate::error::ApiError;
use crate::middleware::{require_scope, AuthClaims};
use crate::state::AppState;

const TICKET_PREFIX: &str = "fmue_";
const TICKET_BYTES: usize = 32;
/// Kept deliberately below normal access-token lifetimes.  It only needs to
/// survive one REST round trip followed by one WebSocket handshake.
pub const USER_EVENTS_TICKET_TTL_SECS: u64 = 30;
const MAX_COLLISION_RETRIES: usize = 3;

#[derive(Debug, Serialize)]
pub struct UserEventsTicketResponse {
    pub ticket: String,
    pub expires_in: u64,
}

fn mint_ticket_secret() -> String {
    let mut bytes = [0_u8; TICKET_BYTES];
    OsRng.fill_bytes(&mut bytes);
    format!(
        "{TICKET_PREFIX}{}",
        base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(bytes)
    )
}

/// Exchange an authenticated REST request for one single-purpose, single-use
/// user-events ticket.  The access JWT never enters a URL or proxy access log.
pub async fn mint_user_events_ticket(
    State(state): State<AppState>,
    claims: AuthClaims,
) -> Result<(HeaderMap, Json<UserEventsTicketResponse>), ApiError> {
    require_scope(&claims, "current_user:read")?;
    let user_id = claims.user_id()?;

    for _ in 0..MAX_COLLISION_RETRIES {
        let ticket = mint_ticket_secret();
        let stored = figma_storage::security_tickets::store_user_events_ticket(
            &state.redis,
            &ticket,
            user_id,
            USER_EVENTS_TICKET_TTL_SECS,
        )
        .await
        .map_err(ApiError::Internal)?;
        if stored {
            let mut headers = HeaderMap::new();
            headers.insert(CACHE_CONTROL, HeaderValue::from_static("private, no-store"));
            return Ok((
                headers,
                Json(UserEventsTicketResponse {
                    ticket,
                    expires_in: USER_EVENTS_TICKET_TTL_SECS,
                }),
            ));
        }
    }

    Err(ApiError::Internal(anyhow::anyhow!(
        "could not allocate a unique user-events ticket"
    )))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ticket_is_url_safe_and_high_entropy() {
        let ticket = mint_ticket_secret();
        assert!(ticket.starts_with(TICKET_PREFIX));
        assert_eq!(ticket.len(), TICKET_PREFIX.len() + 43);
        assert!(ticket
            .chars()
            .all(|ch| ch.is_ascii_alphanumeric() || matches!(ch, '_' | '-')));
    }
}
