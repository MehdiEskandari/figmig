//! Integration tests for `POST /v1/documents/{id}/assets` — the
//! content-addressed image-upload surface the paste/drag handler
//! in the viewer calls to stash bitmap bytes server-side. Limits:
//! 10 MiB, image/* only (closed allowlist), SVG with `<script` is
//! rejected.
//!
//! ## Why most tests are `#[ignore]`
//!
//! The handler short-circuits to 503 when `state.s3` is `None`, and
//! the canonical `make_env()` in `common/mod.rs` wires `s3: None`
//! to keep the test binary independent of MinIO. The full
//! happy-path / dedup / size / mime / SVG-XSS suite therefore
//! requires a running S3-compatible endpoint reachable from the
//! test process — `#[ignore]` keeps the default `cargo test` run
//! green while still letting `cargo test -- --ignored` exercise
//! them against a MinIO container.
//!
//! The role-check assertion (`asset_upload_requires_editor`) runs
//! before the S3 short-circuit, so it remains active and locks in
//! the permission contract even without MinIO.

mod common;

use axum::body::Body;
use axum::http::{Request, StatusCode};
use figma_protocol::rest::{
    CreateDocumentRequest, CreateWorkspaceRequest, DocumentAssetUploadResponse, DocumentResponse,
    ErrorResponse, ResolveDocumentAssetsRequest, ResolveDocumentAssetsResponse, WorkspaceResponse,
};
use http_body_util::BodyExt;
use tower::util::ServiceExt;

use crate::common::*;

/// Smallest valid 1×1 PNG (8-bit RGBA). Spelled out byte-by-byte so
/// tests stay independent of `image-rs` / `png` crates.
const TINY_PNG: &[u8] = &[
    0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, // PNG signature
    0x00, 0x00, 0x00, 0x0D, 0x49, 0x48, 0x44, 0x52, // IHDR length + type
    0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, // width=1 height=1
    0x08, 0x06, 0x00, 0x00, 0x00, // bit depth 8, color type 6 (RGBA)
    0x1F, 0x15, 0xC4, 0x89, // IHDR CRC
    0x00, 0x00, 0x00, 0x0A, 0x49, 0x44, 0x41, 0x54, // IDAT length + type
    0x78, 0x9C, 0x63, 0x00, 0x01, 0x00, 0x00, 0x05, 0x00, 0x01, // zlib data
    0x0D, 0x0A, 0x2D, 0xB4, // IDAT CRC
    0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4E, 0x44, // IEND length + type
    0xAE, 0x42, 0x60, 0x82, // IEND CRC
];

/// Boundary used in every test below. Stable so the test bodies
/// can be built as static strings + bytes splices without escaping
/// arguments through `format!`.
const BOUNDARY: &str = "----asset-test-boundary";

/// Build a multipart/form-data body with a single `file` field. The
/// caller supplies the filename, content-type, and raw bytes; we
/// glue the surrounding part headers + closing boundary.
fn build_multipart(file_name: &str, content_type: &str, bytes: &[u8]) -> Vec<u8> {
    let mut body = Vec::with_capacity(bytes.len() + 256);
    body.extend_from_slice(format!("--{BOUNDARY}\r\n").as_bytes());
    body.extend_from_slice(
        format!("Content-Disposition: form-data; name=\"file\"; filename=\"{file_name}\"\r\n")
            .as_bytes(),
    );
    body.extend_from_slice(format!("Content-Type: {content_type}\r\n\r\n").as_bytes());
    body.extend_from_slice(bytes);
    body.extend_from_slice(format!("\r\n--{BOUNDARY}--\r\n").as_bytes());
    body
}

/// Drive a multipart upload through the test router and return
/// `(status, body_bytes)`. Mirrors `send_json` but with the
/// boundary baked into the Content-Type header.
async fn send_multipart(
    router: &axum::Router,
    uri: &str,
    bearer: &str,
    body: Vec<u8>,
) -> (StatusCode, Vec<u8>) {
    let req = Request::builder()
        .method("POST")
        .uri(uri)
        .header(
            "content-type",
            format!("multipart/form-data; boundary={BOUNDARY}"),
        )
        .header("authorization", format!("Bearer {bearer}"))
        .body(Body::from(body))
        .expect("build multipart request");
    let resp = router.clone().oneshot(req).await.expect("oneshot");
    let status = resp.status();
    let bytes = resp
        .into_body()
        .collect()
        .await
        .expect("collect body")
        .to_bytes()
        .to_vec();
    (status, bytes)
}

/// Owner + workspace + doc fixture. Returns the access token and
/// the document id every asset-upload test starts from.
async fn fixture_owner_with_doc(env: &TestEnv) -> (SeededUser, String, uuid::Uuid) {
    let owner = seed_user(&env.state).await;
    let token = login_user(&env.router, &owner).await.access_token;
    let (_, body) = send_json(
        &env.router,
        "POST",
        "/v1/workspaces",
        &CreateWorkspaceRequest {
            name: "Asset Upload WS".into(),
        },
        Some(&token),
    )
    .await;
    let ws: WorkspaceResponse = decode(&body);
    let (_, body) = send_json(
        &env.router,
        "POST",
        "/v1/documents",
        &CreateDocumentRequest {
            workspace_id: ws.id,
            project_id: None,
            name: "Asset Host".into(),
            draft: false,
            kind: None,
        },
        Some(&token),
    )
    .await;
    let doc: DocumentResponse = decode(&body);
    (owner, token, doc.id)
}

#[tokio::test]
#[ignore = "needs MinIO/S3 wired — test env's make_env() sets state.s3 = None, \
            so the handler returns 503 before hashing the body"]
async fn asset_upload_returns_url_and_sha() {
    let env = make_env().await;
    let (_owner, token, doc_id) = fixture_owner_with_doc(&env).await;

    let body = build_multipart("tiny.png", "image/png", TINY_PNG);
    let (status, raw) = send_multipart(
        &env.router,
        &format!("/v1/documents/{doc_id}/assets"),
        &token,
        body,
    )
    .await;
    assert_eq!(
        status,
        StatusCode::OK,
        "upload failed: {}",
        String::from_utf8_lossy(&raw),
    );
    let resp: DocumentAssetUploadResponse = decode(&raw);
    assert!(!resp.asset_url.is_empty());
    assert!(
        resp.download_url
            .as_deref()
            .is_some_and(|url| url.contains("X-Amz-Signature=")),
        "private object upload should return a presigned browser URL",
    );
    // SHA-256 hex is 64 chars.
    assert_eq!(resp.sha256.len(), 64);
    assert!(resp.sha256.chars().all(|c| c.is_ascii_hexdigit()));
    assert_eq!(resp.content_type, "image/png");
    assert_eq!(resp.byte_size as usize, TINY_PNG.len());
    assert!(!resp.deduped, "first upload of these bytes is not deduped");
}

#[tokio::test]
#[ignore = "needs MinIO/S3 wired — dedup branch issues a real HeadObject \
            against the bucket; can't simulate without a live S3 endpoint"]
async fn asset_upload_dedup() {
    let env = make_env().await;
    let (_owner, token, doc_id) = fixture_owner_with_doc(&env).await;

    let uri = format!("/v1/documents/{doc_id}/assets");
    let body1 = build_multipart("first.png", "image/png", TINY_PNG);
    let (status, raw) = send_multipart(&env.router, &uri, &token, body1).await;
    assert_eq!(status, StatusCode::OK);
    let first: DocumentAssetUploadResponse = decode(&raw);

    // Identical bytes the second time → SHA matches → HeadObject
    // succeeds → server short-circuits with `deduped=true` and the
    // same asset_url.
    let body2 = build_multipart("second.png", "image/png", TINY_PNG);
    let (status, raw) = send_multipart(&env.router, &uri, &token, body2).await;
    assert_eq!(status, StatusCode::OK);
    let second: DocumentAssetUploadResponse = decode(&raw);
    assert!(second.deduped, "second upload should be deduped");
    assert_eq!(second.sha256, first.sha256);
    assert_eq!(second.asset_url, first.asset_url);
}

#[tokio::test]
#[ignore = "needs MinIO/S3 wired — handler short-circuits with 503 (S3 not \
            configured) before the size check fires"]
async fn asset_upload_rejects_large_file() {
    let env = make_env().await;
    let (_owner, token, doc_id) = fixture_owner_with_doc(&env).await;

    // 11 MiB of zero bytes — handler caps at 10 MiB.
    let payload = vec![0u8; 11 * 1024 * 1024];
    let body = build_multipart("huge.png", "image/png", &payload);
    let (status, raw) = send_multipart(
        &env.router,
        &format!("/v1/documents/{doc_id}/assets"),
        &token,
        body,
    )
    .await;
    assert_eq!(
        status,
        StatusCode::PAYLOAD_TOO_LARGE,
        "11 MiB upload should 413; body: {}",
        String::from_utf8_lossy(&raw),
    );
    let err: ErrorResponse = decode(&raw);
    assert_eq!(err.code, "payload_too_large");
}

#[tokio::test]
#[ignore = "needs MinIO/S3 wired — handler short-circuits with 503 (S3 not \
            configured) before the mime allowlist fires"]
async fn asset_upload_rejects_non_image() {
    let env = make_env().await;
    let (_owner, token, doc_id) = fixture_owner_with_doc(&env).await;

    let body = build_multipart("notes.txt", "text/plain", b"hello, not an image");
    let (status, raw) = send_multipart(
        &env.router,
        &format!("/v1/documents/{doc_id}/assets"),
        &token,
        body,
    )
    .await;
    assert_eq!(
        status,
        StatusCode::BAD_REQUEST,
        "text/plain upload should 400; body: {}",
        String::from_utf8_lossy(&raw),
    );
    let err: ErrorResponse = decode(&raw);
    assert_eq!(err.code, "bad_request");
}

#[tokio::test]
#[ignore = "needs MinIO/S3 wired — handler short-circuits with 503 (S3 not \
            configured) before the SVG script-tag scan fires"]
async fn asset_upload_rejects_svg_with_script() {
    let env = make_env().await;
    let (_owner, token, doc_id) = fixture_owner_with_doc(&env).await;

    let svg = br#"<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>"#;
    let body = build_multipart("evil.svg", "image/svg+xml", svg);
    let (status, raw) = send_multipart(
        &env.router,
        &format!("/v1/documents/{doc_id}/assets"),
        &token,
        body,
    )
    .await;
    assert_eq!(
        status,
        StatusCode::BAD_REQUEST,
        "SVG with <script> should 400; body: {}",
        String::from_utf8_lossy(&raw),
    );
    let err: ErrorResponse = decode(&raw);
    assert_eq!(err.code, "bad_request");
}

#[tokio::test]
async fn asset_upload_requires_editor() {
    // No `#[ignore]` here: the editor-role check is the FIRST thing
    // the handler does (before the S3 short-circuit), so this case
    // is exercisable without MinIO. Locks in the 403 contract.
    let env = make_env().await;
    let owner = seed_user(&env.state).await;
    let viewer = seed_user(&env.state).await;
    let owner_token = login_user(&env.router, &owner).await.access_token;
    let viewer_token = login_user(&env.router, &viewer).await.access_token;

    let (_, body) = send_json(
        &env.router,
        "POST",
        "/v1/workspaces",
        &CreateWorkspaceRequest {
            name: "Asset Viewer WS".into(),
        },
        Some(&owner_token),
    )
    .await;
    let ws: WorkspaceResponse = decode(&body);
    let (_, body) = send_json(
        &env.router,
        "POST",
        "/v1/documents",
        &CreateDocumentRequest {
            workspace_id: ws.id,
            project_id: None,
            name: "Locked Doc".into(),
            draft: false,
            kind: None,
        },
        Some(&owner_token),
    )
    .await;
    let doc: DocumentResponse = decode(&body);

    // Add viewer as workspace viewer — passes the workspace-
    // membership lookup but falls under the Editor floor that
    // `require_document_role(Editor)` enforces.
    let (status, _) = send_json(
        &env.router,
        "POST",
        &format!("/v1/workspaces/{}/members", ws.id),
        &figma_protocol::rest::AddMemberRequest {
            user_id: viewer.id,
            role: "viewer".into(),
        },
        Some(&owner_token),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);

    let body = build_multipart("v.png", "image/png", TINY_PNG);
    let (status, raw) = send_multipart(
        &env.router,
        &format!("/v1/documents/{}/assets", doc.id),
        &viewer_token,
        body,
    )
    .await;
    assert_eq!(
        status,
        StatusCode::FORBIDDEN,
        "viewer should be blocked from asset upload; body: {}",
        String::from_utf8_lossy(&raw),
    );
    let err: ErrorResponse = decode(&raw);
    assert_eq!(err.code, "forbidden");
}

#[tokio::test]
async fn asset_resolver_allows_document_viewers_and_empty_batches() {
    let env = make_env().await;
    let owner = seed_user(&env.state).await;
    let viewer = seed_user(&env.state).await;
    let owner_token = login_user(&env.router, &owner).await.access_token;
    let viewer_token = login_user(&env.router, &viewer).await.access_token;

    let (_, body) = send_json(
        &env.router,
        "POST",
        "/v1/workspaces",
        &CreateWorkspaceRequest {
            name: "Asset Resolve Viewer WS".into(),
        },
        Some(&owner_token),
    )
    .await;
    let ws: WorkspaceResponse = decode(&body);
    let (_, body) = send_json(
        &env.router,
        "POST",
        "/v1/documents",
        &CreateDocumentRequest {
            workspace_id: ws.id,
            project_id: None,
            name: "Resolvable Doc".into(),
            draft: false,
            kind: None,
        },
        Some(&owner_token),
    )
    .await;
    let doc: DocumentResponse = decode(&body);
    let (status, _) = send_json(
        &env.router,
        "POST",
        &format!("/v1/workspaces/{}/members", ws.id),
        &figma_protocol::rest::AddMemberRequest {
            user_id: viewer.id,
            role: "viewer".into(),
        },
        Some(&owner_token),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);

    let (status, body) = send_json(
        &env.router,
        "POST",
        &format!("/v1/documents/{}/assets/resolve", doc.id),
        &ResolveDocumentAssetsRequest {
            asset_urls: Vec::new(),
        },
        Some(&viewer_token),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let response: ResolveDocumentAssetsResponse = decode(&body);
    assert!(response.assets.is_empty());
}

#[tokio::test]
async fn asset_resolver_rejects_foreign_urls_before_storage_access() {
    let env = make_env().await;
    let (_owner, token, doc_id) = fixture_owner_with_doc(&env).await;
    let foreign_url = format!(
        "{}/figma-assets/assets/{}/{}.png",
        env.state.s3_public_base,
        uuid::Uuid::new_v4(),
        "a".repeat(64),
    );

    let (status, body) = send_json(
        &env.router,
        "POST",
        &format!("/v1/documents/{doc_id}/assets/resolve"),
        &ResolveDocumentAssetsRequest {
            asset_urls: vec![foreign_url],
        },
        Some(&token),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    let error: ErrorResponse = decode(&body);
    assert_eq!(error.code, "bad_request");
}

#[tokio::test]
async fn asset_resolver_caps_batch_size_before_storage_access() {
    let env = make_env().await;
    let (_owner, token, doc_id) = fixture_owner_with_doc(&env).await;
    let asset_urls = (0..101)
        .map(|index| {
            format!(
                "{}/figma-assets/assets/{doc_id}/{index:064x}.png",
                env.state.s3_public_base,
            )
        })
        .collect();

    let (status, body) = send_json(
        &env.router,
        "POST",
        &format!("/v1/documents/{doc_id}/assets/resolve"),
        &ResolveDocumentAssetsRequest { asset_urls },
        Some(&token),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    let error: ErrorResponse = decode(&body);
    assert_eq!(error.code, "bad_request");
}
