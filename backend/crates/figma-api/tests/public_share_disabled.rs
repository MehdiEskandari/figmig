//! Fail-closed beta contract for anonymous public-share capabilities.

mod common;

use axum::http::StatusCode;
use figma_protocol::rest::SharePreviewRequest;

use crate::common::*;

#[tokio::test]
async fn public_share_is_unavailable_without_explicit_deployment_opt_in() {
    // This integration test is its own process, so removing the variable cannot
    // race the opt-in share-token suite. Production beta also sets it explicitly
    // to false; absence must remain equally safe.
    std::env::remove_var("PUBLIC_SHARE_ENABLED");
    assert!(!figma_api::app_settings::public_share_enabled());

    let env = make_env().await;
    let (status, _) = send_json(
        &env.router,
        "POST",
        "/v1/share/inspect",
        &SharePreviewRequest {
            token: format!("fmshr_{}", "A".repeat(43)),
        },
        None,
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
}
