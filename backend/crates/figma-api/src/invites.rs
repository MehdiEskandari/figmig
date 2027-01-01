//! M14.x — pending workspace invites for unregistered emails.
//!
//! Two halves:
//!
//! * Admin side. `POST /v1/workspaces/{id}/invite` already exists
//!   and adds the member immediately when the email maps to a
//!   known user. We hook *before* the 404 path: if the email
//!   doesn't resolve, we now write a row to `workspace_invites`,
//!   mint a token, and return `InviteMemberResponse::Pending`.
//!   Admins can also list / cancel pending invites via the
//!   `/workspaces/{id}/invites*` routes below.
//!
//! * Acceptance side. The recipient opens a files-app URL whose fragment is
//!   never sent to the edge. `POST /v1/invites/inspect` accepts the token in a
//!   JSON body and returns the workspace name + role. `POST
//!   /v1/invites/accept` also accepts a JSON body and requires bearer auth —
//!   the server promotes the matching recipient into the workspace and marks
//!   the invite row accepted. Tokens never occupy API paths or query strings.
//!
//! Tokens live in `workspace_invites.token_hash` as sha256-hex.
//! A short visible `token_prefix` (e.g. `fmwi_abc1`) is recorded
//! alongside so the admin pending list can correlate rows with
//! the secrets they shipped, without exposing the secret itself.

use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::Json;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use chrono::{DateTime, Duration, Utc};
use figma_domain::tenancy::WorkspaceRole;
use figma_protocol::rest::{
    CreateInviteLinkRequest, InviteAcceptResponse, InviteLinkResponse, InviteLinksListResponse,
    InvitePreviewResponse, MemberResponse, PendingInviteResponse, PendingInvitesListResponse,
    SetInviteLinksEnabledRequest,
};
use rand::RngCore;
use uuid::Uuid;

use crate::error::ApiError;
use crate::middleware::AuthClaims;
use crate::permissions::{parse_workspace_role, require_workspace_role};
use crate::state::AppState;
use crate::tokens::sha256_hex;

const TOKEN_PREFIX: &str = "fmwi_";
const TOKEN_TTL_DAYS: i64 = 14;
const TOKEN_SUFFIX_MIN_LEN: usize = 32;
const TOKEN_SUFFIX_MAX_LEN: usize = 128;

#[derive(Debug, serde::Deserialize)]
pub struct InviteTokenRequest {
    token: String,
}

fn validated_request_token(request: &InviteTokenRequest) -> Result<&str, ApiError> {
    let Some(suffix) = request.token.strip_prefix(TOKEN_PREFIX) else {
        return Err(ApiError::BadRequest("invalid invite token".into()));
    };
    if suffix.len() < TOKEN_SUFFIX_MIN_LEN
        || suffix.len() > TOKEN_SUFFIX_MAX_LEN
        || !suffix
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'_' | b'-'))
    {
        return Err(ApiError::BadRequest("invalid invite token".into()));
    }
    Ok(&request.token)
}

fn mint_token() -> (String, String, String) {
    let mut bytes = [0u8; 32];
    rand::rngs::OsRng.fill_bytes(&mut bytes);
    let raw_suffix = URL_SAFE_NO_PAD.encode(bytes);
    let raw = format!("{TOKEN_PREFIX}{raw_suffix}");
    let hash = sha256_hex(&raw);
    let visible_prefix = raw.chars().take(TOKEN_PREFIX.len() + 4).collect::<String>();
    (raw, hash, visible_prefix)
}

/// Anonymous invite inspection may help a recipient recognize the intended
/// mailbox domain, but must not disclose the full address to a token holder.
fn recipient_hint(email: &str) -> String {
    email
        .trim()
        .rsplit_once('@')
        .map(|(_, domain)| domain.trim())
        .filter(|domain| !domain.is_empty())
        .map_or_else(
            || "hidden recipient".to_string(),
            |domain| format!("***@{domain}"),
        )
}

#[derive(sqlx::FromRow)]
struct LockedTargetInvite {
    id: Uuid,
    workspace_id: Uuid,
    email: String,
    role: String,
}

#[derive(sqlx::FromRow)]
struct VerifiedRecipient {
    display_name: String,
    email: String,
}

#[derive(sqlx::FromRow)]
struct AcceptedMembership {
    role: String,
    added_at: DateTime<Utc>,
}

/// Build the public accept URL the recipient can paste/click.
/// Reads `FIGMA_EXTERNAL_BASE_URL` so production deployments get
/// `https://app.example.com/files/#invite=...` instead of the dev loopback.
/// Falls back to the files-app origin known to dev.
fn build_accept_url(token: &str) -> Option<String> {
    let base = std::env::var("FIGMA_EXTERNAL_BASE_URL")
        .unwrap_or_else(|_| "http://127.0.0.1:8123".to_string());
    let trimmed = base.trim_end_matches('/');
    if trimmed.is_empty() {
        return None;
    }
    // Fragments are not sent in HTTP requests or edge logs. The files app
    // captures this value synchronously, removes it from the address bar, and
    // later sends it only in a JSON request body.
    Some(format!("{trimmed}/files/#invite={token}"))
}

pub(crate) async fn create_pending(
    state: &AppState,
    workspace_id: Uuid,
    inviter_id: Uuid,
    email: &str,
    role: WorkspaceRole,
) -> Result<PendingInviteResponse, ApiError> {
    let email_trimmed = email.trim();
    if email_trimmed.is_empty() {
        return Err(ApiError::BadRequest("email is required".into()));
    }

    // Plan-limit budget. A pending invite is a future member, so
    // count it against the workspace plan now to avoid surprising
    // the recipient with a 402 at accept-time.
    crate::plan_limits::check_member_add(&state.pg, workspace_id).await?;

    let (raw, hash, visible_prefix) = mint_token();
    let id = Uuid::now_v7();
    let expires_at = Utc::now() + Duration::days(TOKEN_TTL_DAYS);
    let role_str = role.as_str().to_string();

    // The partial unique index on (workspace_id, lower(email))
    // forces dedup of pending rows. We surface a 409 so the admin
    // UI can show "already invited".
    let inserted = sqlx::query!(
        r#"
        INSERT INTO workspace_invites
            (id, workspace_id, email, role, invited_by, token_hash, token_prefix, expires_at)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
        ON CONFLICT DO NOTHING
        RETURNING created_at
        "#,
        id,
        workspace_id,
        email_trimmed,
        role_str,
        inviter_id,
        hash,
        visible_prefix,
        expires_at,
    )
    .fetch_optional(&state.pg)
    .await?;

    let created_at = inserted
        .map(|r| r.created_at)
        .ok_or_else(|| ApiError::Conflict("email already has a pending invite".into()))?;

    figma_observability::audit::record_security_event(figma_observability::audit::SecurityEvent {
        action: "workspace.invite.created",
        actor_user_id: Some(inviter_id),
        target: Some(format!("ws={workspace_id}, email={email_trimmed}")),
        note: Some(&role_str),
    });
    figma_observability::audit::count_event_kind(
        "figma_workspace_invite_created_total",
        "role",
        role_str.clone(),
    );

    let accept_url = build_accept_url(&raw);

    // Fire-and-forget invitation email. The pending invite row is
    // already committed and the admin response carries the raw
    // token + accept_url, so even if SMTP/SendGrid is down later
    // the admin can still hand the link to the invitee manually.
    if let Some(ref url) = accept_url {
        // Inviter display name + workspace name for the body. If
        // either lookup fails we fall back to safe placeholders
        // rather than letting an email-formatting blip cancel the
        // invite — the row is already committed.
        let inviter_name = match crate::users::find_by_id(&state.pg, inviter_id).await {
            Ok(Some(u)) => {
                if u.display_name.trim().is_empty() {
                    u.email
                } else {
                    u.display_name
                }
            }
            _ => "A Figmig teammate".to_string(),
        };
        let workspace_name =
            sqlx::query_scalar!(r#"SELECT name FROM workspaces WHERE id = $1"#, workspace_id,)
                .fetch_optional(&state.pg)
                .await
                .ok()
                .flatten()
                .unwrap_or_else(|| "Figmig".to_string());

        let body_text = format!(
            "Hi,\n\n\
{inviter_name} invited you to join the {workspace_name} workspace as {role_str} on Figmig.\n\n\
Accept the invitation here:\n\
{url}\n\n\
This invitation expires in 14 days.\n\n\
— Figmig\n",
        );
        if let Err(err) = crate::email::send(crate::email::Email {
            to: email_trimmed,
            subject: "You've been invited to a Figmig workspace",
            body_text: &body_text,
            body_html: None,
        })
        .await
        {
            tracing::warn!(
                target: "figma_api::invites",
                workspace_id = %workspace_id,
                invite_id = %id,
                error = %err,
                "pending invite email dispatch failed",
            );
        }
    }

    Ok(PendingInviteResponse {
        id,
        workspace_id,
        email: email_trimmed.to_string(),
        role: role_str,
        invited_by: inviter_id,
        token_prefix: visible_prefix,
        expires_at,
        created_at,
        accept_token: Some(raw.clone()),
        accept_url,
    })
}

pub async fn list_pending(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(workspace_id): Path<Uuid>,
) -> Result<Json<PendingInvitesListResponse>, ApiError> {
    let user_id = claims.user_id()?;
    require_workspace_role(&state.pg, user_id, workspace_id, WorkspaceRole::Admin).await?;

    let rows = sqlx::query!(
        r#"
        SELECT id, workspace_id, email, role, invited_by, token_prefix, expires_at, created_at
        FROM workspace_invites
        WHERE workspace_id = $1
          AND accepted_at IS NULL
          AND cancelled_at IS NULL
          AND expires_at > now()
        ORDER BY created_at DESC
        "#,
        workspace_id,
    )
    .fetch_all(&state.pg)
    .await?;

    let invites = rows
        .into_iter()
        .map(|r| PendingInviteResponse {
            id: r.id,
            workspace_id: r.workspace_id,
            email: r.email,
            role: r.role,
            invited_by: r.invited_by,
            token_prefix: r.token_prefix,
            expires_at: r.expires_at,
            created_at: r.created_at,
            accept_token: None,
            accept_url: None,
        })
        .collect();
    Ok(Json(PendingInvitesListResponse { invites }))
}

pub async fn cancel_pending(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path((workspace_id, invite_id)): Path<(Uuid, Uuid)>,
) -> Result<StatusCode, ApiError> {
    let user_id = claims.user_id()?;
    require_workspace_role(&state.pg, user_id, workspace_id, WorkspaceRole::Admin).await?;

    let res = sqlx::query!(
        r#"
        UPDATE workspace_invites
        SET cancelled_at = now()
        WHERE id = $1 AND workspace_id = $2
          AND accepted_at IS NULL AND cancelled_at IS NULL
        "#,
        invite_id,
        workspace_id,
    )
    .execute(&state.pg)
    .await?;

    if res.rows_affected() == 0 {
        return Err(ApiError::NotFound);
    }
    Ok(StatusCode::NO_CONTENT)
}

pub async fn preview(
    State(state): State<AppState>,
    Json(request): Json<InviteTokenRequest>,
) -> Result<Json<InvitePreviewResponse>, ApiError> {
    let token = validated_request_token(&request)?;
    let hash = sha256_hex(token);
    let row = sqlx::query!(
        r#"
        SELECT i.workspace_id, i.email, i.role, i.expires_at,
               w.name AS workspace_name,
               u.display_name AS invited_by_display_name
        FROM workspace_invites i
        JOIN workspaces w ON w.id = i.workspace_id
        JOIN users u ON u.id = i.invited_by
        WHERE i.token_hash = $1
          AND i.accepted_at IS NULL
          AND i.cancelled_at IS NULL
          AND i.expires_at > now()
        "#,
        hash,
    )
    .fetch_optional(&state.pg)
    .await?;

    if let Some(row) = row {
        let hint = recipient_hint(&row.email);
        return Ok(Json(InvitePreviewResponse {
            workspace_id: row.workspace_id,
            workspace_name: row.workspace_name,
            role: row.role,
            email: hint.clone(),
            recipient_hint: Some(hint),
            invited_by_display_name: row.invited_by_display_name,
            expires_at: row.expires_at,
        }));
    }

    // Fallback: generic per-workspace invite link. These have no
    // pinned email + no expiry, so we synthesize an effectively
    // open-ended `expires_at` and an empty email string for the
    // recipient. `enabled = TRUE` filters out toggled-off links.
    let link = sqlx::query!(
        r#"
        SELECT l.workspace_id, l.role,
               w.name AS workspace_name,
               u.display_name AS invited_by_display_name
        FROM workspace_invite_links l
        JOIN workspaces w ON w.id = l.workspace_id
        JOIN users u ON u.id = l.created_by
        WHERE l.token_hash = $1
          AND l.enabled = TRUE
        "#,
        hash,
    )
    .fetch_optional(&state.pg)
    .await?
    .ok_or(ApiError::NotFound)?;

    Ok(Json(InvitePreviewResponse {
        workspace_id: link.workspace_id,
        workspace_name: link.workspace_name,
        role: link.role,
        email: String::new(),
        recipient_hint: None,
        invited_by_display_name: link.invited_by_display_name,
        // Invite links don't expire on a fixed clock — surface a
        // far-future sentinel so the recipient UI doesn't render an
        // "expires soon" warning.
        expires_at: Utc::now() + Duration::days(365 * 10),
    }))
}

pub async fn accept(
    State(state): State<AppState>,
    claims: AuthClaims,
    Json(request): Json<InviteTokenRequest>,
) -> Result<Json<InviteAcceptResponse>, ApiError> {
    let user_id = claims.user_id()?;
    let token = validated_request_token(&request)?;
    let hash = sha256_hex(token);
    // Serialize redemption of an email-targeted token. Every identity check,
    // membership mutation, and one-shot token mutation below shares this
    // transaction; failed identity checks therefore leave no partial state.
    let mut tx = state.pg.begin().await?;
    let invite = sqlx::query_as::<_, LockedTargetInvite>(
        r#"
        SELECT id, workspace_id, email, role
        FROM workspace_invites
        WHERE token_hash = $1
          AND accepted_at IS NULL
          AND cancelled_at IS NULL
          AND expires_at > now()
        FOR UPDATE
        "#,
    )
    .bind(&hash)
    .fetch_optional(&mut *tx)
    .await?;

    // Branch on token kind. Email-targeted (`workspace_invites`)
    // tokens are one-shot: we mark accepted_at on success. Generic
    // invite-link tokens (`workspace_invite_links`) stay reusable
    // until an admin disables/rotates them — multiple users can
    // redeem the same link, and re-redemption by an existing
    // member is idempotent thanks to the upsert path.
    if let Some(invite) = invite {
        // Email-targeted invite tokens are not bearer invitations. Bind the
        // redemption to the authenticated account using the same CITEXT
        // equality semantics as login/account lookup. The invite address was
        // trimmed when it was created, and CITEXT supplies case-insensitive
        // normalization. A missing user or a different recipient fails
        // closed before membership or invite state is mutated.
        let recipient = sqlx::query_as::<_, VerifiedRecipient>(
            r#"
            SELECT display_name, email::text AS email
            FROM users
            WHERE id = $1
              AND email = $2::citext
              AND email_verified_at IS NOT NULL
            FOR SHARE
            "#,
        )
        .bind(user_id)
        .bind(&invite.email)
        .fetch_optional(&mut *tx)
        .await?;
        let Some(recipient) = recipient else {
            return Err(ApiError::Forbidden);
        };

        let role = parse_workspace_role(&invite.role)?;

        // If the caller is already in the workspace at the same or
        // higher role, the invite is effectively idempotent — accept
        // without rewriting membership. Otherwise upsert at the
        // invite's recorded role.
        let previous_role = sqlx::query_scalar::<_, String>(
            r#"
            SELECT role
            FROM workspace_members
            WHERE workspace_id = $1 AND user_id = $2
            "#,
        )
        .bind(invite.workspace_id)
        .bind(user_id)
        .fetch_optional(&mut *tx)
        .await?
        .as_deref()
        .map(parse_workspace_role)
        .transpose()?;
        let granted_role = previous_role
            .filter(|existing| *existing >= role)
            .unwrap_or(role);
        let row = sqlx::query_as::<_, AcceptedMembership>(
            r#"
            INSERT INTO workspace_members (workspace_id, user_id, role)
            VALUES ($1, $2, $3)
            ON CONFLICT (workspace_id, user_id) DO UPDATE
            SET role = EXCLUDED.role
            RETURNING role, added_at
            "#,
        )
        .bind(invite.workspace_id)
        .bind(user_id)
        .bind(granted_role.as_str())
        .fetch_one(&mut *tx)
        .await?;

        let accepted = sqlx::query(
            r#"
            UPDATE workspace_invites
            SET accepted_at = now(), accepted_by = $2
            WHERE id = $1
              AND accepted_at IS NULL
              AND cancelled_at IS NULL
            "#,
        )
        .bind(invite.id)
        .bind(user_id)
        .execute(&mut *tx)
        .await?;
        if accepted.rows_affected() != 1 {
            return Err(ApiError::NotFound);
        }

        tx.commit().await?;

        if previous_role != Some(granted_role) {
            crate::members::publish_member_event(
                &state,
                if previous_role.is_some() {
                    "role_changed"
                } else {
                    "added"
                },
                invite.workspace_id,
                user_id,
                Some(granted_role.as_str()),
                user_id,
            )
            .await;
        }

        figma_observability::audit::record_security_event(
            figma_observability::audit::SecurityEvent {
                action: "workspace.invite.accepted",
                actor_user_id: Some(user_id),
                target: Some(format!("ws={}, invite={}", invite.workspace_id, invite.id)),
                note: Some(&row.role),
            },
        );
        figma_observability::audit::count_event("figma_workspace_invite_accepted_total");

        let seat_type = if row.role == "viewer" { "view" } else { "full" }.to_string();
        return Ok(Json(InviteAcceptResponse {
            member: MemberResponse {
                workspace_id: invite.workspace_id,
                user_id,
                role: row.role,
                display_name: recipient.display_name,
                email: recipient.email,
                added_at: row.added_at,
                seat_type,
                billing_cycle: "annual".to_string(),
                // Brand-new member: no prior session yet.
                last_active_at: None,
                last_seen_at: None,
            },
        }));
    }

    // No targeted row matched. End the lock transaction before checking the
    // independent reusable-link table.
    tx.rollback().await?;

    // Fallback: invite-link token. Reusable, plan-limit-checked,
    // idempotent for repeat redemption.
    let link = sqlx::query!(
        r#"
        SELECT id, workspace_id, role
        FROM workspace_invite_links
        WHERE token_hash = $1 AND enabled = TRUE
        "#,
        hash,
    )
    .fetch_optional(&state.pg)
    .await?
    .ok_or(ApiError::NotFound)?;

    // Only charge plan-limit budget when the caller would actually
    // be added — already-a-member redemption is a free no-op.
    let previous_role =
        crate::members::repo::find_role(&state.pg, link.workspace_id, user_id).await?;
    if previous_role.is_none() {
        crate::plan_limits::check_member_add(&state.pg, link.workspace_id).await?;
    }

    let role = parse_workspace_role(&link.role)?;
    let granted_role = previous_role
        .filter(|existing| *existing >= role)
        .unwrap_or(role);
    let row =
        crate::members::repo::upsert(&state.pg, link.workspace_id, user_id, granted_role).await?;

    if previous_role != Some(granted_role) {
        crate::members::publish_member_event(
            &state,
            if previous_role.is_some() {
                "role_changed"
            } else {
                "added"
            },
            link.workspace_id,
            user_id,
            Some(granted_role.as_str()),
            user_id,
        )
        .await;
    }

    let me = sqlx::query!(
        r#"SELECT display_name, email FROM users WHERE id = $1"#,
        user_id,
    )
    .fetch_one(&state.pg)
    .await?;

    figma_observability::audit::record_security_event(figma_observability::audit::SecurityEvent {
        action: "workspace.invite_link.redeemed",
        actor_user_id: Some(user_id),
        target: Some(format!("ws={}, link={}", row.workspace_id, link.id)),
        note: Some(&row.role),
    });
    figma_observability::audit::count_event("figma_workspace_invite_link_redeemed_total");

    let seat_type = if row.role == "viewer" { "view" } else { "full" }.to_string();
    Ok(Json(InviteAcceptResponse {
        member: MemberResponse {
            workspace_id: row.workspace_id,
            user_id: row.user_id,
            role: row.role,
            display_name: me.display_name,
            email: me.email,
            added_at: row.added_at,
            seat_type,
            billing_cycle: "annual".to_string(),
            last_active_at: None,
            last_seen_at: None,
        },
    }))
}

// ─── M14.x: per-workspace generic invite links ──────────────────────────────
//
// Email-targeted invites (`workspace_invites`, above) carry an
// email + expiry per recipient. These generic links are one row per
// (workspace, role) — anyone with the URL who isn't already a member
// joins at the link's role. Admin-only on every CRUD route.

/// Roles the admin People panel can mint a generic invite link for.
/// Locked to `editor` / `viewer` — owner/admin promotion always goes
/// through the email-targeted invite flow so the admin sees who they
/// promoted. Matches the CHECK constraint on `workspace_invite_links`.
fn parse_link_role(s: &str) -> Result<WorkspaceRole, ApiError> {
    match s {
        "editor" => Ok(WorkspaceRole::Editor),
        "viewer" => Ok(WorkspaceRole::Viewer),
        _ => Err(ApiError::BadRequest(format!(
            "invalid invite-link role: {s} (expected editor or viewer)"
        ))),
    }
}

/// Build the public link-redeem URL. Same shape as the email-invite
/// accept URL — the files app captures the fragment without sending it to the
/// edge and POSTs the token in a JSON body after the caller logs in.
fn build_link_share_url(token: &str) -> Option<String> {
    build_accept_url(token)
}

pub async fn list_invite_links(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(workspace_id): Path<Uuid>,
) -> Result<Json<InviteLinksListResponse>, ApiError> {
    let user_id = claims.user_id()?;
    require_workspace_role(&state.pg, user_id, workspace_id, WorkspaceRole::Admin).await?;

    // Only the enabled rows show up — disabled rows are kept around
    // for audit (they survive a rotate) but the admin UI just cares
    // about the live link per role.
    let rows = sqlx::query!(
        r#"
        SELECT id, workspace_id, role, token_prefix, enabled, created_at, rotated_at
        FROM workspace_invite_links
        WHERE workspace_id = $1 AND enabled = TRUE
        ORDER BY role ASC, rotated_at DESC
        "#,
        workspace_id,
    )
    .fetch_all(&state.pg)
    .await?;

    let links = rows
        .into_iter()
        .map(|r| InviteLinkResponse {
            id: r.id,
            workspace_id: r.workspace_id,
            role: r.role,
            token_prefix: r.token_prefix,
            enabled: r.enabled,
            created_at: r.created_at,
            rotated_at: r.rotated_at,
            // Raw token is unrecoverable from the hash; only the
            // create/rotate path returns it.
            token: None,
            share_url: None,
        })
        .collect();

    Ok(Json(InviteLinksListResponse { links }))
}

pub async fn create_invite_link(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(workspace_id): Path<Uuid>,
    Json(body): Json<CreateInviteLinkRequest>,
) -> Result<Json<InviteLinkResponse>, ApiError> {
    let user_id = claims.user_id()?;
    require_workspace_role(&state.pg, user_id, workspace_id, WorkspaceRole::Admin).await?;

    let role = parse_link_role(&body.role)?;
    let role_str = role.as_str().to_string();

    // Rotate semantics: an existing enabled row for this (workspace,
    // role) is flipped to enabled=FALSE in the same tx as the fresh
    // insert. The partial unique index permits this — only one
    // enabled row per (workspace, role) at any time.
    let mut tx = state.pg.begin().await?;

    sqlx::query!(
        r#"
        UPDATE workspace_invite_links
        SET enabled = FALSE
        WHERE workspace_id = $1 AND role = $2 AND enabled = TRUE
        "#,
        workspace_id,
        role_str,
    )
    .execute(&mut *tx)
    .await?;

    let (raw, hash, visible_prefix) = mint_token();
    let id = Uuid::now_v7();

    let inserted = sqlx::query!(
        r#"
        INSERT INTO workspace_invite_links
            (id, workspace_id, role, token_hash, token_prefix, created_by)
        VALUES ($1, $2, $3, $4, $5, $6)
        RETURNING created_at, rotated_at, enabled
        "#,
        id,
        workspace_id,
        role_str,
        hash,
        visible_prefix,
        user_id,
    )
    .fetch_one(&mut *tx)
    .await?;

    tx.commit().await?;

    figma_observability::audit::record_security_event(figma_observability::audit::SecurityEvent {
        action: "workspace.invite_link.created",
        actor_user_id: Some(user_id),
        target: Some(format!("ws={workspace_id}, link={id}")),
        note: Some(&role_str),
    });
    figma_observability::audit::count_event_kind(
        "figma_workspace_invite_link_created_total",
        "role",
        role_str.clone(),
    );
    figma_observability::audit::count_event_kind(
        "figma_invite_link_created_total",
        "role",
        role_str.clone(),
    );

    Ok(Json(InviteLinkResponse {
        id,
        workspace_id,
        role: role_str,
        token_prefix: visible_prefix,
        enabled: inserted.enabled,
        created_at: inserted.created_at,
        rotated_at: inserted.rotated_at,
        token: Some(raw.clone()),
        share_url: build_link_share_url(&raw),
    }))
}

pub async fn delete_invite_link(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path((workspace_id, link_id)): Path<(Uuid, Uuid)>,
) -> Result<StatusCode, ApiError> {
    let user_id = claims.user_id()?;
    require_workspace_role(&state.pg, user_id, workspace_id, WorkspaceRole::Admin).await?;

    let res = sqlx::query!(
        r#"
        UPDATE workspace_invite_links
        SET enabled = FALSE
        WHERE id = $1 AND workspace_id = $2 AND enabled = TRUE
        "#,
        link_id,
        workspace_id,
    )
    .execute(&state.pg)
    .await?;

    if res.rows_affected() == 0 {
        return Err(ApiError::NotFound);
    }

    figma_observability::audit::record_security_event(figma_observability::audit::SecurityEvent {
        action: "workspace.invite_link.deleted",
        actor_user_id: Some(user_id),
        target: Some(format!("ws={workspace_id}, link={link_id}")),
        note: None,
    });
    figma_observability::audit::count_event("figma_workspace_invite_link_deleted_total");

    Ok(StatusCode::NO_CONTENT)
}

pub async fn set_invite_links_enabled(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(workspace_id): Path<Uuid>,
    Json(body): Json<SetInviteLinksEnabledRequest>,
) -> Result<StatusCode, ApiError> {
    let user_id = claims.user_id()?;
    require_workspace_role(&state.pg, user_id, workspace_id, WorkspaceRole::Admin).await?;

    sqlx::query!(
        r#"
        UPDATE workspace_invite_links
        SET enabled = $2
        WHERE workspace_id = $1
        "#,
        workspace_id,
        body.enabled,
    )
    .execute(&state.pg)
    .await?;

    figma_observability::audit::record_security_event(figma_observability::audit::SecurityEvent {
        action: if body.enabled {
            "workspace.invite_links.enabled"
        } else {
            "workspace.invite_links.disabled"
        },
        actor_user_id: Some(user_id),
        target: Some(format!("ws={workspace_id}")),
        note: None,
    });
    figma_observability::audit::count_event_kind(
        "figma_workspace_invite_links_toggle_total",
        "enabled",
        body.enabled.to_string(),
    );
    figma_observability::audit::count_event_kind(
        "figma_invite_link_toggled_total",
        "enabled",
        body.enabled.to_string(),
    );

    Ok(StatusCode::NO_CONTENT)
}
