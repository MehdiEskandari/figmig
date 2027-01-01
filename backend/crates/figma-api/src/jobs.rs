//! `/v1/documents/:id/jobs` (enqueue) and `/v1/jobs/:id` (read).
//!
//! Submission is **idempotent** when the client supplies an
//! `idempotency_key`: we derive the `job_id` via
//! `figma_domain::jobs::idempotent_job_id`, so repeated POSTs with
//! the same `(workspace, document, kind, key)` produce the same
//! id and (after the first call) collapse onto the existing
//! `job_executions` row.
//!
//! Flow:
//!
//!   1. Auth + parse the kind + parse-validate the typed payload
//!      against `figma_domain::jobs::payload::*`. A malformed
//!      payload is a `400` — we surface kind-specific errors *here*
//!      so the user gets a synchronous, informative response
//!      instead of waiting for the worker to fail asynchronously.
//!   2. Compute `job_id`. With an idempotency key it's
//!      deterministic; otherwise a fresh v4.
//!   3. INSERT into `job_executions` ON CONFLICT DO NOTHING. The
//!      row carries the kind + workspace + document so the GET
//!      endpoint can authorize it.
//!   4. Publish the envelope to NATS. The worker's PG-backed claim
//!      makes the at-least-once delivery safe even if step 3
//!      already inserted (worker treats the existing row as a
//!      `Retry`, runs once, marks `completed`).
//!   5. Return the row's current shape — so a duplicate POST after
//!      the worker finished returns `status: "completed"` directly,
//!      no second NATS message needed.

use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::Json;
use chrono::{DateTime, Utc};
use figma_domain::documents::DocRole;
use figma_domain::jobs::{
    idempotent_job_id,
    payload::{ConvertInput, ExportInput, ImportInput, ThumbnailInput},
    JobEnvelope, JobKind,
};
use figma_protocol::rest::{EnqueueJobRequest, JobResponse};
use uuid::Uuid;

use crate::error::ApiError;
use crate::middleware::AuthClaims;
use crate::permissions::require_document_role;
use crate::state::AppState;

/// POST /v1/documents/:id/jobs
pub async fn enqueue_job(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(document_id): Path<Uuid>,
    Json(req): Json<EnqueueJobRequest>,
) -> Result<(StatusCode, Json<JobResponse>), ApiError> {
    let user_id = claims.user_id()?;
    // Enqueueing a job is a write-shaped operation against the
    // document — gate it behind Editor.
    require_document_role(&state.pg, user_id, document_id, DocRole::Editor).await?;
    let workspace_id = lookup_workspace_id(&state.pg, document_id).await?;

    let kind = parse_kind(&req.kind)?;
    // Reject malformed payloads synchronously so the operator
    // doesn't have to read job_executions to learn their input is
    // wrong. Each branch deserializes into the typed input *and*
    // throws the result away — we only care about the validation.
    validate_payload(kind, &req.payload)?;

    let job_id = match req.idempotency_key.as_deref() {
        Some(key) if !key.is_empty() => {
            idempotent_job_id(workspace_id, Some(document_id), kind, key)
        }
        _ => Uuid::new_v4(),
    };

    // Reserve the row up-front. `attempts = 0` so the worker's first
    // pickup increments it to 1; `status = 'in_progress'` lets the
    // worker treat a re-enqueued in-flight job as a Retry rather
    // than a fresh Claim.
    let inserted = sqlx::query_scalar!(
        r#"
        INSERT INTO job_executions (id, kind, workspace_id, document_id, status, attempts)
        VALUES ($1, $2, $3, $4, 'in_progress', 0)
        ON CONFLICT (id) DO NOTHING
        RETURNING id
        "#,
        job_id,
        kind.as_str(),
        workspace_id,
        Some(document_id),
    )
    .fetch_optional(&state.pg)
    .await?;
    let is_new_row = inserted.is_some();

    if is_new_row {
        // Only publish when we wrote a fresh row. A duplicate POST
        // hitting an existing job_id might be:
        //   - the worker hasn't picked it up yet: the original NATS
        //     message is still in flight — re-publishing would
        //     produce a redundant redelivery the worker would have
        //     to ack as AlreadyCompleted.
        //   - already done: no point in publishing.
        // Either way, skipping the publish on conflict is the
        // correct behaviour.
        let env = JobEnvelope {
            id: job_id,
            kind,
            workspace_id,
            document_id: Some(document_id),
            payload: req.payload.clone(),
            created_at: Utc::now(),
            attempts: 0,
        };
        state
            .job_queue
            .enqueue(&env)
            .await
            .map_err(ApiError::Internal)?;
    }

    let row = fetch_row(&state.pg, job_id)
        .await?
        .ok_or(ApiError::NotFound)?;
    figma_observability::audit::count_event_kind(
        "figma_job_enqueued_total",
        "kind",
        kind.as_str().to_string(),
    );
    Ok((
        if is_new_row {
            StatusCode::CREATED
        } else {
            StatusCode::OK
        },
        Json(into_dto(row)),
    ))
}

/// GET /v1/jobs/:id
pub async fn get_job(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(job_id): Path<Uuid>,
) -> Result<Json<JobResponse>, ApiError> {
    let user_id = claims.user_id()?;
    let row = fetch_row(&state.pg, job_id)
        .await?
        .ok_or(ApiError::NotFound)?;
    // ACL: doc-scoped jobs require Viewer on the doc. Workspace-
    // scoped jobs (no document_id) require Viewer on the workspace
    // — but every kind we ship in M7.2/M7.3 is doc-scoped, so the
    // None branch can't be hit today. Keep the future-proof match
    // explicit so a future kind doesn't accidentally bypass auth.
    match row.document_id {
        Some(doc_id) => {
            require_document_role(&state.pg, user_id, doc_id, DocRole::Viewer).await?;
        }
        None => {
            return Err(ApiError::Forbidden);
        }
    }
    Ok(Json(into_dto(row)))
}

// ── Helpers ────────────────────────────────────────────────────────────────

fn parse_kind(raw: &str) -> Result<JobKind, ApiError> {
    match raw {
        "import" => Ok(JobKind::Import),
        "export" => Ok(JobKind::Export),
        "convert" => Ok(JobKind::Convert),
        "thumbnail" => Ok(JobKind::Thumbnail),
        other => Err(ApiError::BadRequest(format!("unknown job kind `{other}`"))),
    }
}

/// Round-trip-validate the typed payload up front so the API
/// rejects malformed input synchronously rather than queueing a
/// guaranteed-to-fail job.
fn validate_payload(kind: JobKind, payload: &serde_json::Value) -> Result<(), ApiError> {
    fn check<T: serde::de::DeserializeOwned>(v: &serde_json::Value) -> Result<(), ApiError> {
        serde_json::from_value::<T>(v.clone())
            .map(|_| ())
            .map_err(|e| ApiError::BadRequest(format!("payload: {e}")))
    }
    match kind {
        JobKind::Import => check::<ImportInput>(payload),
        JobKind::Export => check::<ExportInput>(payload),
        JobKind::Convert => check::<ConvertInput>(payload),
        JobKind::Thumbnail => check::<ThumbnailInput>(payload),
    }
}

async fn lookup_workspace_id(
    pg: &figma_storage::PgPool,
    document_id: Uuid,
) -> Result<Uuid, ApiError> {
    let row = sqlx::query!(
        r#"SELECT workspace_id FROM documents WHERE id = $1 AND deleted_at IS NULL"#,
        document_id
    )
    .fetch_optional(pg)
    .await?
    .ok_or(ApiError::NotFound)?;
    Ok(row.workspace_id)
}

struct JobRow {
    id: Uuid,
    kind: String,
    workspace_id: Uuid,
    document_id: Option<Uuid>,
    status: String,
    attempts: i32,
    started_at: DateTime<Utc>,
    finished_at: Option<DateTime<Utc>>,
    error: Option<String>,
    result: Option<serde_json::Value>,
}

async fn fetch_row(pg: &figma_storage::PgPool, id: Uuid) -> Result<Option<JobRow>, ApiError> {
    let row = sqlx::query_as!(
        JobRow,
        r#"
        SELECT id, kind, workspace_id, document_id,
               status, attempts, started_at, finished_at, error, result
        FROM job_executions
        WHERE id = $1
        "#,
        id
    )
    .fetch_optional(pg)
    .await?;
    Ok(row)
}

fn into_dto(row: JobRow) -> JobResponse {
    JobResponse {
        id: row.id,
        kind: row.kind,
        workspace_id: row.workspace_id,
        document_id: row.document_id,
        status: row.status,
        attempts: row.attempts,
        started_at: row.started_at,
        finished_at: row.finished_at,
        error: row.error,
        result: row.result,
    }
}
