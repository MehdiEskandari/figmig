//! Figma-style document edit-access requests.
//!
//! A document viewer can ask to edit. Every effective editor can review the
//! pending request; approval writes the canonical `document_acl` row so the
//! existing authorization epoch + realtime remint path upgrades open tabs.

use std::collections::HashSet;

use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::Json;
use chrono::{DateTime, Utc};
use figma_domain::documents::DocRole;
use figma_protocol::realtime::DocEventPayload;
use figma_protocol::rest::{
    DecideDocumentEditRequest, DocumentEditRequestResponse, DocumentEditRequestsListResponse,
    MyDocumentEditRequestResponse,
};
use sqlx::{FromRow, PgPool, Postgres, Transaction};
use uuid::Uuid;

use crate::audit;
use crate::document_access_events::{publish_document_access_events, DocumentAccessChange};
use crate::error::ApiError;
use crate::middleware::AuthClaims;
use crate::permissions::require_document_role;
use crate::realtime_event_outbox::{enqueue_document_event, publish_document_event_fast_path};
use crate::state::AppState;

#[derive(Debug, Clone, FromRow)]
struct EditRequestRow {
    id: Uuid,
    workspace_id: Uuid,
    document_id: Uuid,
    requester_user_id: Uuid,
    requester_display_name: String,
    requester_email: String,
    requester_avatar_url: Option<String>,
    status: String,
    decided_by_user_id: Option<Uuid>,
    decided_at: Option<DateTime<Utc>>,
    created_at: DateTime<Utc>,
    updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, FromRow)]
struct DocumentSummary {
    workspace_id: Uuid,
    name: String,
    owner_user_id: Uuid,
}

#[derive(Debug, Clone, FromRow)]
struct PendingRequest {
    workspace_id: Uuid,
    requester_user_id: Uuid,
}

const EDIT_REQUEST_SELECT: &str = r#"
    SELECT r.id, r.workspace_id, r.document_id, r.requester_user_id,
           u.display_name AS requester_display_name,
           u.email::text AS requester_email,
           u.avatar_url AS requester_avatar_url,
           r.status, r.decided_by_user_id, r.decided_at,
           r.created_at, r.updated_at
    FROM document_edit_requests r
    JOIN users u ON u.id = r.requester_user_id
"#;

pub async fn submit(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(document_id): Path<Uuid>,
) -> Result<(StatusCode, Json<DocumentEditRequestResponse>), ApiError> {
    let requester_user_id = claims.user_id()?;
    let role =
        require_document_role(&state.pg, requester_user_id, document_id, DocRole::Viewer).await?;
    if role >= DocRole::Editor {
        return Err(ApiError::Conflict(
            "you already have edit access to this document".into(),
        ));
    }

    let document = document_summary(&state.pg, document_id).await?;
    let mut tx = state.pg.begin().await?;
    let request_id = Uuid::now_v7();
    let inserted_id = sqlx::query_scalar::<_, Uuid>(
        r#"
        INSERT INTO document_edit_requests
            (id, workspace_id, document_id, requester_user_id)
        VALUES ($1, $2, $3, $4)
        ON CONFLICT (document_id, requester_user_id) WHERE status = 'pending'
        DO NOTHING
        RETURNING id
        "#,
    )
    .bind(request_id)
    .bind(document.workspace_id)
    .bind(document_id)
    .bind(requester_user_id)
    .fetch_optional(&mut *tx)
    .await?;

    let (id, created) = match inserted_id {
        Some(id) => (id, true),
        None => {
            let id = sqlx::query_scalar::<_, Uuid>(
                r#"
                SELECT id
                FROM document_edit_requests
                WHERE document_id = $1
                  AND requester_user_id = $2
                  AND status = 'pending'
                "#,
            )
            .bind(document_id)
            .bind(requester_user_id)
            .fetch_one(&mut *tx)
            .await?;
            (id, false)
        }
    };

    let event = DocEventPayload {
        event_id: Uuid::now_v7(),
        kind: "edit_request_created".into(),
        document_id,
        actor_user_id: requester_user_id,
        at: Utc::now(),
        revision: None,
        previous_revision: None,
        source_snapshot_seq: None,
        operation_id: Some(id),
        branch_id: None,
        reload_required: false,
    };
    if created {
        enqueue_document_event(&mut tx, &event).await?;
    }
    tx.commit().await?;

    let row = find_request(&state.pg, id).await?;
    if created {
        publish_document_event_fast_path(&state, &event).await;
        emit_request_notifications(&state, &document, &row).await;
        record_request_audit(&state, &document, &row).await;
    }

    Ok((
        if created {
            StatusCode::CREATED
        } else {
            StatusCode::OK
        },
        Json(into_dto(row)),
    ))
}

pub async fn mine(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(document_id): Path<Uuid>,
) -> Result<Json<MyDocumentEditRequestResponse>, ApiError> {
    let requester_user_id = claims.user_id()?;
    require_document_role(&state.pg, requester_user_id, document_id, DocRole::Viewer).await?;
    let sql = format!(
        "{EDIT_REQUEST_SELECT} WHERE r.document_id = $1 AND r.requester_user_id = $2 ORDER BY r.created_at DESC LIMIT 1"
    );
    let request = sqlx::query_as::<_, EditRequestRow>(&sql)
        .bind(document_id)
        .bind(requester_user_id)
        .fetch_optional(&state.pg)
        .await?
        .map(into_dto);
    Ok(Json(MyDocumentEditRequestResponse { request }))
}

pub async fn list(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(document_id): Path<Uuid>,
) -> Result<Json<DocumentEditRequestsListResponse>, ApiError> {
    let user_id = claims.user_id()?;
    require_document_role(&state.pg, user_id, document_id, DocRole::Editor).await?;
    let sql = format!(
        "{EDIT_REQUEST_SELECT} WHERE r.document_id = $1 AND r.status = 'pending' ORDER BY r.created_at ASC"
    );
    let requests = sqlx::query_as::<_, EditRequestRow>(&sql)
        .bind(document_id)
        .fetch_all(&state.pg)
        .await?
        .into_iter()
        .map(into_dto)
        .collect();
    Ok(Json(DocumentEditRequestsListResponse { requests }))
}

pub async fn decide(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path((document_id, request_id)): Path<(Uuid, Uuid)>,
    Json(req): Json<DecideDocumentEditRequest>,
) -> Result<Json<DocumentEditRequestResponse>, ApiError> {
    let actor_user_id = claims.user_id()?;
    require_document_role(&state.pg, actor_user_id, document_id, DocRole::Editor).await?;
    let action = req.action.trim().to_ascii_lowercase();
    if action != "approve" && action != "deny" {
        return Err(ApiError::BadRequest(
            "action must be 'approve' or 'deny'".into(),
        ));
    }
    let approved = action == "approve";
    let next_status = if approved { "approved" } else { "denied" };
    let document = document_summary(&state.pg, document_id).await?;

    let mut tx = state.pg.begin().await?;
    let pending = lock_pending_request(&mut tx, document_id, request_id).await?;
    if approved {
        sqlx::query(
            r#"
            INSERT INTO document_acl
                (workspace_id, document_id, principal_type, principal_id, role)
            VALUES ($1, $2, 'user', $3, 'editor')
            ON CONFLICT (document_id, principal_type, principal_id)
            DO UPDATE SET role = 'editor'
            "#,
        )
        .bind(pending.workspace_id)
        .bind(document_id)
        .bind(pending.requester_user_id)
        .execute(&mut *tx)
        .await?;
    }
    sqlx::query(
        r#"
        UPDATE document_edit_requests
        SET status = $1,
            decided_by_user_id = $2,
            decided_at = now(),
            updated_at = now()
        WHERE id = $3 AND status = 'pending'
        "#,
    )
    .bind(next_status)
    .bind(actor_user_id)
    .bind(request_id)
    .execute(&mut *tx)
    .await?;

    // Once one editor decides, stale request notifications should no longer
    // present Accept/Decline controls to the other editors.
    sqlx::query(
        r#"
        UPDATE notifications
        SET read_at = COALESCE(read_at, now())
        WHERE kind = 'document_edit_requested'
          AND document_id = $1
          AND actor_user_id = $2
        "#,
    )
    .bind(document_id)
    .bind(pending.requester_user_id)
    .execute(&mut *tx)
    .await?;

    let event = DocEventPayload {
        event_id: Uuid::now_v7(),
        kind: "edit_request_resolved".into(),
        document_id,
        actor_user_id,
        at: Utc::now(),
        revision: None,
        previous_revision: None,
        source_snapshot_seq: None,
        operation_id: Some(request_id),
        branch_id: None,
        reload_required: false,
    };
    enqueue_document_event(&mut tx, &event).await?;
    tx.commit().await?;

    let row = find_request(&state.pg, request_id).await?;
    publish_document_event_fast_path(&state, &event).await;
    if approved {
        publish_document_access_events(
            &state,
            "access_changed",
            pending.workspace_id,
            actor_user_id,
            [DocumentAccessChange::direct(
                document_id,
                pending.requester_user_id,
                Some("editor"),
            )],
        )
        .await;
    }
    emit_decision_notification(&state, &document, &row, actor_user_id, approved).await;
    record_decision_audit(&state, &row, actor_user_id, approved).await;
    Ok(Json(into_dto(row)))
}

async fn document_summary(pool: &PgPool, document_id: Uuid) -> Result<DocumentSummary, ApiError> {
    sqlx::query_as::<_, DocumentSummary>(
        r#"
        SELECT workspace_id, name, owner_user_id
        FROM documents
        WHERE id = $1 AND deleted_at IS NULL
        "#,
    )
    .bind(document_id)
    .fetch_optional(pool)
    .await?
    .ok_or(ApiError::NotFound)
}

async fn find_request(pool: &PgPool, request_id: Uuid) -> Result<EditRequestRow, ApiError> {
    let sql = format!("{EDIT_REQUEST_SELECT} WHERE r.id = $1");
    sqlx::query_as::<_, EditRequestRow>(&sql)
        .bind(request_id)
        .fetch_optional(pool)
        .await?
        .ok_or(ApiError::NotFound)
}

async fn lock_pending_request(
    tx: &mut Transaction<'_, Postgres>,
    document_id: Uuid,
    request_id: Uuid,
) -> Result<PendingRequest, ApiError> {
    let row = sqlx::query_as::<_, PendingRequest>(
        r#"
        SELECT workspace_id, requester_user_id
        FROM document_edit_requests
        WHERE id = $1 AND document_id = $2 AND status = 'pending'
        FOR UPDATE
        "#,
    )
    .bind(request_id)
    .bind(document_id)
    .fetch_optional(&mut **tx)
    .await?;
    row.ok_or_else(|| ApiError::Conflict("edit request is no longer pending".into()))
}

async fn effective_editors(state: &AppState, row: &EditRequestRow) -> Vec<Uuid> {
    let candidates = sqlx::query_scalar::<_, Uuid>(
        r#"
        SELECT DISTINCT user_id FROM (
            SELECT owner_user_id AS user_id
            FROM documents
            WHERE id = $1
            UNION
            SELECT user_id
            FROM workspace_members
            WHERE workspace_id = $2
            UNION
            SELECT principal_id AS user_id
            FROM document_acl
            WHERE document_id = $1 AND principal_type = 'user'
            UNION
            SELECT gm.user_id
            FROM workspace_group_members gm
            JOIN document_group_acl ga ON ga.group_id = gm.group_id
            WHERE ga.document_id = $1
        ) candidates
        "#,
    )
    .bind(row.document_id)
    .bind(row.workspace_id)
    .fetch_all(&state.pg)
    .await
    .unwrap_or_default();
    let mut editors = HashSet::new();
    for candidate in candidates {
        if candidate == row.requester_user_id {
            continue;
        }
        if require_document_role(&state.pg, candidate, row.document_id, DocRole::Editor)
            .await
            .is_ok()
        {
            editors.insert(candidate);
        }
    }
    editors.into_iter().collect()
}

async fn emit_request_notifications(
    state: &AppState,
    document: &DocumentSummary,
    row: &EditRequestRow,
) {
    for recipient in effective_editors(state, row).await {
        if let Err(error) = crate::notifications::notify_document_edit_requested(
            state,
            recipient,
            row.requester_user_id,
            row.document_id,
            row.id,
            &row.requester_display_name,
            &document.name,
        )
        .await
        {
            tracing::warn!(%error, request_id = %row.id, %recipient, "edit-request notification failed");
        }
    }
    // SMTP is an external side effect and can legitimately consume the full
    // provider timeout while reconnecting. Do not hold the requester's UI (or
    // the reviewer's Share modal) open until that transaction finishes. The
    // canonical request row and in-app notifications are already committed;
    // dispatch the email on the API runtime after returning the HTTP result.
    let email_state = state.clone();
    let email_document = document.clone();
    let email_row = row.clone();
    tokio::spawn(async move {
        if let Err(error) = send_request_email(&email_state, &email_document, &email_row).await {
            tracing::warn!(
                %error,
                request_id = %email_row.id,
                "edit-request owner email failed"
            );
        }
    });
}

async fn emit_decision_notification(
    state: &AppState,
    document: &DocumentSummary,
    row: &EditRequestRow,
    actor_user_id: Uuid,
    approved: bool,
) {
    if let Err(error) = crate::notifications::notify_document_edit_request_decision(
        state,
        row.requester_user_id,
        actor_user_id,
        row.document_id,
        &document.name,
        approved,
    )
    .await
    {
        tracing::warn!(%error, request_id = %row.id, "edit-request decision notification failed");
    }
    let email_document = document.clone();
    let email_row = row.clone();
    tokio::spawn(async move {
        if let Err(error) = send_decision_email(&email_document, &email_row, approved).await {
            tracing::warn!(
                %error,
                request_id = %email_row.id,
                "edit-request decision email failed"
            );
        }
    });
}

fn external_document_url(document_id: Uuid) -> String {
    let base = std::env::var("FIGMA_EXTERNAL_BASE_URL")
        .unwrap_or_else(|_| "http://127.0.0.1:8123".into())
        .trim_end_matches('/')
        .to_string();
    format!("{base}/design/?doc={document_id}")
}

async fn send_request_email(
    state: &AppState,
    document: &DocumentSummary,
    row: &EditRequestRow,
) -> Result<(), anyhow::Error> {
    let owner_email =
        sqlx::query_scalar::<_, String>("SELECT email::text FROM users WHERE id = $1")
            .bind(document.owner_user_id)
            .fetch_one(&state.pg)
            .await?;
    let url = external_document_url(row.document_id);
    let subject = format!(
        "{} requested to edit {}",
        row.requester_display_name, document.name
    );
    let body = format!(
        "{} ({}) requested edit access to “{}”.\n\nReview the request:\n{}\n",
        row.requester_display_name, row.requester_email, document.name, url
    );
    crate::email::send(crate::email::Email {
        to: &owner_email,
        subject: &subject,
        body_text: &body,
        body_html: None,
    })
    .await
    .map(|_| ())
}

async fn send_decision_email(
    document: &DocumentSummary,
    row: &EditRequestRow,
    approved: bool,
) -> Result<(), anyhow::Error> {
    let outcome = if approved { "approved" } else { "declined" };
    let subject = format!("Your request to edit {} was {outcome}", document.name);
    let url = external_document_url(row.document_id);
    let body = if approved {
        format!(
            "Your request to edit “{}” was approved. You can edit it now:\n{}\n",
            document.name, url
        )
    } else {
        format!("Your request to edit “{}” was declined.\n", document.name)
    };
    crate::email::send(crate::email::Email {
        to: &row.requester_email,
        subject: &subject,
        body_text: &body,
        body_html: None,
    })
    .await
    .map(|_| ())
}

async fn record_request_audit(state: &AppState, document: &DocumentSummary, row: &EditRequestRow) {
    figma_observability::audit::count_event("figma_document_edit_request_submitted_total");
    figma_observability::audit::record_security_event(figma_observability::audit::SecurityEvent {
        action: "document.edit_requested",
        actor_user_id: Some(row.requester_user_id),
        target: Some(format!("doc={}, request={}", row.document_id, row.id)),
        note: None,
    });
    if let Err(error) = audit::record(
        &state.pg,
        state.nats.as_ref(),
        row.workspace_id,
        Some(row.requester_user_id),
        "document.edit_requested",
        "document",
        Some(row.document_id),
        Some(&format!("request_id={},document={}", row.id, document.name)),
    )
    .await
    {
        tracing::warn!(%error, request_id = %row.id, "edit-request audit failed");
    }
}

async fn record_decision_audit(
    state: &AppState,
    row: &EditRequestRow,
    actor_user_id: Uuid,
    approved: bool,
) {
    let action = if approved {
        "document.edit_request_approved"
    } else {
        "document.edit_request_denied"
    };
    figma_observability::audit::count_event_kind(
        "figma_document_edit_request_decided_total",
        "outcome",
        if approved { "approved" } else { "denied" }.to_string(),
    );
    figma_observability::audit::record_security_event(figma_observability::audit::SecurityEvent {
        action,
        actor_user_id: Some(actor_user_id),
        target: Some(format!("doc={}, request={}", row.document_id, row.id)),
        note: Some(if approved { "editor" } else { "denied" }),
    });
    if let Err(error) = audit::record(
        &state.pg,
        state.nats.as_ref(),
        row.workspace_id,
        Some(actor_user_id),
        action,
        "document",
        Some(row.document_id),
        Some(&format!(
            "request_id={},requester={}",
            row.id, row.requester_user_id
        )),
    )
    .await
    {
        tracing::warn!(%error, request_id = %row.id, "edit-request decision audit failed");
    }
}

fn into_dto(row: EditRequestRow) -> DocumentEditRequestResponse {
    DocumentEditRequestResponse {
        id: row.id,
        workspace_id: row.workspace_id,
        document_id: row.document_id,
        requester_user_id: row.requester_user_id,
        requester_display_name: row.requester_display_name,
        requester_email: row.requester_email,
        requester_avatar_url: row.requester_avatar_url,
        status: row.status,
        decided_by_user_id: row.decided_by_user_id,
        decided_at: row.decided_at,
        created_at: row.created_at,
        updated_at: row.updated_at,
    }
}
