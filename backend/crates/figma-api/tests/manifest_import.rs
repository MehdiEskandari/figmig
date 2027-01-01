//! Import-front-door coverage for the shared converter manifest contract.

mod common;

use axum::http::StatusCode;
use axum::routing::get;
use axum::{Json, Router};
use figma_protocol::rest::{DocumentResponse, ErrorResponse, ImportDocumentRequest};
use serde_json::Value;
use tokio::net::TcpListener;

use crate::common::*;

async fn serve_manifest(manifest: Value) -> String {
    let listener = TcpListener::bind("127.0.0.1:0")
        .await
        .expect("bind manifest server");
    let address = listener.local_addr().expect("manifest address");
    let app = Router::new().route(
        "/manifest.json",
        get({
            let manifest = manifest.clone();
            move || {
                let manifest = manifest.clone();
                async move { Json(manifest) }
            }
        }),
    );
    tokio::spawn(async move {
        axum::serve(listener, app).await.expect("manifest server");
    });
    format!("http://{address}/manifest.json")
}

#[tokio::test]
async fn import_fetches_validates_and_derives_relative_thumbnail_url() {
    let env = make_env().await;
    let owner = seed_user(&env.state).await;
    let workspace_id = seed_workspace_for(&env.state, owner.id).await;
    let token = login_user(&env.router, &owner).await.access_token;
    let manifest_url = serve_manifest(serde_json::json!({
        "schemaVersion": 1,
        "pages": [{"id":"page-1", "topLevelIds":["frame-1"]}],
        "nodes": [{
            "id":"frame-1", "pageId":"page-1", "type":"FRAME",
            "x":0, "y":0, "width":100, "height":60
        }],
        "imageMap": {},
        "thumbnailUrl": "thumbnail.png"
    }))
    .await;

    let (status, body) = send_json(
        &env.router,
        "POST",
        "/v1/documents/import",
        &ImportDocumentRequest {
            workspace_id,
            project_id: None,
            draft: false,
            name: "Validated import".to_owned(),
            manifest_url: manifest_url.clone(),
            thumbnail_url: None,
        },
        Some(&token),
    )
    .await;
    assert_eq!(
        status,
        StatusCode::CREATED,
        "{}",
        String::from_utf8_lossy(&body)
    );
    let document: DocumentResponse = decode(&body);
    assert_eq!(
        document.manifest_url.as_deref(),
        Some(manifest_url.as_str())
    );
    assert_eq!(
        document.thumbnail_url.as_deref(),
        Some(
            manifest_url
                .replace("manifest.json", "thumbnail.png")
                .as_str()
        )
    );
}

#[tokio::test]
async fn import_rejects_manifest_contract_violations_before_creating_document() {
    let env = make_env().await;
    let owner = seed_user(&env.state).await;
    let workspace_id = seed_workspace_for(&env.state, owner.id).await;
    let token = login_user(&env.router, &owner).await.access_token;
    let manifest_url = serve_manifest(serde_json::json!({
        "schemaVersion": 1,
        "pages": [{"id":"page-1"}],
        "nodes": [{"id":"duplicate"}, {"id":"duplicate"}],
        "imageMap": {}
    }))
    .await;

    let (status, body) = send_json(
        &env.router,
        "POST",
        "/v1/documents/import",
        &ImportDocumentRequest {
            workspace_id,
            project_id: None,
            draft: false,
            name: "Must not persist".to_owned(),
            manifest_url,
            thumbnail_url: None,
        },
        Some(&token),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    let error: ErrorResponse = decode(&body);
    assert_eq!(error.code, "bad_request");
    assert!(
        error.message.contains("duplicate node id"),
        "{}",
        error.message
    );

    let count: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM documents WHERE workspace_id = $1 AND name = 'Must not persist'",
    )
    .bind(workspace_id)
    .fetch_one(&env.state.pg)
    .await
    .expect("count documents");
    assert_eq!(count, 0);
}

#[tokio::test]
async fn draft_import_bypasses_workspace_document_cap() {
    let env = make_env().await;
    let owner = seed_user(&env.state).await;
    let workspace_id = seed_workspace_for(&env.state, owner.id).await;
    let token = login_user(&env.router, &owner).await.access_token;
    for _ in 0..10 {
        seed_doc_in(&env.state, workspace_id, owner.id).await;
    }
    let manifest_url = serve_manifest(serde_json::json!({
        "schemaVersion": 1,
        "pages": [{"id":"page-1", "topLevelIds":["frame-1"]}],
        "nodes": [{
            "id":"frame-1", "pageId":"page-1", "type":"FRAME",
            "x":0, "y":0, "width":100, "height":60
        }],
        "imageMap": {}
    }))
    .await;

    let (status, body) = send_json(
        &env.router,
        "POST",
        "/v1/documents/import",
        &ImportDocumentRequest {
            workspace_id,
            project_id: None,
            draft: true,
            name: "Personal draft import".to_owned(),
            manifest_url,
            thumbnail_url: None,
        },
        Some(&token),
    )
    .await;
    assert_eq!(
        status,
        StatusCode::CREATED,
        "{}",
        String::from_utf8_lossy(&body)
    );
}

/// Manual regression for converter manifests that exceed the former 128 MiB
/// ceiling. The normal test suite keeps this ignored because the supplied URL
/// can represent hundreds of MiB of JSON and intentionally exercises the
/// materialized import path's practical memory cost.
#[tokio::test]
#[ignore = "set FIGMIG_LARGE_MANIFEST_URL to a local converter manifest"]
async fn import_accepts_large_manifest_above_the_previous_ceiling() {
    let manifest_url = std::env::var("FIGMIG_LARGE_MANIFEST_URL")
        .expect("FIGMIG_LARGE_MANIFEST_URL must point to a converter manifest");
    let env = make_env().await;
    let owner = seed_user(&env.state).await;
    let workspace_id = seed_workspace_for(&env.state, owner.id).await;
    let token = login_user(&env.router, &owner).await.access_token;

    let (status, body) = send_json(
        &env.router,
        "POST",
        "/v1/documents/import",
        &ImportDocumentRequest {
            workspace_id,
            project_id: None,
            draft: false,
            name: "Large manifest import smoke".to_owned(),
            manifest_url: manifest_url.clone(),
            thumbnail_url: None,
        },
        Some(&token),
    )
    .await;
    assert_eq!(
        status,
        StatusCode::CREATED,
        "{}",
        String::from_utf8_lossy(&body)
    );
    let document: DocumentResponse = decode(&body);
    assert_eq!(
        document.manifest_url.as_deref(),
        Some(manifest_url.as_str())
    );
}
