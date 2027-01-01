//! Document ACL CRUD — share / unshare.

use axum::extract::{Path, State};
use axum::http::header::{CACHE_CONTROL, SET_COOKIE};
use axum::http::{HeaderMap, StatusCode};
use axum::Json;
use chrono::{DateTime, Utc};
use figma_domain::documents::{AclPrincipalType, DocRole};
use figma_protocol::rest::{
    BulkShareRequest, BulkShareResponse, ShareEntryResponse, ShareListResponse, UpsertShareRequest,
};
use figma_storage::{
    email_delivery::{record_acceptance, EmailAcceptance},
    PgPool,
};
use uuid::Uuid;

use crate::audit;
use crate::document_access_events::{publish_document_access_events, DocumentAccessChange};
use crate::error::ApiError;
use crate::middleware::AuthClaims;
use crate::permissions::{parse_doc_role, require_document_role};
use crate::state::AppState;

pub async fn list_share(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(document_id): Path<Uuid>,
) -> Result<Json<ShareListResponse>, ApiError> {
    let user_id = claims.user_id()?;
    require_document_role(&state.pg, user_id, document_id, DocRole::Editor).await?;
    let rows = repo::list(&state.pg, document_id).await?;
    let shares = rows.into_iter().map(into_list_dto).collect();
    Ok(Json(ShareListResponse { shares }))
}

pub async fn upsert_share(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(document_id): Path<Uuid>,
    Json(req): Json<UpsertShareRequest>,
) -> Result<(StatusCode, Json<ShareEntryResponse>), ApiError> {
    let user_id = claims.user_id()?;
    crate::middleware::require_scope(&claims, "share:write")?;
    require_document_role(&state.pg, user_id, document_id, DocRole::Owner).await?;
    let principal_type: AclPrincipalType = req.principal_type.parse().map_err(|_| {
        ApiError::BadRequest(format!("invalid principal_type: {}", req.principal_type))
    })?;
    let role = parse_doc_role(&req.role)?;
    let (row, newly_granted) = repo::upsert(
        &state.pg,
        document_id,
        principal_type,
        req.principal_id,
        role,
    )
    .await?;

    // M13.17: emit a notification for the recipient. Best-effort —
    // a logging failure here must not roll back the share.
    if principal_type == AclPrincipalType::User {
        if let Err(err) = emit_share_notification(&state, user_id, &row, newly_granted).await {
            tracing::warn!(?err, "share notification emit failed");
        }
    }

    figma_observability::audit::record_security_event(figma_observability::audit::SecurityEvent {
        action: "share.granted",
        actor_user_id: Some(user_id),
        target: Some(format!(
            "doc={}, principal={}",
            document_id, req.principal_id
        )),
        note: Some(&row.role),
    });
    figma_observability::audit::count_event_kind(
        "figma_share_granted_total",
        "role",
        row.role.clone(),
    );

    if let Err(e) = audit::record(
        &state.pg,
        state.nats.as_ref(),
        row.workspace_id,
        Some(user_id),
        "share.granted",
        "document",
        Some(document_id),
        Some(&format!("role={}", row.role)),
    )
    .await
    {
        tracing::warn!(error = ?e, "audit log write failed");
    }

    if principal_type == AclPrincipalType::User {
        publish_document_access_events(
            &state,
            "access_changed",
            row.workspace_id,
            user_id,
            [DocumentAccessChange::direct(
                document_id,
                req.principal_id,
                Some(&row.role),
            )],
        )
        .await;
    }

    Ok((StatusCode::CREATED, Json(into_dto(row))))
}

/// Look up the actor + document names, then fan out the notification.
/// Returns Ok(()) on any soft failure path (e.g. self-share, missing
/// row) so the caller can treat this as best-effort.
async fn emit_share_notification(
    state: &AppState,
    actor_user_id: Uuid,
    share: &ShareRow,
    send_invite_email: bool,
) -> Result<(), ApiError> {
    if share.principal_id == actor_user_id {
        return Ok(());
    }
    let actor = sqlx::query_as::<_, (String, Option<String>)>(
        r#"SELECT display_name, avatar_url FROM users WHERE id = $1"#,
    )
    .bind(actor_user_id)
    .fetch_optional(&state.pg)
    .await?;
    let doc = sqlx::query_as::<_, (String, Option<String>, DateTime<Utc>)>(
        r#"
        SELECT name, thumbnail_url, updated_at
        FROM documents
        WHERE id = $1 AND deleted_at IS NULL
        "#,
    )
    .bind(share.document_id)
    .fetch_optional(&state.pg)
    .await?;
    let (Some(actor), Some(doc)) = (actor, doc) else {
        return Ok(());
    };
    crate::notifications::notify_document_shared(
        state,
        share.principal_id,
        actor_user_id,
        share.document_id,
        &actor.0,
        &doc.0,
        &share.role,
    )
    .await?;

    if send_invite_email {
        let recipient =
            sqlx::query_scalar::<_, String>(r#"SELECT email::text FROM users WHERE id = $1"#)
                .bind(share.principal_id)
                .fetch_optional(&state.pg)
                .await?;
        if let Some(recipient) = recipient {
            let base = email_external_base_url();
            let document_url = format!("{base}/design/?doc={}", share.document_id);
            let avatar_url = public_email_asset_url(actor.1.as_deref(), &base);
            let thumbnail_url = public_email_asset_url(doc.1.as_deref(), &base);
            let last_edited_label = last_edited_label(doc.2);
            let rendered = crate::email::document_invite(crate::email::DocumentInviteTemplate {
                inviter_name: &actor.0,
                document_name: &doc.0,
                document_url: &document_url,
                inviter_avatar_url: avatar_url.as_deref(),
                thumbnail_url: thumbnail_url.as_deref(),
                last_edited_label: &last_edited_label,
                home_url: &base,
            });
            match crate::email::send(crate::email::Email {
                to: &recipient,
                subject: &rendered.subject,
                body_text: &rendered.body_text,
                body_html: Some(&rendered.body_html),
            })
            .await
            {
                Ok(receipt) => {
                    let acceptance = EmailAcceptance {
                        flow: "document_invite",
                        source_kind: "document",
                        source_id: Some(share.document_id),
                        recipient_user_id: Some(share.principal_id),
                        recipient_domain: &receipt.recipient_domain,
                        provider: &receipt.provider,
                        provider_message_id: receipt.provider_message_id.as_deref(),
                        provider_response_code: receipt.response_code,
                        accepted_at: receipt.accepted_at,
                    };
                    if let Err(err) = record_acceptance(&state.pg, &acceptance).await {
                        tracing::warn!(
                            target: "figma_api::share",
                            document_id = %share.document_id,
                            recipient_user_id = %share.principal_id,
                            provider = %receipt.provider,
                            provider_message_id = %receipt.provider_message_id.as_deref().unwrap_or(""),
                            error = %err,
                            "document invite acceptance receipt persistence failed",
                        );
                    }
                }
                Err(err) => {
                    tracing::warn!(
                        target: "figma_api::share",
                        document_id = %share.document_id,
                        recipient_user_id = %share.principal_id,
                        error = %err,
                        "document invite email dispatch failed",
                    );
                }
            }
        }
    }

    Ok(())
}

fn email_external_base_url() -> String {
    std::env::var("FIGMA_EXTERNAL_BASE_URL")
        .unwrap_or_else(|_| "http://127.0.0.1:8123".to_string())
        .trim_end_matches('/')
        .to_string()
}

fn public_email_asset_url(raw: Option<&str>, external_base: &str) -> Option<String> {
    let raw = raw.map(str::trim).filter(|value| !value.is_empty())?;
    let candidate = if raw.starts_with('/') {
        format!("{external_base}{raw}")
    } else {
        raw.to_string()
    };
    let parsed = reqwest::Url::parse(&candidate).ok()?;
    if !matches!(parsed.scheme(), "http" | "https") {
        return None;
    }
    let host = parsed.host_str()?;
    if email_asset_host_is_internal(host) {
        return None;
    }
    Some(candidate)
}

fn email_asset_host_is_internal(host: &str) -> bool {
    let normalized = host.trim().trim_end_matches('.').to_ascii_lowercase();
    if normalized == "localhost"
        || normalized.ends_with(".localhost")
        || normalized.ends_with(".local")
        || normalized.ends_with(".internal")
    {
        return true;
    }

    match normalized.parse::<std::net::IpAddr>() {
        Ok(std::net::IpAddr::V4(address)) => {
            address.is_loopback()
                || address.is_private()
                || address.is_link_local()
                || address.is_unspecified()
                || address.is_broadcast()
                || address.is_multicast()
        }
        Ok(std::net::IpAddr::V6(address)) => {
            address.is_loopback()
                || address.is_unique_local()
                || address.is_unicast_link_local()
                || address.is_unspecified()
                || address.is_multicast()
        }
        Err(_) => false,
    }
}

fn last_edited_label(updated_at: DateTime<Utc>) -> String {
    let elapsed = Utc::now().signed_duration_since(updated_at);
    let seconds = elapsed.num_seconds().max(0);
    if seconds < 60 {
        return "Last edited just now".to_string();
    }
    let minutes = seconds / 60;
    if minutes < 60 {
        return format!(
            "Last edited {minutes} minute{} ago",
            if minutes == 1 { "" } else { "s" }
        );
    }
    let hours = minutes / 60;
    if hours < 24 {
        return format!(
            "Last edited {hours} hour{} ago",
            if hours == 1 { "" } else { "s" }
        );
    }
    let days = hours / 24;
    format!(
        "Last edited {days} day{} ago",
        if days == 1 { "" } else { "s" }
    )
}

pub async fn delete_share(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path((document_id, principal_id)): Path<(Uuid, Uuid)>,
) -> Result<StatusCode, ApiError> {
    let user_id = claims.user_id()?;
    // Self-revoke ("decline an invite") is always allowed regardless
    // of role — the sharee chooses to leave a doc they were invited
    // to. Anyone else removing a principal still needs Owner.
    if principal_id != user_id {
        require_document_role(&state.pg, user_id, document_id, DocRole::Owner).await?;
    }
    // MVP: principal_type is always 'user' (only kind supported by schema).
    // Resolve workspace_id from the document before the delete so the
    // audit row reflects the doc's home workspace.
    let doc_ws = sqlx::query!(
        r#"SELECT workspace_id FROM documents WHERE id = $1 AND deleted_at IS NULL"#,
        document_id,
    )
    .fetch_optional(&state.pg)
    .await?;
    let deleted =
        repo::delete(&state.pg, document_id, AclPrincipalType::User, principal_id).await?;
    let action = if principal_id == user_id {
        "share.self_left"
    } else {
        "share.revoked"
    };
    figma_observability::audit::record_security_event(figma_observability::audit::SecurityEvent {
        action,
        actor_user_id: Some(user_id),
        target: Some(format!("doc={document_id}, principal={principal_id}")),
        note: None,
    });
    figma_observability::audit::count_event("figma_share_revoked_total");

    if let Some(ws) = doc_ws {
        if let Err(e) = audit::record(
            &state.pg,
            state.nats.as_ref(),
            ws.workspace_id,
            Some(user_id),
            "share.revoked",
            "document",
            Some(document_id),
            None,
        )
        .await
        {
            tracing::warn!(error = ?e, "audit log write failed");
        }
        if deleted {
            publish_document_access_events(
                &state,
                "access_removed",
                ws.workspace_id,
                user_id,
                [DocumentAccessChange::direct(
                    document_id,
                    principal_id,
                    None,
                )],
            )
            .await;
        }
    }

    Ok(StatusCode::NO_CONTENT)
}

// ── Repo ───────────────────────────────────────────────────────────────────

#[derive(sqlx::FromRow)]
pub(crate) struct ShareRow {
    pub document_id: Uuid,
    pub workspace_id: Uuid,
    pub principal_type: String,
    pub principal_id: Uuid,
    pub role: String,
    pub added_at: DateTime<Utc>,
}

/// Augmented row used by the list query — joins user metadata when
/// the principal is a user. M13.18: needed so the share modal can
/// show "Alice Demo <alice@figma.local>" instead of a raw UUID.
pub(crate) struct ShareListRow {
    pub document_id: Uuid,
    pub workspace_id: Uuid,
    pub principal_type: String,
    pub principal_id: Uuid,
    pub role: String,
    pub added_at: DateTime<Utc>,
    pub display_name: Option<String>,
    pub email: Option<String>,
}

pub(crate) mod repo {
    use super::*;

    pub async fn list(pool: &PgPool, document_id: Uuid) -> Result<Vec<ShareListRow>, ApiError> {
        Ok(sqlx::query_as!(
            ShareListRow,
            r#"
            SELECT a.document_id, a.workspace_id, a.principal_type,
                   a.principal_id, a.role, a.added_at,
                   u.display_name AS "display_name?: String",
                   u.email::text AS "email?: String"
            FROM document_acl a
            LEFT JOIN users u
                   ON a.principal_type = 'user'
                  AND u.id = a.principal_id
            WHERE a.document_id = $1
            ORDER BY a.added_at ASC
            "#,
            document_id
        )
        .fetch_all(pool)
        .await?)
    }

    pub async fn upsert(
        pool: &PgPool,
        document_id: Uuid,
        principal_type: AclPrincipalType,
        principal_id: Uuid,
        role: DocRole,
    ) -> Result<(ShareRow, bool), ApiError> {
        // Lookup workspace_id from the document so the caller can't lie.
        let doc = sqlx::query!(
            r#"SELECT workspace_id FROM documents WHERE id = $1 AND deleted_at IS NULL"#,
            document_id
        )
        .fetch_optional(pool)
        .await?
        .ok_or(ApiError::NotFound)?;

        let inserted = sqlx::query_as::<_, ShareRow>(
            r#"
            INSERT INTO document_acl (workspace_id, document_id, principal_type, principal_id, role)
            VALUES ($1, $2, $3, $4, $5)
            ON CONFLICT (document_id, principal_type, principal_id)
            DO NOTHING
            RETURNING document_id, workspace_id, principal_type, principal_id, role, added_at
            "#,
        )
        .bind(doc.workspace_id)
        .bind(document_id)
        .bind(principal_type.as_str())
        .bind(principal_id)
        .bind(role.as_str())
        .fetch_optional(pool)
        .await?;

        if let Some(row) = inserted {
            return Ok((row, true));
        }

        sqlx::query(
            r#"
            UPDATE document_acl
            SET role = $4
            WHERE document_id = $1 AND principal_type = $2 AND principal_id = $3
            "#,
        )
        .bind(document_id)
        .bind(principal_type.as_str())
        .bind(principal_id)
        .bind(role.as_str())
        .execute(pool)
        .await?;

        let row = sqlx::query_as!(
            ShareRow,
            r#"
            SELECT document_id, workspace_id, principal_type, principal_id, role, added_at
            FROM document_acl
            WHERE document_id = $1 AND principal_type = $2 AND principal_id = $3
            "#,
            document_id,
            principal_type.as_str(),
            principal_id
        )
        .fetch_one(pool)
        .await?;
        Ok((row, false))
    }

    pub async fn delete(
        pool: &PgPool,
        document_id: Uuid,
        principal_type: AclPrincipalType,
        principal_id: Uuid,
    ) -> Result<bool, ApiError> {
        let result = sqlx::query!(
            r#"
            DELETE FROM document_acl
            WHERE document_id = $1 AND principal_type = $2 AND principal_id = $3
            "#,
            document_id,
            principal_type.as_str(),
            principal_id
        )
        .execute(pool)
        .await?;
        Ok(result.rows_affected() > 0)
    }
}

fn into_dto(row: ShareRow) -> ShareEntryResponse {
    ShareEntryResponse {
        document_id: row.document_id,
        workspace_id: row.workspace_id,
        principal_type: row.principal_type,
        principal_id: row.principal_id,
        role: row.role,
        added_at: row.added_at,
        display_name: None,
        email: None,
    }
}

fn into_list_dto(row: ShareListRow) -> ShareEntryResponse {
    ShareEntryResponse {
        document_id: row.document_id,
        workspace_id: row.workspace_id,
        principal_type: row.principal_type,
        principal_id: row.principal_id,
        role: row.role,
        added_at: row.added_at,
        display_name: row.display_name,
        email: row.email,
    }
}

// ── Bulk grant (M16+) ──────────────────────────────────────────────────────
//
// Single-tx variant of `upsert_share` that takes up to 50 (principal,
// role) pairs in one call so the share modal can invite a batch
// without N HTTP round-trips. Self-shares are silently skipped (the
// caller is already the owner). Returns counts so the UI can render
// "added 4 / updated 1 / skipped 0" without re-fetching the ACL list.

const BULK_SHARE_MAX_GRANTS: usize = 50;

pub async fn bulk_grant_share(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(document_id): Path<Uuid>,
    Json(req): Json<BulkShareRequest>,
) -> Result<(StatusCode, Json<BulkShareResponse>), ApiError> {
    let user_id = claims.user_id()?;
    // Match the single-share upsert: Owner-only.
    require_document_role(&state.pg, user_id, document_id, DocRole::Owner).await?;

    if req.grants.is_empty() {
        return Err(ApiError::BadRequest("grants must be non-empty".into()));
    }
    if req.grants.len() > BULK_SHARE_MAX_GRANTS {
        return Err(ApiError::BadRequest(format!(
            "grants exceeds max of {BULK_SHARE_MAX_GRANTS}"
        )));
    }

    // Pre-parse + pre-validate everything before opening the tx so a
    // malformed entry can't leave the DB half-updated.
    let mut parsed: Vec<(AclPrincipalType, Uuid, DocRole)> = Vec::with_capacity(req.grants.len());
    for grant in &req.grants {
        if grant.principal_type != "user" {
            return Err(ApiError::BadRequest(format!(
                "invalid principal_type: {} (only 'user' is supported)",
                grant.principal_type
            )));
        }
        let principal_type: AclPrincipalType = grant.principal_type.parse().map_err(|_| {
            ApiError::BadRequest(format!("invalid principal_type: {}", grant.principal_type))
        })?;
        let role = parse_doc_role(&grant.role)?;
        if !matches!(role, DocRole::Viewer | DocRole::Editor) {
            return Err(ApiError::BadRequest(format!(
                "invalid role: {} (expected viewer or editor)",
                grant.role
            )));
        }
        parsed.push((principal_type, grant.principal_id, role));
    }

    // Resolve workspace_id once for the doc so each acl row + each
    // audit entry agrees on tenancy.
    let doc = sqlx::query!(
        r#"SELECT workspace_id FROM documents WHERE id = $1 AND deleted_at IS NULL"#,
        document_id,
    )
    .fetch_optional(&state.pg)
    .await?
    .ok_or(ApiError::NotFound)?;
    let workspace_id = doc.workspace_id;

    let mut tx = state.pg.begin().await?;

    let mut granted_count: i64 = 0;
    let mut updated_count: i64 = 0;
    let mut skipped_count: i64 = 0;

    // Track grants that actually landed so we can audit / notify /
    // count outside the tx — keep transaction time short.
    let mut effective: Vec<(Uuid, String, bool)> = Vec::new();

    for (principal_type, principal_id, role) in &parsed {
        // Self-share: caller is already the doc owner per the gate
        // above; silently skip so the UI can pass the full set
        // without filtering.
        if *principal_id == user_id {
            skipped_count += 1;
            continue;
        }

        // Reject obviously bogus principal_ids (unknown users) so
        // the activity feed stays clean. A future principal-kind
        // (group, org) would relax this branch.
        let user_exists = sqlx::query!(
            r#"SELECT 1 AS exists FROM users WHERE id = $1"#,
            principal_id,
        )
        .fetch_optional(&mut *tx)
        .await?
        .is_some();
        if !user_exists {
            skipped_count += 1;
            continue;
        }

        // Detect existing row so we can split granted vs. updated
        // in the response. The single query!() upsert below then
        // applies the new role regardless.
        let existed = sqlx::query!(
            r#"
            SELECT 1 AS exists FROM document_acl
            WHERE document_id = $1 AND principal_type = $2 AND principal_id = $3
            "#,
            document_id,
            principal_type.as_str(),
            principal_id,
        )
        .fetch_optional(&mut *tx)
        .await?
        .is_some();

        sqlx::query!(
            r#"
            INSERT INTO document_acl
                (workspace_id, document_id, principal_type, principal_id, role)
            VALUES ($1, $2, $3, $4, $5)
            ON CONFLICT (document_id, principal_type, principal_id)
            DO UPDATE SET role = EXCLUDED.role
            "#,
            workspace_id,
            document_id,
            principal_type.as_str(),
            principal_id,
            role.as_str(),
        )
        .execute(&mut *tx)
        .await?;

        if existed {
            updated_count += 1;
        } else {
            granted_count += 1;
        }
        effective.push((*principal_id, role.as_str().to_string(), !existed));
    }

    tx.commit().await?;

    // Out-of-tx side effects: per-user audit row, counter bump, best-
    // effort recipient notification. Any failure here is logged but
    // does not roll back the share (matches `upsert_share`).
    for (principal_id, role_str, newly_granted) in &effective {
        figma_observability::audit::record_security_event(
            figma_observability::audit::SecurityEvent {
                action: "share.granted",
                actor_user_id: Some(user_id),
                target: Some(format!("doc={}, principal={}", document_id, principal_id)),
                note: Some(role_str),
            },
        );
        figma_observability::audit::count_event_kind(
            "figma_share_bulk_grant_total",
            "role",
            role_str.clone(),
        );

        if let Err(e) = audit::record(
            &state.pg,
            state.nats.as_ref(),
            workspace_id,
            Some(user_id),
            "share.granted",
            "document",
            Some(document_id),
            Some(&format!("user={},role={}", principal_id, role_str)),
        )
        .await
        {
            tracing::warn!(error = ?e, "audit log write failed");
        }

        // Best-effort: reuse the single-share notification path so
        // the recipient gets the same in-app entry they would have
        // for a per-row upsert.
        let share_row = ShareRow {
            document_id,
            workspace_id,
            principal_type: AclPrincipalType::User.as_str().to_string(),
            principal_id: *principal_id,
            role: role_str.clone(),
            added_at: Utc::now(),
        };
        if let Err(err) = emit_share_notification(&state, user_id, &share_row, *newly_granted).await
        {
            tracing::warn!(?err, "bulk share notification emit failed");
        }
    }

    publish_document_access_events(
        &state,
        "access_changed",
        workspace_id,
        user_id,
        effective.iter().map(|(principal_id, role, _)| {
            DocumentAccessChange::direct(document_id, *principal_id, Some(role))
        }),
    )
    .await;

    Ok((
        StatusCode::OK,
        Json(BulkShareResponse {
            granted_count,
            updated_count,
            skipped_count,
        }),
    ))
}

// ── Public share-link tokens (M16+) ────────────────────────────────────────
//
// Anonymous-access tokens distinct from the ACL rows above. An
// owner/editor mints a token; anyone holding the secret can preview
// the doc and trade it for a short-lived JWT scoped to the doc.
//
// Hash-at-rest: the raw token is sha256-hex'd into `token_hash`. The
// caller sees the plaintext exactly once at create time.

use base64::Engine as _;
use figma_protocol::rest::{
    CreateShareTokenRequest, CreateShareTokenResponse, SharePreviewRequest, SharePreviewResponse,
    ShareSessionRequest, ShareSessionResponse, ShareTokenEntry, ShareTokensListResponse,
};
use rand::rngs::OsRng;
use rand::RngCore;
use sha2::{Digest, Sha256};

/// `fmshr_` (figma-mig share token) prefix on every secret so
/// administrators can grep audit logs and the viewer can sanity-
/// check before sending a token to the API.
pub const SHARE_TOKEN_DISPLAY_PREFIX: &str = "fmshr_";
const SHARE_TOKEN_BYTES: usize = 32;
const SHARE_PREFIX_VISIBLE_CHARS: usize = 8;

fn require_public_share_enabled() -> Result<(), ApiError> {
    if crate::app_settings::public_share_enabled() {
        Ok(())
    } else {
        // Hide the anonymous capability entirely when invite-only beta policy
        // is active. Existing rows remain revocable through authenticated
        // management endpoints, but cannot be redeemed.
        Err(ApiError::NotFound)
    }
}

/// `POST /v1/documents/{id}/share-tokens` — owner/editor mints a
/// public share link. Returns the raw token exactly once; the DB
/// only stores `sha256_hex(token)`.
pub async fn create_share_token(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(document_id): Path<Uuid>,
    Json(req): Json<CreateShareTokenRequest>,
) -> Result<(StatusCode, Json<CreateShareTokenResponse>), ApiError> {
    require_public_share_enabled()?;
    let user_id = claims.user_id()?;
    require_document_role(&state.pg, user_id, document_id, DocRole::Editor).await?;

    let role = parse_share_token_role(&req.role)?;
    if let Some(secs) = req.expires_in_seconds {
        if secs <= 0 {
            return Err(ApiError::BadRequest(
                "expires_in_seconds must be positive".into(),
            ));
        }
    }
    let expires_at = req
        .expires_in_seconds
        .map(|secs| Utc::now() + chrono::Duration::seconds(secs));

    let token = mint_share_secret();
    let token_hash = sha256_hex(&token);
    let token_prefix = token
        .chars()
        .take(SHARE_TOKEN_DISPLAY_PREFIX.len() + SHARE_PREFIX_VISIBLE_CHARS)
        .collect::<String>();
    let id = Uuid::now_v7();

    let row = sqlx::query!(
        r#"
        INSERT INTO share_tokens
            (id, document_id, token_hash, token_prefix, role, created_by, expires_at)
        VALUES ($1, $2, $3, $4, $5, $6, $7)
        RETURNING id, token_prefix, role, created_at, expires_at
        "#,
        id,
        document_id,
        token_hash,
        token_prefix,
        role,
        user_id,
        expires_at,
    )
    .fetch_one(&state.pg)
    .await?;

    figma_observability::audit::record_security_event(figma_observability::audit::SecurityEvent {
        action: "share_token.created",
        actor_user_id: Some(user_id),
        target: Some(format!("doc={document_id}, token={}", row.id)),
        note: Some(&row.role),
    });
    figma_observability::audit::count_event_kind(
        "figma_share_token_created_total",
        "role",
        row.role.clone(),
    );

    if let Some(ws) = sqlx::query!(
        r#"SELECT workspace_id FROM documents WHERE id = $1 AND deleted_at IS NULL"#,
        document_id,
    )
    .fetch_optional(&state.pg)
    .await?
    {
        if let Err(e) = audit::record(
            &state.pg,
            state.nats.as_ref(),
            ws.workspace_id,
            Some(user_id),
            "share.public_link.created",
            "document",
            Some(document_id),
            Some(&format!("role={}", row.role)),
        )
        .await
        {
            tracing::warn!(error = ?e, "audit log write failed");
        }
    }

    Ok((
        StatusCode::CREATED,
        Json(CreateShareTokenResponse {
            id: row.id,
            token: token.clone(),
            token_prefix: row.token_prefix,
            share_url: build_share_url(&token),
            role: row.role,
            created_at: row.created_at,
            expires_at: row.expires_at,
        }),
    ))
}

/// `GET /v1/documents/{id}/share-tokens` — owner/editor lists active
/// (not-revoked, not-expired) tokens for the doc, newest first.
pub async fn list_share_tokens(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(document_id): Path<Uuid>,
) -> Result<Json<ShareTokensListResponse>, ApiError> {
    let user_id = claims.user_id()?;
    require_document_role(&state.pg, user_id, document_id, DocRole::Editor).await?;

    let rows = sqlx::query!(
        r#"
        SELECT id, token_prefix, role, created_at, expires_at
        FROM share_tokens
        WHERE document_id = $1
          AND revoked_at IS NULL
          AND (expires_at IS NULL OR expires_at > now())
        ORDER BY created_at DESC
        "#,
        document_id,
    )
    .fetch_all(&state.pg)
    .await?;

    let tokens = rows
        .into_iter()
        .map(|r| ShareTokenEntry {
            id: r.id,
            token_prefix: r.token_prefix,
            role: r.role,
            created_at: r.created_at,
            expires_at: r.expires_at,
            revoked: false,
        })
        .collect();

    Ok(Json(ShareTokensListResponse { tokens }))
}

/// `DELETE /v1/documents/{id}/share-tokens/{token_id}` — owner/editor
/// revokes a previously-issued token by stamping `revoked_at`. The
/// row stays so audit history survives.
pub async fn delete_share_token(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path((document_id, token_id)): Path<(Uuid, Uuid)>,
) -> Result<StatusCode, ApiError> {
    let user_id = claims.user_id()?;
    require_document_role(&state.pg, user_id, document_id, DocRole::Editor).await?;

    let mut tx = state.pg.begin().await?;
    let revoked = sqlx::query_as::<_, RevokedShareToken>(
        r#"
        UPDATE share_tokens AS share
        SET revoked_at = now()
        FROM documents AS document
        WHERE share.id = $1
          AND share.document_id = $2
          AND share.revoked_at IS NULL
          AND document.id = share.document_id
          AND document.deleted_at IS NULL
        RETURNING document.workspace_id
        "#,
    )
    .bind(token_id)
    .bind(document_id)
    .fetch_optional(&mut *tx)
    .await?;
    let revoked = revoked.ok_or(ApiError::NotFound)?;

    // Durable fallback is inserted in the same transaction as revocation.
    // The exact document event below is the low-latency path; if the process
    // dies before it publishes, this generic authorization event still bumps
    // the shared token subject's epoch and fences every open guest session.
    sqlx::query("SELECT enqueue_realtime_authz_invalidation($1, $2, NULL)")
        .bind(revoked.workspace_id)
        .bind(token_id)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;

    figma_observability::audit::record_security_event(figma_observability::audit::SecurityEvent {
        action: "share_token.revoked",
        actor_user_id: Some(user_id),
        target: Some(format!("doc={document_id}, token={token_id}")),
        note: None,
    });
    figma_observability::audit::count_event("figma_share_token_revoked_total");

    if let Err(e) = audit::record(
        &state.pg,
        state.nats.as_ref(),
        revoked.workspace_id,
        Some(user_id),
        "share.public_link.revoked",
        "document",
        Some(document_id),
        None,
    )
    .await
    {
        tracing::warn!(error = ?e, "audit log write failed");
    }

    publish_document_access_events(
        &state,
        "access_removed",
        revoked.workspace_id,
        user_id,
        [DocumentAccessChange::new(document_id, token_id, None)],
    )
    .await;

    Ok(StatusCode::NO_CONTENT)
}

/// `POST /v1/share/inspect` — PUBLIC. No auth header required. Hashes
/// the body-bound token, looks up an active row, and returns the
/// doc identity so the viewer can decide which doc to load.
///
/// Always returns 401 on any mismatch (unknown / revoked / expired)
/// to avoid leaking whether a given token-shape ever existed.
pub async fn share_preview(
    State(state): State<AppState>,
    Json(req): Json<SharePreviewRequest>,
) -> Result<(HeaderMap, Json<SharePreviewResponse>), ApiError> {
    require_public_share_enabled()?;
    let row = lookup_active_share(&state.pg, &req.token).await?;
    let doc = sqlx::query_as::<_, PublicShareDocument>(
        r#"
        SELECT workspace_id, project_id, name, owner_user_id, schema_version,
               created_at, updated_at, collaboration_revision, manifest_url,
               thumbnail_url, kind
        FROM documents
        WHERE id = $1 AND deleted_at IS NULL
        "#,
    )
    .bind(row.document_id)
    .fetch_optional(&state.pg)
    .await?
    .ok_or(ApiError::InvalidToken)?;

    figma_observability::audit::count_event("figma_share_token_preview_total");
    let asset_cookie = crate::job_assets::mint_share_session_cookie(
        &state,
        row.id,
        row.document_id,
        row.expires_at,
    )
    .await?;
    let mut headers = HeaderMap::new();
    headers.insert(SET_COOKIE, asset_cookie);
    headers.insert(
        CACHE_CONTROL,
        "private, no-store".parse().expect("static header"),
    );
    Ok((
        headers,
        Json(SharePreviewResponse {
            document_id: row.document_id,
            workspace_id: doc.workspace_id,
            project_id: doc.project_id,
            owner_user_id: doc.owner_user_id,
            schema_version: doc.schema_version,
            created_at: doc.created_at,
            updated_at: doc.updated_at,
            document_revision: doc.collaboration_revision,
            role: row.role,
            document_name: doc.name,
            manifest_url: doc.manifest_url,
            document_thumbnail_url: doc.thumbnail_url,
            kind: doc.kind,
        }),
    ))
}

/// `POST /v1/share/session` — PUBLIC. A valid body-bound link is exchanged
/// directly for a node-pinned realtime session. It is deliberately never
/// accepted by the normal REST `AuthClaims` extractor: public access remains
/// confined to these token-bound endpoints and the one document room.
pub async fn share_session(
    State(state): State<AppState>,
    Json(req): Json<ShareSessionRequest>,
) -> Result<Json<ShareSessionResponse>, ApiError> {
    require_public_share_enabled()?;
    let row = lookup_active_share(&state.pg, &req.token).await?;
    let doc = sqlx::query_as::<_, PublicShareSessionDocument>(
        r#"
        SELECT workspace_id, collaboration_revision
        FROM documents
        WHERE id = $1 AND deleted_at IS NULL
        "#,
    )
    .bind(row.document_id)
    .fetch_optional(&state.pg)
    .await?
    .ok_or(ApiError::InvalidToken)?;

    let route = crate::routing::resolve_route(
        &state.redis,
        &state.realtime_pool,
        &state.realtime_node_urls,
        crate::routing::SingleNodeFallback {
            node_id: &state.realtime_node_id,
            ws_url: &state.realtime_ws_url,
        },
        row.document_id,
    )
    .await?;
    let guest_id = req.guest_id.unwrap_or_else(Uuid::now_v7);
    let authz_epoch =
        figma_storage::authz::current_realtime_authz_epoch(&state.redis, doc.workspace_id, row.id)
            .await
            .map_err(ApiError::Internal)?;
    let session_token = state
        .jwt_issuer
        .issue_realtime_with_authorization_subject(
            guest_id,
            row.id,
            row.document_id,
            doc.workspace_id,
            &row.role,
            &route.node_id,
            &state.realtime_audience,
            state.realtime_ttl,
            authz_epoch,
            row.expires_at.map(|expires_at| expires_at.timestamp()),
        )
        .map_err(ApiError::Internal)?;

    figma_observability::audit::count_event("figma_share_session_minted_total");
    figma_observability::audit::count_event_kind(
        "figma_share_token_session_minted_total",
        "role",
        row.role.clone(),
    );

    Ok(Json(ShareSessionResponse {
        document_id: row.document_id,
        doc_id: row.document_id,
        workspace_id: doc.workspace_id,
        document_revision: doc.collaboration_revision,
        role: row.role,
        protocol_version: 3,
        ws_url: route.ws_url,
        token: session_token.clone(),
        guest_id,
        authorization_id: row.id,
        share_expires_at: row.expires_at,
        access_token: session_token,
        token_type: "Bearer".to_string(),
        expires_in: state.realtime_ttl.num_seconds(),
    }))
}

// ── Helpers ────────────────────────────────────────────────────────────────

#[derive(sqlx::FromRow)]
struct ActiveShareToken {
    id: Uuid,
    document_id: Uuid,
    role: String,
    expires_at: Option<DateTime<Utc>>,
}

#[derive(sqlx::FromRow)]
struct RevokedShareToken {
    workspace_id: Uuid,
}

#[derive(sqlx::FromRow)]
struct PublicShareDocument {
    workspace_id: Uuid,
    project_id: Option<Uuid>,
    name: String,
    owner_user_id: Uuid,
    schema_version: i32,
    created_at: DateTime<Utc>,
    updated_at: DateTime<Utc>,
    collaboration_revision: i64,
    manifest_url: Option<String>,
    thumbnail_url: Option<String>,
    kind: String,
}

#[derive(sqlx::FromRow)]
struct PublicShareSessionDocument {
    workspace_id: Uuid,
    collaboration_revision: i64,
}

/// Hash the supplied token and look up an active row. Returns
/// `ApiError::InvalidToken` on any mismatch — same code shape as the
/// rest of the auth surface so the public viewer can branch on a
/// single 401.
async fn lookup_active_share(pool: &PgPool, token: &str) -> Result<ActiveShareToken, ApiError> {
    let trimmed = token.trim();
    let Some(suffix) = trimmed.strip_prefix(SHARE_TOKEN_DISPLAY_PREFIX) else {
        return Err(ApiError::InvalidToken);
    };
    if suffix.len() != 43
        || !suffix
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'_' | b'-'))
    {
        return Err(ApiError::InvalidToken);
    }
    let hash = sha256_hex(trimmed);
    let row = sqlx::query_as::<_, ActiveShareToken>(
        r#"
        SELECT id, document_id, role, expires_at
        FROM share_tokens
        WHERE token_hash = $1
          AND revoked_at IS NULL
          AND (expires_at IS NULL OR expires_at > now())
        "#,
    )
    .bind(hash)
    .fetch_optional(pool)
    .await?
    .ok_or(ApiError::InvalidToken)?;
    Ok(row)
}

fn parse_share_token_role(role: &str) -> Result<String, ApiError> {
    match role {
        "viewer" | "editor" => Ok(role.to_string()),
        other => Err(ApiError::BadRequest(format!(
            "invalid share token role: {other} (expected viewer or editor)"
        ))),
    }
}

fn mint_share_secret() -> String {
    let mut bytes = [0u8; SHARE_TOKEN_BYTES];
    OsRng.fill_bytes(&mut bytes);
    let encoded = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(bytes);
    format!("{SHARE_TOKEN_DISPLAY_PREFIX}{encoded}")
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

/// Build the public share URL the owner can paste. Mirrors the
/// invites.rs convention — read `FIGMA_EXTERNAL_BASE_URL`, fall
/// back to the files-app dev origin so smoke tests work without
/// extra config.
fn build_share_url(token: &str) -> String {
    let base = std::env::var("FIGMA_EXTERNAL_BASE_URL")
        .unwrap_or_else(|_| "http://127.0.0.1:8123".to_string());
    let trimmed = base.trim_end_matches('/');
    format!("{trimmed}/share/#share={token}")
}

#[cfg(test)]
mod email_template_helpers_tests {
    use super::*;

    #[test]
    fn last_edited_copy_tracks_reference_units() {
        let now = Utc::now();
        assert_eq!(last_edited_label(now), "Last edited just now");
        assert_eq!(
            last_edited_label(now - chrono::Duration::minutes(1)),
            "Last edited 1 minute ago"
        );
        assert_eq!(
            last_edited_label(now - chrono::Duration::minutes(24)),
            "Last edited 24 minutes ago"
        );
        assert_eq!(
            last_edited_label(now - chrono::Duration::hours(2)),
            "Last edited 2 hours ago"
        );
    }

    #[test]
    fn email_assets_accept_only_public_http_and_root_relative_urls() {
        let base = "https://figmig.com";
        assert_eq!(
            public_email_asset_url(Some("/jobs/1/thumbnail.png"), base).as_deref(),
            Some("https://figmig.com/jobs/1/thumbnail.png")
        );
        assert_eq!(
            public_email_asset_url(Some("https://cdn.example/thumb.png"), base).as_deref(),
            Some("https://cdn.example/thumb.png")
        );
        assert_eq!(
            public_email_asset_url(Some("javascript:alert(1)"), base),
            None
        );
        assert_eq!(
            public_email_asset_url(Some("http://127.0.0.1:9000/thumb.png"), base),
            None
        );
        assert_eq!(
            public_email_asset_url(Some("http://192.168.1.4/thumb.png"), base),
            None
        );
        assert_eq!(
            public_email_asset_url(Some("https://assets.internal/thumb.png"), base),
            None
        );
        assert_eq!(
            public_email_asset_url(Some("/jobs/1/thumbnail.png"), "http://localhost:8123"),
            None
        );
    }
}
