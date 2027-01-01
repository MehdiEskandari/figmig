//! Server-owned Figma-style branches: lineage, review, all-change updates,
//! deterministic conflict choices, merge checkpoints, and recovery records.

use std::collections::{BTreeSet, HashMap};

use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::Json;
use chrono::{DateTime, Utc};
use figma_domain::documents::DocRole;
use figma_protocol::realtime::DocEventPayload;
use figma_protocol::rest::{
    ApplyBranchOperationRequest, BranchChange, BranchConflictResponse, BranchConflictsResponse,
    BranchListResponse, BranchOperationResponse, BranchResponse, BranchReviewResponse,
    BranchReviewerResponse, CreateBranchRequest, RequestBranchReviewRequest,
    RespondBranchReviewRequest, UpdateBranchRequest,
};
use sqlx::{Postgres, Row, Transaction};
use uuid::Uuid;

use crate::error::ApiError;
use crate::middleware::AuthClaims;
use crate::permissions::require_document_role;
use crate::realtime_event_outbox::{enqueue_document_event, publish_document_event_fast_path};
use crate::state::AppState;

#[derive(Clone)]
struct BranchRow {
    id: Uuid,
    main_document_id: Uuid,
    branch_document_id: Uuid,
    name: String,
    status: String,
    review_status: String,
    review_description: Option<String>,
    base_main_snapshot_seq: i64,
    last_main_snapshot_seq: i64,
    created_by_user_id: Uuid,
    created_at: DateTime<Utc>,
    updated_at: DateTime<Utc>,
    archived_at: Option<DateTime<Utc>>,
    merged_at: Option<DateTime<Utc>>,
    merge_snapshot_seq: Option<i64>,
}

#[derive(Clone, Debug)]
struct SnapshotRef {
    page_id: String,
    snapshot_seq: i64,
    s3_key: String,
    byte_len: i32,
}

fn branch_select() -> &'static str {
    r#"SELECT id, main_document_id, branch_document_id, name, status,
              review_status, review_description, base_main_snapshot_seq,
              last_main_snapshot_seq, created_by_user_id, created_at,
              updated_at, archived_at, merged_at, merge_snapshot_seq
       FROM document_branches"#
}

fn decode_branch(row: &sqlx::postgres::PgRow) -> BranchRow {
    BranchRow {
        id: row.get("id"),
        main_document_id: row.get("main_document_id"),
        branch_document_id: row.get("branch_document_id"),
        name: row.get("name"),
        status: row.get("status"),
        review_status: row.get("review_status"),
        review_description: row.get("review_description"),
        base_main_snapshot_seq: row.get("base_main_snapshot_seq"),
        last_main_snapshot_seq: row.get("last_main_snapshot_seq"),
        created_by_user_id: row.get("created_by_user_id"),
        created_at: row.get("created_at"),
        updated_at: row.get("updated_at"),
        archived_at: row.get("archived_at"),
        merged_at: row.get("merged_at"),
        merge_snapshot_seq: row.get("merge_snapshot_seq"),
    }
}

fn branch_dto(row: &BranchRow) -> BranchResponse {
    BranchResponse {
        id: row.id,
        main_document_id: row.main_document_id,
        branch_document_id: row.branch_document_id,
        name: row.name.clone(),
        status: row.status.clone(),
        review_status: row.review_status.clone(),
        review_description: row.review_description.clone(),
        base_main_snapshot_seq: row.base_main_snapshot_seq,
        last_main_snapshot_seq: row.last_main_snapshot_seq,
        created_by_user_id: row.created_by_user_id,
        created_at: row.created_at,
        updated_at: row.updated_at,
        archived_at: row.archived_at,
        merged_at: row.merged_at,
        merge_snapshot_seq: row.merge_snapshot_seq,
    }
}

async fn find_branch(state: &AppState, branch_id: Uuid) -> Result<BranchRow, ApiError> {
    let sql = format!("{} WHERE id = $1", branch_select());
    let row = sqlx::query(&sql)
        .bind(branch_id)
        .fetch_optional(&state.pg)
        .await?
        .ok_or(ApiError::NotFound)?;
    Ok(decode_branch(&row))
}

async fn latest_heads_pool(
    state: &AppState,
    document_id: Uuid,
) -> Result<HashMap<String, SnapshotRef>, ApiError> {
    let rows = sqlx::query(
        r#"SELECT DISTINCT ON (page_id) page_id, snapshot_seq, s3_key, byte_len
           FROM document_snapshots WHERE document_id = $1
           ORDER BY page_id, snapshot_seq DESC"#,
    )
    .bind(document_id)
    .fetch_all(&state.pg)
    .await?;
    Ok(rows
        .into_iter()
        .map(|row| {
            let snap = SnapshotRef {
                page_id: row.get("page_id"),
                snapshot_seq: row.get("snapshot_seq"),
                s3_key: row.get("s3_key"),
                byte_len: row.get("byte_len"),
            };
            (snap.page_id.clone(), snap)
        })
        .collect())
}

async fn latest_heads_tx(
    tx: &mut Transaction<'_, Postgres>,
    document_id: Uuid,
) -> Result<HashMap<String, SnapshotRef>, ApiError> {
    let rows = sqlx::query(
        r#"SELECT DISTINCT ON (page_id) page_id, snapshot_seq, s3_key, byte_len
           FROM document_snapshots WHERE document_id = $1
           ORDER BY page_id, snapshot_seq DESC"#,
    )
    .bind(document_id)
    .fetch_all(&mut **tx)
    .await?;
    Ok(rows
        .into_iter()
        .map(|row| {
            let snap = SnapshotRef {
                page_id: row.get("page_id"),
                snapshot_seq: row.get("snapshot_seq"),
                s3_key: row.get("s3_key"),
                byte_len: row.get("byte_len"),
            };
            (snap.page_id.clone(), snap)
        })
        .collect())
}

async fn bases_pool(
    state: &AppState,
    branch_id: Uuid,
) -> Result<HashMap<String, SnapshotRef>, ApiError> {
    let rows = sqlx::query(
        "SELECT page_id, snapshot_seq, s3_key, byte_len FROM document_branch_bases WHERE branch_id = $1",
    )
    .bind(branch_id)
    .fetch_all(&state.pg)
    .await?;
    Ok(rows
        .into_iter()
        .map(|row| {
            let snap = SnapshotRef {
                page_id: row.get("page_id"),
                snapshot_seq: row.get("snapshot_seq"),
                s3_key: row.get("s3_key"),
                byte_len: row.get("byte_len"),
            };
            (snap.page_id.clone(), snap)
        })
        .collect())
}

async fn bases_tx(
    tx: &mut Transaction<'_, Postgres>,
    branch_id: Uuid,
) -> Result<HashMap<String, SnapshotRef>, ApiError> {
    let rows = sqlx::query(
        "SELECT page_id, snapshot_seq, s3_key, byte_len FROM document_branch_bases WHERE branch_id = $1",
    )
    .bind(branch_id)
    .fetch_all(&mut **tx)
    .await?;
    Ok(rows
        .into_iter()
        .map(|row| {
            let snap = SnapshotRef {
                page_id: row.get("page_id"),
                snapshot_seq: row.get("snapshot_seq"),
                s3_key: row.get("s3_key"),
                byte_len: row.get("byte_len"),
            };
            (snap.page_id.clone(), snap)
        })
        .collect())
}

fn same_snapshot(left: Option<&SnapshotRef>, right: Option<&SnapshotRef>) -> bool {
    match (left, right) {
        (None, None) => true,
        (Some(left), Some(right)) => left.s3_key == right.s3_key,
        _ => false,
    }
}

fn diff_changes(
    base: &HashMap<String, SnapshotRef>,
    main: &HashMap<String, SnapshotRef>,
    branch: &HashMap<String, SnapshotRef>,
) -> Vec<BranchChange> {
    let pages: BTreeSet<String> = base
        .keys()
        .chain(main.keys())
        .chain(branch.keys())
        .cloned()
        .collect();
    pages
        .into_iter()
        .filter_map(|page_id| {
            let base_snap = base.get(&page_id);
            let main_snap = main.get(&page_id);
            let branch_snap = branch.get(&page_id);
            let branch_changed = !same_snapshot(base_snap, branch_snap);
            let main_changed = !same_snapshot(base_snap, main_snap);
            if !branch_changed && !main_changed {
                return None;
            }
            let conflict = branch_changed && main_changed && !same_snapshot(main_snap, branch_snap);
            let change_kind = match (base_snap, branch_snap) {
                (None, Some(_)) => "added",
                (Some(_), None) => "removed",
                _ => "edited",
            };
            Some(BranchChange {
                page_id,
                change_kind: change_kind.to_owned(),
                branch_changed,
                main_changed,
                conflict,
                base_snapshot_seq: base_snap.map(|s| s.snapshot_seq),
                main_snapshot_seq: main_snap.map(|s| s.snapshot_seq),
                branch_snapshot_seq: branch_snap.map(|s| s.snapshot_seq),
            })
        })
        .collect()
}

pub async fn list_branches(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(document_id): Path<Uuid>,
) -> Result<Json<BranchListResponse>, ApiError> {
    let user_id = claims.user_id()?;
    require_document_role(&state.pg, user_id, document_id, DocRole::Viewer).await?;
    let sql = format!(
        "{} WHERE main_document_id = $1 ORDER BY updated_at DESC",
        branch_select()
    );
    let rows = sqlx::query(&sql)
        .bind(document_id)
        .fetch_all(&state.pg)
        .await?;
    Ok(Json(BranchListResponse {
        branches: rows
            .iter()
            .map(|row| branch_dto(&decode_branch(row)))
            .collect(),
    }))
}

pub async fn get_branch(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(branch_id): Path<Uuid>,
) -> Result<Json<BranchResponse>, ApiError> {
    let branch = find_branch(&state, branch_id).await?;
    require_document_role(
        &state.pg,
        claims.user_id()?,
        branch.main_document_id,
        DocRole::Viewer,
    )
    .await?;
    Ok(Json(branch_dto(&branch)))
}

pub async fn create_branch(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(main_document_id): Path<Uuid>,
    Json(req): Json<CreateBranchRequest>,
) -> Result<(StatusCode, Json<BranchResponse>), ApiError> {
    let user_id = claims.user_id()?;
    // Creating a branch materialises a writable document owned by the caller.
    // Requiring edit access here prevents a read-only collaborator from using
    // branching as an edit-permission escalation.
    require_document_role(&state.pg, user_id, main_document_id, DocRole::Editor).await?;
    let name = req.name.trim();
    if name.is_empty() || name.chars().count() > 120 {
        return Err(ApiError::BadRequest(
            "branch name must contain 1–120 characters".to_owned(),
        ));
    }

    let mut tx = state.pg.begin().await?;
    let main = sqlx::query(
        r#"SELECT workspace_id, project_id, name, storage_bucket, manifest_url,
                  thumbnail_url, kind, latest_snapshot_seq
           FROM documents WHERE id = $1 AND deleted_at IS NULL FOR UPDATE"#,
    )
    .bind(main_document_id)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or(ApiError::NotFound)?;
    let duplicate: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM document_branches WHERE main_document_id = $1 AND name = $2)",
    )
    .bind(main_document_id)
    .bind(name)
    .fetch_one(&mut *tx)
    .await?;
    if duplicate {
        return Err(ApiError::Conflict(
            "a branch with that name already exists".to_owned(),
        ));
    }

    let heads = latest_heads_tx(&mut tx, main_document_id).await?;
    let max_seq: i64 = sqlx::query_scalar(
        "SELECT COALESCE(MAX(snapshot_seq), 0)::bigint FROM document_snapshots WHERE document_id = $1",
    )
    .bind(main_document_id)
    .fetch_one(&mut *tx)
    .await?;
    let checkpoint_seq = if heads.is_empty() {
        max_seq
    } else {
        max_seq + 1
    };
    let operation_id = Uuid::now_v7();
    let created_at = Utc::now();
    if !heads.is_empty() {
        for snap in heads.values() {
            sqlx::query("INSERT INTO document_snapshots (document_id,page_id,snapshot_seq,s3_key,byte_len,created_at) VALUES ($1,$2,$3,$4,$5,$6)")
                .bind(main_document_id).bind(&snap.page_id).bind(checkpoint_seq)
                .bind(&snap.s3_key).bind(snap.byte_len).bind(created_at)
                .execute(&mut *tx).await?;
        }
        sqlx::query("INSERT INTO document_version_events (document_id,snapshot_seq,kind,title,description,actor_user_id,operation_id,created_at) VALUES ($1,$2,'branch_created',$3,$4,$5,$6,$7)")
            .bind(main_document_id).bind(checkpoint_seq)
            .bind(format!("Branch created · {name}"))
            .bind(format!("Created branch {name}."))
            .bind(user_id).bind(operation_id).bind(created_at)
            .execute(&mut *tx).await?;
        sqlx::query("UPDATE documents SET latest_snapshot_seq=$2,latest_update_seq=GREATEST(latest_update_seq,$2),updated_at=$3 WHERE id=$1")
            .bind(main_document_id)
            .bind(checkpoint_seq)
            .bind(created_at)
            .execute(&mut *tx)
            .await?;
    }

    let branch_id = Uuid::now_v7();
    let branch_document_id = Uuid::now_v7();
    let branch_doc_name = format!("{} / {name}", main.get::<String, _>("name"));
    sqlx::query(
        r#"INSERT INTO documents
              (id,workspace_id,project_id,name,owner_user_id,storage_bucket,
               manifest_url,thumbnail_url,kind,forked_from_document_id,
               latest_snapshot_seq,latest_update_seq)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$11)"#,
    )
    .bind(branch_document_id)
    .bind(main.get::<Uuid, _>("workspace_id"))
    .bind(main.get::<Option<Uuid>, _>("project_id"))
    .bind(branch_doc_name)
    .bind(user_id)
    .bind(main.get::<String, _>("storage_bucket"))
    .bind(main.get::<Option<String>, _>("manifest_url"))
    .bind(main.get::<Option<String>, _>("thumbnail_url"))
    .bind(main.get::<String, _>("kind"))
    .bind(main_document_id)
    .bind(checkpoint_seq)
    .execute(&mut *tx)
    .await?;
    // A branch is a first-class document and is opened through the normal
    // document/realtime permission path. Preserve both direct and group grants
    // from main so existing collaborators do not lose access on first reload.
    sqlx::query(
        r#"INSERT INTO document_acl
              (workspace_id,document_id,principal_type,principal_id,role,added_at)
           SELECT workspace_id,$2,principal_type,principal_id,role,added_at
           FROM document_acl WHERE document_id = $1"#,
    )
    .bind(main_document_id)
    .bind(branch_document_id)
    .execute(&mut *tx)
    .await?;
    sqlx::query(
        r#"INSERT INTO document_group_acl (document_id,group_id,role,granted_at)
           SELECT $2,group_id,role,granted_at
           FROM document_group_acl WHERE document_id = $1"#,
    )
    .bind(main_document_id)
    .bind(branch_document_id)
    .execute(&mut *tx)
    .await?;
    for snap in heads.values() {
        sqlx::query("INSERT INTO document_snapshots (document_id,page_id,snapshot_seq,s3_key,byte_len,created_at) VALUES ($1,$2,$3,$4,$5,$6)")
            .bind(branch_document_id).bind(&snap.page_id).bind(checkpoint_seq)
            .bind(&snap.s3_key).bind(snap.byte_len).bind(created_at)
            .execute(&mut *tx).await?;
    }
    sqlx::query(
        r#"INSERT INTO document_branches
              (id,main_document_id,branch_document_id,name,base_main_snapshot_seq,
               last_main_snapshot_seq,created_by_user_id,created_at,updated_at)
           VALUES ($1,$2,$3,$4,$5,$5,$6,$7,$7)"#,
    )
    .bind(branch_id)
    .bind(main_document_id)
    .bind(branch_document_id)
    .bind(name)
    .bind(checkpoint_seq)
    .bind(user_id)
    .bind(created_at)
    .execute(&mut *tx)
    .await?;
    for snap in heads.values() {
        sqlx::query("INSERT INTO document_branch_bases (branch_id,page_id,snapshot_seq,s3_key,byte_len,updated_at) VALUES ($1,$2,$3,$4,$5,$6)")
            .bind(branch_id).bind(&snap.page_id).bind(checkpoint_seq)
            .bind(&snap.s3_key).bind(snap.byte_len).bind(created_at)
            .execute(&mut *tx).await?;
    }
    let event = DocEventPayload {
        event_id: Uuid::now_v7(),
        kind: "branch_created".to_owned(),
        document_id: main_document_id,
        actor_user_id: user_id,
        at: created_at,
        revision: Some(checkpoint_seq),
        previous_revision: Some(main.get("latest_snapshot_seq")),
        source_snapshot_seq: None,
        operation_id: Some(operation_id),
        branch_id: Some(branch_id),
        reload_required: false,
    };
    enqueue_document_event(&mut tx, &event).await?;
    tx.commit().await?;
    publish_document_event_fast_path(&state, &event).await;

    let row = find_branch(&state, branch_id).await?;
    Ok((StatusCode::CREATED, Json(branch_dto(&row))))
}

pub async fn update_branch(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(branch_id): Path<Uuid>,
    Json(req): Json<UpdateBranchRequest>,
) -> Result<Json<BranchResponse>, ApiError> {
    let branch = find_branch(&state, branch_id).await?;
    let user_id = claims.user_id()?;
    require_document_role(&state.pg, user_id, branch.main_document_id, DocRole::Editor).await?;
    let Some(name) = req.name.as_deref().map(str::trim) else {
        return Ok(Json(branch_dto(&branch)));
    };
    if name.is_empty() || name.chars().count() > 120 {
        return Err(ApiError::BadRequest(
            "branch name must contain 1–120 characters".to_owned(),
        ));
    }
    if branch.status == "merged" {
        return Err(ApiError::Conflict("merged branches are locked".to_owned()));
    }
    sqlx::query("UPDATE document_branches SET name = $2, updated_at = now() WHERE id = $1")
        .bind(branch_id)
        .bind(name)
        .execute(&state.pg)
        .await?;
    Ok(Json(branch_dto(&find_branch(&state, branch_id).await?)))
}

async fn set_archived(
    state: &AppState,
    user_id: Uuid,
    branch_id: Uuid,
    restore: bool,
) -> Result<BranchResponse, ApiError> {
    let branch = find_branch(state, branch_id).await?;
    require_document_role(&state.pg, user_id, branch.main_document_id, DocRole::Editor).await?;
    if branch.status == "merged" {
        return Err(ApiError::Conflict(
            "merged branches cannot be restored".to_owned(),
        ));
    }
    let expected = if restore { "archived" } else { "active" };
    if branch.status != expected {
        return Err(ApiError::Conflict(format!("branch is {}", branch.status)));
    }
    let status = if restore { "active" } else { "archived" };
    sqlx::query(
        "UPDATE document_branches SET status = $2, archived_at = CASE WHEN $2 = 'archived' THEN now() ELSE NULL END, updated_at = now() WHERE id = $1",
    )
    .bind(branch_id).bind(status).execute(&state.pg).await?;
    Ok(branch_dto(&find_branch(state, branch_id).await?))
}

pub async fn archive_branch(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(branch_id): Path<Uuid>,
) -> Result<Json<BranchResponse>, ApiError> {
    Ok(Json(
        set_archived(&state, claims.user_id()?, branch_id, false).await?,
    ))
}

pub async fn restore_branch(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(branch_id): Path<Uuid>,
) -> Result<Json<BranchResponse>, ApiError> {
    Ok(Json(
        set_archived(&state, claims.user_id()?, branch_id, true).await?,
    ))
}

async fn reviewers(
    state: &AppState,
    branch_id: Uuid,
) -> Result<Vec<BranchReviewerResponse>, ApiError> {
    let rows = sqlx::query(
        "SELECT reviewer_user_id,status,note,responded_at FROM document_branch_reviewers WHERE branch_id = $1 ORDER BY created_at",
    )
    .bind(branch_id).fetch_all(&state.pg).await?;
    Ok(rows
        .into_iter()
        .map(|row| BranchReviewerResponse {
            user_id: row.get("reviewer_user_id"),
            status: row.get("status"),
            note: row.get("note"),
            responded_at: row.get("responded_at"),
        })
        .collect())
}

pub async fn review_branch(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(branch_id): Path<Uuid>,
) -> Result<Json<BranchReviewResponse>, ApiError> {
    let branch = find_branch(&state, branch_id).await?;
    require_document_role(
        &state.pg,
        claims.user_id()?,
        branch.main_document_id,
        DocRole::Viewer,
    )
    .await?;
    let base = bases_pool(&state, branch.id).await?;
    let main = latest_heads_pool(&state, branch.main_document_id).await?;
    let branch_heads = latest_heads_pool(&state, branch.branch_document_id).await?;
    let changes = diff_changes(&base, &main, &branch_heads);
    let conflict_count = changes.iter().filter(|change| change.conflict).count();
    let changed_count = changes
        .iter()
        .filter(|change| change.branch_changed)
        .count();
    Ok(Json(BranchReviewResponse {
        branch: branch_dto(&branch),
        changes,
        reviewers: reviewers(&state, branch_id).await?,
        changed_count,
        conflict_count,
        main_head_seq: main.values().map(|s| s.snapshot_seq).max().unwrap_or(0),
        branch_head_seq: branch_heads
            .values()
            .map(|s| s.snapshot_seq)
            .max()
            .unwrap_or(0),
    }))
}

pub async fn request_review(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(branch_id): Path<Uuid>,
    Json(req): Json<RequestBranchReviewRequest>,
) -> Result<Json<BranchReviewResponse>, ApiError> {
    let branch = find_branch(&state, branch_id).await?;
    let user_id = claims.user_id()?;
    require_document_role(&state.pg, user_id, branch.main_document_id, DocRole::Viewer).await?;
    if branch.status != "active" {
        return Err(ApiError::Conflict(
            "only active branches can be reviewed".to_owned(),
        ));
    }
    let reviewer_ids = BTreeSet::from_iter(req.reviewer_ids);
    if reviewer_ids.is_empty() {
        return Err(ApiError::BadRequest(
            "at least one reviewer is required".to_owned(),
        ));
    }
    // A selected reviewer must be able to open the main document; otherwise
    // the request would create a permanently unanswerable review row.
    for reviewer_id in &reviewer_ids {
        match require_document_role(
            &state.pg,
            *reviewer_id,
            branch.main_document_id,
            DocRole::Viewer,
        )
        .await
        {
            Ok(_) => {}
            Err(ApiError::NotFound | ApiError::Forbidden) => {
                return Err(ApiError::BadRequest(
                    "reviewer cannot access this document".to_owned(),
                ));
            }
            Err(error) => return Err(error),
        }
    }
    let mut tx = state.pg.begin().await?;
    sqlx::query("UPDATE document_branches SET review_status = 'in_review', review_description = $2, review_requested_by = $3, review_requested_at = now(), updated_at = now() WHERE id = $1")
        .bind(branch_id).bind(req.description.as_deref()).bind(user_id)
        .execute(&mut *tx).await?;
    sqlx::query("DELETE FROM document_branch_reviewers WHERE branch_id = $1")
        .bind(branch_id)
        .execute(&mut *tx)
        .await?;
    for reviewer_id in reviewer_ids {
        sqlx::query(
            "INSERT INTO document_branch_reviewers (branch_id,reviewer_user_id) VALUES ($1,$2)",
        )
        .bind(branch_id)
        .bind(reviewer_id)
        .execute(&mut *tx)
        .await?;
    }
    tx.commit().await?;
    review_branch(State(state), claims, Path(branch_id)).await
}

pub async fn respond_review(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(branch_id): Path<Uuid>,
    Json(req): Json<RespondBranchReviewRequest>,
) -> Result<Json<BranchReviewResponse>, ApiError> {
    let branch = find_branch(&state, branch_id).await?;
    let user_id = claims.user_id()?;
    require_document_role(&state.pg, user_id, branch.main_document_id, DocRole::Viewer).await?;
    if !matches!(req.status.as_str(), "approved" | "changes_suggested") {
        return Err(ApiError::BadRequest(
            "review status must be approved or changes_suggested".to_owned(),
        ));
    }
    let result = sqlx::query("UPDATE document_branch_reviewers SET status = $3, note = $4, responded_at = now() WHERE branch_id = $1 AND reviewer_user_id = $2")
        .bind(branch_id).bind(user_id).bind(&req.status).bind(req.note.as_deref())
        .execute(&state.pg).await?;
    if result.rows_affected() == 0 {
        return Err(ApiError::Forbidden);
    }
    let aggregate: String = sqlx::query_scalar(
        r#"SELECT CASE
             WHEN BOOL_OR(status = 'changes_suggested') THEN 'changes_suggested'
             WHEN BOOL_AND(status = 'approved') THEN 'approved'
             ELSE 'in_review' END
           FROM document_branch_reviewers WHERE branch_id = $1"#,
    )
    .bind(branch_id)
    .fetch_one(&state.pg)
    .await?;
    sqlx::query(
        "UPDATE document_branches SET review_status = $2, updated_at = now() WHERE id = $1",
    )
    .bind(branch_id)
    .bind(aggregate)
    .execute(&state.pg)
    .await?;
    review_branch(State(state), claims, Path(branch_id)).await
}

async fn persist_conflicts(
    tx: &mut Transaction<'_, Postgres>,
    branch_id: Uuid,
    operation_kind: &str,
    operation_id: Uuid,
    changes: &[BranchChange],
    base: &HashMap<String, SnapshotRef>,
    main: &HashMap<String, SnapshotRef>,
    branch: &HashMap<String, SnapshotRef>,
) -> Result<(), ApiError> {
    for change in changes.iter().filter(|change| change.conflict) {
        let b = base.get(&change.page_id);
        let m = main.get(&change.page_id);
        let r = branch.get(&change.page_id);
        sqlx::query(
            r#"INSERT INTO document_branch_conflicts
                 (id,branch_id,operation_kind,operation_id,page_id,
                  base_snapshot_seq,main_snapshot_seq,branch_snapshot_seq,
                  base_s3_key,main_s3_key,branch_s3_key)
               VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
               ON CONFLICT (branch_id,operation_kind,page_id) DO UPDATE SET
                 operation_id = EXCLUDED.operation_id,
                 base_snapshot_seq = EXCLUDED.base_snapshot_seq,
                 main_snapshot_seq = EXCLUDED.main_snapshot_seq,
                 branch_snapshot_seq = EXCLUDED.branch_snapshot_seq,
                 base_s3_key = EXCLUDED.base_s3_key,
                 main_s3_key = EXCLUDED.main_s3_key,
                 branch_s3_key = EXCLUDED.branch_s3_key,
                 resolution = NULL, resolved_by_user_id = NULL, resolved_at = NULL,
                 created_at = now()"#,
        )
        .bind(Uuid::now_v7())
        .bind(branch_id)
        .bind(operation_kind)
        .bind(operation_id)
        .bind(&change.page_id)
        .bind(b.map(|s| s.snapshot_seq))
        .bind(m.map(|s| s.snapshot_seq))
        .bind(r.map(|s| s.snapshot_seq))
        .bind(b.map(|s| s.s3_key.as_str()))
        .bind(m.map(|s| s.s3_key.as_str()))
        .bind(r.map(|s| s.s3_key.as_str()))
        .execute(&mut **tx)
        .await?;
    }
    Ok(())
}

async fn completed_operation_sequences_pool(
    state: &AppState,
    document_id: Uuid,
    operation_id: Uuid,
    before_kind: &str,
    result_kind: &str,
) -> Result<Option<(i64, i64)>, ApiError> {
    let rows = sqlx::query(
        r#"SELECT kind,snapshot_seq FROM document_version_events
           WHERE document_id=$1 AND operation_id=$2 AND kind = ANY($3)"#,
    )
    .bind(document_id)
    .bind(operation_id)
    .bind(vec![before_kind, result_kind])
    .fetch_all(&state.pg)
    .await?;
    let before = rows
        .iter()
        .find(|row| row.get::<String, _>("kind") == before_kind)
        .map(|row| row.get::<i64, _>("snapshot_seq"));
    let result = rows
        .iter()
        .find(|row| row.get::<String, _>("kind") == result_kind)
        .map(|row| row.get::<i64, _>("snapshot_seq"));
    Ok(before.zip(result))
}

async fn completed_operation_sequences_tx(
    tx: &mut Transaction<'_, Postgres>,
    document_id: Uuid,
    operation_id: Uuid,
    before_kind: &str,
    result_kind: &str,
) -> Result<Option<(i64, i64)>, ApiError> {
    let rows = sqlx::query(
        r#"SELECT kind,snapshot_seq FROM document_version_events
           WHERE document_id=$1 AND operation_id=$2 AND kind = ANY($3)"#,
    )
    .bind(document_id)
    .bind(operation_id)
    .bind(vec![before_kind, result_kind])
    .fetch_all(&mut **tx)
    .await?;
    let before = rows
        .iter()
        .find(|row| row.get::<String, _>("kind") == before_kind)
        .map(|row| row.get::<i64, _>("snapshot_seq"));
    let result = rows
        .iter()
        .find(|row| row.get::<String, _>("kind") == result_kind)
        .map(|row| row.get::<i64, _>("snapshot_seq"));
    Ok(before.zip(result))
}

async fn completed_operation_response(
    state: &AppState,
    branch_id: Uuid,
    operation_id: Uuid,
    before_checkpoint_seq: i64,
    result_checkpoint_seq: i64,
) -> Result<BranchOperationResponse, ApiError> {
    let branch = find_branch(state, branch_id).await?;
    let base = bases_pool(state, branch_id).await?;
    let main = latest_heads_pool(state, branch.main_document_id).await?;
    let branch_heads = latest_heads_pool(state, branch.branch_document_id).await?;
    let changed_count = diff_changes(&base, &main, &branch_heads)
        .iter()
        .filter(|change| change.branch_changed)
        .count();
    Ok(BranchOperationResponse {
        branch: branch_dto(&branch),
        before_checkpoint_seq,
        result_checkpoint_seq,
        operation_id,
        changed_count,
    })
}

async fn insert_checkpoint(
    tx: &mut Transaction<'_, Postgres>,
    document_id: Uuid,
    seq: i64,
    snapshots: &[SnapshotRef],
    created_at: DateTime<Utc>,
) -> Result<(), ApiError> {
    for snap in snapshots {
        sqlx::query("INSERT INTO document_snapshots (document_id,page_id,snapshot_seq,s3_key,byte_len,created_at) VALUES ($1,$2,$3,$4,$5,$6)")
            .bind(document_id).bind(&snap.page_id).bind(seq).bind(&snap.s3_key)
            .bind(snap.byte_len).bind(created_at).execute(&mut **tx).await?;
    }
    Ok(())
}

async fn apply_operation(
    state: &AppState,
    user_id: Uuid,
    branch_id: Uuid,
    req: ApplyBranchOperationRequest,
    operation_kind: &str,
) -> Result<BranchOperationResponse, ApiError> {
    let branch = find_branch(state, branch_id).await?;
    require_document_role(&state.pg, user_id, branch.main_document_id, DocRole::Editor).await?;
    let operation_id = req.operation_id.unwrap_or_else(Uuid::now_v7);
    let (target_document_id, before_kind, result_kind, before_title, result_title) =
        if operation_kind == "merge" {
            (
                branch.main_document_id,
                "before_merge",
                "branch_merged",
                format!("Before merging {}", branch.name),
                format!("Branch merged · {}", branch.name),
            )
        } else {
            (
                branch.branch_document_id,
                "before_update",
                "updated_from_main",
                "Before update".to_owned(),
                "Updated from main".to_owned(),
            )
        };
    // A client may retry after losing the success response. This lookup must
    // run before the merged/active guard so merge retries remain successful.
    if let Some((before_seq, result_seq)) = completed_operation_sequences_pool(
        state,
        target_document_id,
        operation_id,
        before_kind,
        result_kind,
    )
    .await?
    {
        return completed_operation_response(
            state,
            branch_id,
            operation_id,
            before_seq,
            result_seq,
        )
        .await;
    }
    if branch.status != "active" {
        return Err(ApiError::Conflict(
            "only active branches can be updated or merged".to_owned(),
        ));
    }
    let resolution_map: HashMap<String, String> = req
        .resolutions
        .iter()
        .map(|resolution| (resolution.page_id.clone(), resolution.choice.clone()))
        .collect();
    if resolution_map
        .values()
        .any(|choice| !matches!(choice.as_str(), "main" | "branch"))
    {
        return Err(ApiError::BadRequest(
            "conflict choice must be main or branch".to_owned(),
        ));
    }

    let mut tx = state.pg.begin().await?;
    // Deterministic lock order prevents two cross-document operations from
    // deadlocking while still fencing realtime snapshot writers.
    let lock_rows = sqlx::query(
        "SELECT id, latest_snapshot_seq FROM documents WHERE id = ANY($1) ORDER BY id FOR UPDATE",
    )
    .bind(vec![branch.main_document_id, branch.branch_document_id])
    .fetch_all(&mut *tx)
    .await?;
    let heads_by_doc: HashMap<Uuid, i64> = lock_rows
        .into_iter()
        .map(|row| (row.get("id"), row.get("latest_snapshot_seq")))
        .collect();
    // Close the race between the preflight idempotency lookup and acquiring
    // the document locks: a concurrent identical request may have committed
    // while this request was waiting.
    if let Some((before_seq, result_seq)) = completed_operation_sequences_tx(
        &mut tx,
        target_document_id,
        operation_id,
        before_kind,
        result_kind,
    )
    .await?
    {
        tx.commit().await?;
        return completed_operation_response(
            state,
            branch_id,
            operation_id,
            before_seq,
            result_seq,
        )
        .await;
    }
    let main_head = *heads_by_doc
        .get(&branch.main_document_id)
        .ok_or(ApiError::NotFound)?;
    let branch_head = *heads_by_doc
        .get(&branch.branch_document_id)
        .ok_or(ApiError::NotFound)?;
    if req
        .expected_main_head_seq
        .is_some_and(|expected| expected != main_head)
        || req
            .expected_branch_head_seq
            .is_some_and(|expected| expected != branch_head)
    {
        return Err(ApiError::Conflict(
            "main or branch changed while the review was open; refresh the review".to_owned(),
        ));
    }

    let base = bases_tx(&mut tx, branch_id).await?;
    let main = latest_heads_tx(&mut tx, branch.main_document_id).await?;
    let branch_heads = latest_heads_tx(&mut tx, branch.branch_document_id).await?;
    let changes = diff_changes(&base, &main, &branch_heads);
    let unresolved: Vec<_> = changes
        .iter()
        .filter(|change| change.conflict && !resolution_map.contains_key(&change.page_id))
        .collect();
    if changes.iter().any(|change| change.conflict) {
        // Persist both unresolved conflicts and accepted choices. On the
        // successful path the rows become a recovery/audit record instead of
        // disappearing as soon as the operation commits.
        persist_conflicts(
            &mut tx,
            branch_id,
            operation_kind,
            operation_id,
            &changes,
            &base,
            &main,
            &branch_heads,
        )
        .await?;
    }
    if !unresolved.is_empty() {
        tx.commit().await?;
        return Err(ApiError::Conflict(format!(
            "{} conflict{} require a main-or-branch choice",
            unresolved.len(),
            if unresolved.len() == 1 { "" } else { "s" }
        )));
    }

    let pages: BTreeSet<String> = base
        .keys()
        .chain(main.keys())
        .chain(branch_heads.keys())
        .cloned()
        .collect();
    let mut result_snapshots = Vec::new();
    for page_id in pages {
        let base_snap = base.get(&page_id);
        let main_snap = main.get(&page_id);
        let branch_snap = branch_heads.get(&page_id);
        let branch_changed = !same_snapshot(base_snap, branch_snap);
        let main_changed = !same_snapshot(base_snap, main_snap);
        let chosen = if branch_changed && main_changed && !same_snapshot(main_snap, branch_snap) {
            match resolution_map.get(&page_id).map(String::as_str) {
                Some("branch") => branch_snap,
                _ => main_snap,
            }
        } else if branch_changed {
            branch_snap
        } else {
            main_snap
        };
        if let Some(chosen) = chosen {
            result_snapshots.push(chosen.clone());
        }
    }

    let current_target = if operation_kind == "merge" {
        &main
    } else {
        &branch_heads
    };
    let max_seq: i64 = sqlx::query_scalar(
        "SELECT COALESCE(MAX(snapshot_seq), 0)::bigint FROM document_snapshots WHERE document_id = $1",
    ).bind(target_document_id).fetch_one(&mut *tx).await?;
    let before_seq = max_seq + 1;
    let result_seq = max_seq + 2;
    let created_at = Utc::now();
    insert_checkpoint(
        &mut tx,
        target_document_id,
        before_seq,
        &current_target.values().cloned().collect::<Vec<_>>(),
        created_at,
    )
    .await?;
    insert_checkpoint(
        &mut tx,
        target_document_id,
        result_seq,
        &result_snapshots,
        created_at,
    )
    .await?;
    for (seq, kind, title) in [
        (before_seq, before_kind, before_title),
        (result_seq, result_kind, result_title),
    ] {
        sqlx::query("INSERT INTO document_version_events (document_id,snapshot_seq,kind,title,description,actor_user_id,operation_id,created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)")
            .bind(target_document_id).bind(seq).bind(kind).bind(title)
            .bind(req.description.as_deref()).bind(user_id).bind(operation_id).bind(created_at)
            .execute(&mut *tx).await?;
    }
    sqlx::query("UPDATE documents SET latest_snapshot_seq=$2,latest_update_seq=GREATEST(latest_update_seq,$2),updated_at=$3 WHERE id=$1")
        .bind(target_document_id)
        .bind(result_seq)
        .bind(created_at)
        .execute(&mut *tx)
        .await?;

    if operation_kind == "merge" {
        sqlx::query("UPDATE document_branches SET status='merged',review_status='merged',archived_at=$2,merged_at=$2,merged_by_user_id=$3,merge_snapshot_seq=$4,merge_operation_id=$5,updated_at=$2 WHERE id=$1")
            .bind(branch_id).bind(created_at).bind(user_id).bind(result_seq).bind(operation_id)
            .execute(&mut *tx).await?;
    } else {
        sqlx::query("DELETE FROM document_branch_bases WHERE branch_id = $1")
            .bind(branch_id)
            .execute(&mut *tx)
            .await?;
        for snap in main.values() {
            sqlx::query("INSERT INTO document_branch_bases (branch_id,page_id,snapshot_seq,s3_key,byte_len,updated_at) VALUES ($1,$2,$3,$4,$5,$6)")
                .bind(branch_id).bind(&snap.page_id).bind(snap.snapshot_seq)
                .bind(&snap.s3_key).bind(snap.byte_len).bind(created_at)
                .execute(&mut *tx).await?;
        }
        sqlx::query("UPDATE document_branches SET base_main_snapshot_seq=$2,last_main_snapshot_seq=$2,updated_at=$3 WHERE id=$1")
            .bind(branch_id).bind(main_head).bind(created_at).execute(&mut *tx).await?;
    }
    for change in changes.iter().filter(|change| change.conflict) {
        let choice = resolution_map
            .get(&change.page_id)
            .expect("unresolved conflicts returned before checkpointing");
        sqlx::query(
            r#"UPDATE document_branch_conflicts
               SET operation_id=$4,resolution=$3,resolved_by_user_id=$5,
                   resolved_at=$6
               WHERE branch_id=$1 AND operation_kind=$2 AND page_id=$7"#,
        )
        .bind(branch_id)
        .bind(operation_kind)
        .bind(choice)
        .bind(operation_id)
        .bind(user_id)
        .bind(created_at)
        .bind(&change.page_id)
        .execute(&mut *tx)
        .await?;
    }
    let target_event = DocEventPayload {
        event_id: Uuid::now_v7(),
        kind: if operation_kind == "merge" {
            "branch_merged"
        } else {
            "branch_updated"
        }
        .to_owned(),
        document_id: target_document_id,
        actor_user_id: user_id,
        at: created_at,
        revision: Some(result_seq),
        previous_revision: Some(if operation_kind == "merge" {
            main_head
        } else {
            branch_head
        }),
        source_snapshot_seq: None,
        operation_id: Some(operation_id),
        branch_id: Some(branch_id),
        reload_required: true,
    };
    let mut committed_events = vec![target_event];
    if operation_kind == "merge" {
        // Main-room peers must load the merged checkpoint; branch-room peers
        // must stop writing to the now-locked branch. Both rooms receive the
        // ordered reload/fence event before realtime evicts them.
        let branch_event = DocEventPayload {
            event_id: Uuid::now_v7(),
            kind: "branch_merged".to_owned(),
            document_id: branch.branch_document_id,
            actor_user_id: user_id,
            at: created_at,
            revision: Some(branch_head),
            previous_revision: Some(branch_head),
            source_snapshot_seq: Some(result_seq),
            operation_id: Some(operation_id),
            branch_id: Some(branch_id),
            reload_required: true,
        };
        committed_events.push(branch_event);
    }
    for event in &committed_events {
        enqueue_document_event(&mut tx, event).await?;
    }
    tx.commit().await?;
    for event in &committed_events {
        publish_document_event_fast_path(state, event).await;
    }
    Ok(BranchOperationResponse {
        branch: branch_dto(&find_branch(state, branch_id).await?),
        before_checkpoint_seq: before_seq,
        result_checkpoint_seq: result_seq,
        operation_id,
        changed_count: changes
            .iter()
            .filter(|change| change.branch_changed)
            .count(),
    })
}

pub async fn update_from_main(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(branch_id): Path<Uuid>,
    Json(req): Json<ApplyBranchOperationRequest>,
) -> Result<Json<BranchOperationResponse>, ApiError> {
    Ok(Json(
        apply_operation(&state, claims.user_id()?, branch_id, req, "update").await?,
    ))
}

pub async fn merge_branch(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(branch_id): Path<Uuid>,
    Json(req): Json<ApplyBranchOperationRequest>,
) -> Result<Json<BranchOperationResponse>, ApiError> {
    Ok(Json(
        apply_operation(&state, claims.user_id()?, branch_id, req, "merge").await?,
    ))
}

pub async fn list_conflicts(
    State(state): State<AppState>,
    claims: AuthClaims,
    Path(branch_id): Path<Uuid>,
) -> Result<Json<BranchConflictsResponse>, ApiError> {
    let branch = find_branch(&state, branch_id).await?;
    require_document_role(
        &state.pg,
        claims.user_id()?,
        branch.main_document_id,
        DocRole::Viewer,
    )
    .await?;
    let rows = sqlx::query(
        r#"SELECT id,operation_kind,operation_id,page_id,base_snapshot_seq,
                  main_snapshot_seq,branch_snapshot_seq,resolution
           FROM document_branch_conflicts WHERE branch_id=$1 ORDER BY created_at,page_id"#,
    )
    .bind(branch_id)
    .fetch_all(&state.pg)
    .await?;
    Ok(Json(BranchConflictsResponse {
        conflicts: rows
            .into_iter()
            .map(|row| BranchConflictResponse {
                id: row.get("id"),
                operation_kind: row.get("operation_kind"),
                operation_id: row.get("operation_id"),
                page_id: row.get("page_id"),
                base_snapshot_seq: row.get("base_snapshot_seq"),
                main_snapshot_seq: row.get("main_snapshot_seq"),
                branch_snapshot_seq: row.get("branch_snapshot_seq"),
                resolution: row.get("resolution"),
            })
            .collect(),
    }))
}
