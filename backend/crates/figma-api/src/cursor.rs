//! Opaque cursor pagination helpers (M0 scaffold extension).
//!
//! List endpoints that need to scale past the 200-row hard cap mint
//! cursors of the form `base64url(<created_at_iso>;<id_uuid>)`. The
//! cursor is opaque to clients — they pass it back verbatim on the
//! next request and the server decodes the timestamp + uuid pair to
//! continue from where the previous page left off.
//!
//! The composite `(timestamp, id)` shape mirrors each endpoint's
//! `ORDER BY` so ties on the timestamp resolve deterministically by
//! id and we never skip or repeat a row across pages.
//!
//! Used by `documents`, `notifications`, and `members` — see each
//! module for its specific column choice. Decoding failures surface
//! as `ApiError::BadRequest` so a malformed cursor produces a clean
//! 400 instead of an opaque 500.

use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use chrono::{DateTime, Utc};
use uuid::Uuid;

use crate::error::ApiError;

/// Pagination defaults shared across the three list endpoints. The
/// cap matches the legacy hard limit so existing clients passing
/// `?limit=200&` keep getting full pages without any change.
pub const DEFAULT_LIMIT: i64 = 50;
pub const MAX_LIMIT: i64 = 200;

/// Clamp a caller-supplied `?limit=` into `[1, MAX_LIMIT]`. `None`
/// becomes `DEFAULT_LIMIT`.
pub fn clamp_limit(limit: Option<i64>) -> i64 {
    limit.unwrap_or(DEFAULT_LIMIT).clamp(1, MAX_LIMIT)
}

/// Encode a `(timestamp, id)` pair into the opaque cursor string the
/// next page request will carry. RFC3339 timestamps round-trip
/// cleanly through Postgres `timestamptz`, so we can decode back
/// into the same `DateTime<Utc>` we read from the row.
pub fn encode_cursor(ts: DateTime<Utc>, id: Uuid) -> String {
    URL_SAFE_NO_PAD.encode(format!("{};{}", ts.to_rfc3339(), id))
}

/// Inverse of [`encode_cursor`]. Any decode / parse error yields
/// `ApiError::BadRequest("invalid cursor")` so the handler can
/// surface a single canonical 400 regardless of which step failed
/// — clients shouldn't be inspecting the cursor anyway.
pub fn decode_cursor(raw: &str) -> Result<(DateTime<Utc>, Uuid), ApiError> {
    let decoded = URL_SAFE_NO_PAD
        .decode(raw)
        .map_err(|_| ApiError::BadRequest("invalid cursor".into()))?;
    let s =
        std::str::from_utf8(&decoded).map_err(|_| ApiError::BadRequest("invalid cursor".into()))?;
    let (ts_s, id_s) = s
        .split_once(';')
        .ok_or_else(|| ApiError::BadRequest("invalid cursor".into()))?;
    let ts = DateTime::parse_from_rfc3339(ts_s)
        .map_err(|_| ApiError::BadRequest("invalid cursor".into()))?
        .with_timezone(&Utc);
    let id = Uuid::parse_str(id_s).map_err(|_| ApiError::BadRequest("invalid cursor".into()))?;
    Ok((ts, id))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn round_trips() {
        let ts: DateTime<Utc> = "2026-05-23T12:34:56Z".parse::<DateTime<Utc>>().unwrap();
        let id = Uuid::new_v4();
        let enc = encode_cursor(ts, id);
        let (ts2, id2) = decode_cursor(&enc).unwrap();
        assert_eq!(ts, ts2);
        assert_eq!(id, id2);
    }

    #[test]
    fn rejects_garbage() {
        assert!(decode_cursor("not-base64!!").is_err());
        assert!(decode_cursor("YWJj").is_err()); // base64 of "abc", no separator
    }
}
