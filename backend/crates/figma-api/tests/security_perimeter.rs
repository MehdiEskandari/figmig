mod common;

use axum::body::Body;
use axum::http::header::{AUTHORIZATION, COOKIE, SET_COOKIE};
use axum::http::{Request, StatusCode};
use figma_protocol::rest::{CreateTokenRequest, CreateTokenResponse};
use http_body_util::BodyExt;
use tower::util::ServiceExt;
use uuid::Uuid;

use common::*;

async fn request(
    router: &axum::Router,
    method: &str,
    uri: &str,
    bearer: Option<&str>,
    headers: &[(&str, &str)],
    body: Body,
) -> axum::response::Response {
    let mut builder = Request::builder().method(method).uri(uri);
    if let Some(token) = bearer {
        builder = builder.header(AUTHORIZATION, format!("Bearer {token}"));
    }
    for (name, value) in headers {
        builder = builder.header(*name, *value);
    }
    router
        .clone()
        .oneshot(builder.body(body).expect("request"))
        .await
        .expect("response")
}

#[test]
fn production_access_log_omits_query_strings_and_referers() {
    let nginx = include_str!("../../../../deploy/production/nginx.conf");
    assert!(nginx.contains("$request_method $uri $server_protocol"));
    assert!(nginx.contains("access_log /dev/stdout figmig_safe"));
    assert!(!nginx.contains("access_log /dev/stdout combined"));
    assert!(!nginx.contains("$http_referer"));
    assert!(nginx.contains("location ^~ /v1/"));
}

#[tokio::test]
async fn public_openapi_route_reaches_the_api_and_has_expected_shape() {
    let env = make_env().await;
    let (status, body) = send_get(&env.router, "/v1/openapi.json", None).await;
    assert_eq!(status, StatusCode::OK);
    let payload: serde_json::Value = serde_json::from_slice(&body).expect("OpenAPI JSON");
    assert_eq!(payload["openapi"], "3.1.0");
    assert!(payload["paths"].is_object());
}

#[tokio::test]
async fn personal_token_is_deny_by_default_outside_its_read_scope() {
    let env = make_env().await;
    let user = seed_user(&env.state).await;
    let workspace_id = seed_workspace_for(&env.state, user.id).await;
    let login = login_user(&env.router, &user).await;
    let (_, raw) = send_json(
        &env.router,
        "POST",
        "/v1/auth/tokens",
        &CreateTokenRequest {
            name: format!("read-only-{}", Uuid::now_v7()),
            expires_at: None,
            scopes: Some(vec!["file_metadata:read".into()]),
        },
        Some(&login.access_token),
    )
    .await;
    let pat: CreateTokenResponse = decode(&raw);

    let (status, _) = send_get(
        &env.router,
        &format!("/v1/documents?workspace={workspace_id}&limit=1"),
        Some(&pat.secret),
    )
    .await;
    assert_eq!(status, StatusCode::OK);

    let (status, _) = send_json(
        &env.router,
        "POST",
        "/v1/documents",
        &serde_json::json!({}),
        Some(&pat.secret),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);

    let (status, _) = send_get(&env.router, "/v1/auth/sessions", Some(&pat.secret)).await;
    assert_eq!(status, StatusCode::FORBIDDEN);
}

#[tokio::test]
async fn oauth_token_loads_its_grant_scopes_instead_of_implicit_full_access() {
    let env = make_env().await;
    let user = seed_user(&env.state).await;
    let app_id = Uuid::now_v7();
    let authorization_id = Uuid::now_v7();
    let token_id = Uuid::now_v7();
    let token = format!("fmoa_{}", Uuid::new_v4().simple());
    let token_hash = figma_api::oauth::sha256_hex(&token);

    sqlx::query(
        r#"INSERT INTO oauth_apps
           (id, client_id, client_secret_hash, name, redirect_uris, owner_user_id)
           VALUES ($1, $2, $3, $4, $5, $6)"#,
    )
    .bind(app_id)
    .bind(format!("client-{app_id}"))
    .bind("not-a-secret")
    .bind("Scoped test app")
    .bind(vec!["https://example.test/callback"])
    .bind(user.id)
    .execute(&env.state.pg)
    .await
    .expect("oauth app");
    sqlx::query(
        r#"INSERT INTO oauth_authorizations (id, user_id, app_id, scopes)
           VALUES ($1, $2, $3, $4)"#,
    )
    .bind(authorization_id)
    .bind(user.id)
    .bind(app_id)
    .bind(vec!["current_user:read"])
    .execute(&env.state.pg)
    .await
    .expect("oauth authorization");
    sqlx::query(
        r#"INSERT INTO oauth_access_tokens
           (id, authorization_id, token_hash, expires_at)
           VALUES ($1, $2, $3, now() + interval '5 minutes')"#,
    )
    .bind(token_id)
    .bind(authorization_id)
    .bind(token_hash)
    .execute(&env.state.pg)
    .await
    .expect("oauth token");

    let (status, _) = send_get(&env.router, "/v1/me", Some(&token)).await;
    assert_eq!(status, StatusCode::OK);
    let (status, _) = send_get(&env.router, "/v1/documents?limit=1", Some(&token)).await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    let (status, _) = send_json(
        &env.router,
        "POST",
        "/v1/documents",
        &serde_json::json!({}),
        Some(&token),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
}

#[tokio::test]
async fn user_events_ticket_is_short_lived_and_single_use() {
    let env = make_env().await;
    let user = seed_user(&env.state).await;
    let login = login_user(&env.router, &user).await;

    let no_auth = request(
        &env.router,
        "POST",
        "/v1/realtime/user-events-ticket",
        None,
        &[],
        Body::empty(),
    )
    .await;
    assert_eq!(no_auth.status(), StatusCode::UNAUTHORIZED);

    let response = request(
        &env.router,
        "POST",
        "/v1/realtime/user-events-ticket",
        Some(&login.access_token),
        &[],
        Body::empty(),
    )
    .await;
    assert_eq!(response.status(), StatusCode::OK);
    let body = response
        .into_body()
        .collect()
        .await
        .expect("ticket body")
        .to_bytes();
    let payload: serde_json::Value = serde_json::from_slice(&body).expect("ticket JSON");
    let ticket = payload["ticket"].as_str().expect("ticket");
    assert_eq!(payload["expires_in"], 30);
    assert!(!ticket.contains(&login.access_token));

    let first =
        figma_storage::security_tickets::consume_user_events_ticket(&env.state.redis, ticket)
            .await
            .expect("consume first");
    assert_eq!(first, Some(user.id));
    let replay =
        figma_storage::security_tickets::consume_user_events_ticket(&env.state.redis, ticket)
            .await
            .expect("consume replay");
    assert_eq!(replay, None);
}

#[tokio::test]
async fn job_assets_require_a_live_cookie_and_current_document_acl() {
    let env = make_env().await;
    let owner = seed_user(&env.state).await;
    let outsider = seed_user(&env.state).await;
    let owner_login = login_user(&env.router, &owner).await;
    let outsider_login = login_user(&env.router, &outsider).await;
    let unattached_job_id = Uuid::new_v4().simple().to_string();
    let (status, _) = send_json(
        &env.router,
        "POST",
        "/v1/auth/job-assets/claim",
        &serde_json::json!({ "job_id": unattached_job_id }),
        Some(&owner_login.access_token),
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    let (status, _) = send_json(
        &env.router,
        "POST",
        "/v1/auth/job-assets/claim",
        &serde_json::json!({ "job_id": unattached_job_id }),
        Some(&outsider_login.access_token),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);

    let workspace_id = seed_workspace_for(&env.state, owner.id).await;
    let document_id = seed_doc_in(&env.state, workspace_id, owner.id).await;
    let outsider_workspace_id = seed_workspace_for(&env.state, outsider.id).await;
    let injected_document_id = seed_doc_in(&env.state, outsider_workspace_id, outsider.id).await;
    let injected_job_id = Uuid::new_v4().simple().to_string();
    sqlx::query("UPDATE documents SET manifest_url = $2 WHERE id = $1")
        .bind(injected_document_id)
        .bind(format!(
            "https://evil.example.test/manifest.json?next=/jobs/{injected_job_id}/manifest.json"
        ))
        .execute(&env.state.pg)
        .await
        .expect("attach query-string decoy");
    let job_id = Uuid::new_v4().simple().to_string();
    sqlx::query("UPDATE documents SET manifest_url = $2 WHERE id = $1")
        .bind(document_id)
        .bind(format!(
            "https://app.example.test/jobs/{job_id}/manifest.json"
        ))
        .execute(&env.state.pg)
        .await
        .expect("attach job");

    let no_cookie = request(
        &env.router,
        "GET",
        "/_internal/job-assets/verify",
        None,
        &[(
            "x-figmig-original-uri",
            &format!("/jobs/{job_id}/manifest.json"),
        )],
        Body::empty(),
    )
    .await;
    assert_eq!(no_cookie.status(), StatusCode::UNAUTHORIZED);

    let owner_session = request(
        &env.router,
        "POST",
        "/v1/auth/job-assets/session",
        Some(&owner_login.access_token),
        &[],
        Body::empty(),
    )
    .await;
    assert_eq!(owner_session.status(), StatusCode::NO_CONTENT);
    let owner_cookie = owner_session
        .headers()
        .get(SET_COOKIE)
        .expect("owner set-cookie")
        .to_str()
        .expect("cookie text")
        .split(';')
        .next()
        .expect("cookie pair")
        .to_owned();
    let owner_verify = request(
        &env.router,
        "GET",
        "/_internal/job-assets/verify",
        None,
        &[
            (COOKIE.as_str(), owner_cookie.as_str()),
            (
                "x-figmig-original-uri",
                &format!("/jobs/{job_id}/assets/image.png"),
            ),
        ],
        Body::empty(),
    )
    .await;
    assert_eq!(owner_verify.status(), StatusCode::NO_CONTENT);
    let owner_unattached_verify = request(
        &env.router,
        "GET",
        "/_internal/job-assets/verify",
        None,
        &[
            (COOKIE.as_str(), owner_cookie.as_str()),
            (
                "x-figmig-original-uri",
                &format!("/jobs/{unattached_job_id}/manifest.json"),
            ),
        ],
        Body::empty(),
    )
    .await;
    assert_eq!(owner_unattached_verify.status(), StatusCode::NO_CONTENT);

    let outsider_session = request(
        &env.router,
        "POST",
        "/v1/auth/job-assets/session",
        Some(&outsider_login.access_token),
        &[],
        Body::empty(),
    )
    .await;
    let outsider_cookie = outsider_session
        .headers()
        .get(SET_COOKIE)
        .expect("outsider set-cookie")
        .to_str()
        .expect("cookie text")
        .split(';')
        .next()
        .expect("cookie pair")
        .to_owned();
    let outsider_verify = request(
        &env.router,
        "GET",
        "/_internal/job-assets/verify",
        None,
        &[
            (COOKIE.as_str(), outsider_cookie.as_str()),
            (
                "x-figmig-original-uri",
                &format!("/jobs/{job_id}/manifest.json"),
            ),
        ],
        Body::empty(),
    )
    .await;
    assert_eq!(outsider_verify.status(), StatusCode::FORBIDDEN);
    let outsider_unattached_verify = request(
        &env.router,
        "GET",
        "/_internal/job-assets/verify",
        None,
        &[
            (COOKIE.as_str(), outsider_cookie.as_str()),
            (
                "x-figmig-original-uri",
                &format!("/jobs/{unattached_job_id}/manifest.json"),
            ),
        ],
        Body::empty(),
    )
    .await;
    assert_eq!(outsider_unattached_verify.status(), StatusCode::FORBIDDEN);
    let query_injection_verify = request(
        &env.router,
        "GET",
        "/_internal/job-assets/verify",
        None,
        &[
            (COOKIE.as_str(), outsider_cookie.as_str()),
            (
                "x-figmig-original-uri",
                &format!("/jobs/{injected_job_id}/manifest.json"),
            ),
        ],
        Body::empty(),
    )
    .await;
    assert_eq!(query_injection_verify.status(), StatusCode::FORBIDDEN);
}
