//! Account/settings regression coverage using disposable users, real PG + Redis.
mod common;
use axum::http::StatusCode as S;
use common::*;
use serde_json::{json, Value};
use uuid::Uuid;

async fn cleanup(env: &TestEnv, ids: &[Uuid]) {
    sqlx::query("DELETE FROM users WHERE id = ANY($1)")
        .bind(ids)
        .execute(&env.state.pg)
        .await
        .unwrap();
}
async fn pending(env: &TestEnv, user: &SeededUser, email: &str, code: &str) {
    sqlx::query("INSERT INTO email_change_requests(user_id,old_email,new_email,code_hash,expires_at) VALUES($1,$2::citext,$3::citext,$4,now()+interval '15 minutes') ON CONFLICT(user_id) DO UPDATE SET new_email=EXCLUDED.new_email,code_hash=EXCLUDED.code_hash,attempts=0,expires_at=EXCLUDED.expires_at")
        .bind(user.id).bind(&user.email).bind(email).bind(figma_api::tokens::sha256_hex(&format!("{}:{code}",user.id))).execute(&env.state.pg).await.unwrap();
}
#[tokio::test]
async fn totp_requires_password_and_valid_code_for_enrollment() {
    let env = make_env().await;
    let user = seed_user(&env.state).await;
    let auth = login_user(&env.router, &user).await;
    let bearer = Some(auth.access_token.as_str());
    let (s, _) = send_json(
        &env.router,
        "POST",
        "/v1/auth/2fa/setup",
        &json!({"current_password":"incorrect"}),
        bearer,
    )
    .await;
    assert_eq!(s, S::UNAUTHORIZED);
    let (s, b) = send_json(
        &env.router,
        "POST",
        "/v1/auth/2fa/setup",
        &json!({"current_password":user.password}),
        bearer,
    )
    .await;
    assert_eq!(s, S::OK);
    let setup: Value = decode(&b);
    let secret = totp_rs::Secret::Encoded(setup["secret"].as_str().unwrap().into())
        .to_bytes()
        .unwrap();
    let totp = totp_rs::TOTP::new(
        totp_rs::Algorithm::SHA1,
        6,
        1,
        30,
        secret,
        Some("figmig".into()),
        user.email.clone(),
    )
    .unwrap();
    let code = totp.generate_current().unwrap();
    let (s, _) = send_json(
        &env.router,
        "POST",
        "/v1/auth/2fa/confirm",
        &json!({"code":"bad"}),
        bearer,
    )
    .await;
    assert_eq!(s, S::UNAUTHORIZED);
    let (s, _) = send_json(
        &env.router,
        "POST",
        "/v1/auth/2fa/confirm",
        &json!({"code":code}),
        bearer,
    )
    .await;
    assert_eq!(s, S::NO_CONTENT);
    let (s, b) = send_get(&env.router, "/v1/auth/2fa", bearer).await;
    assert_eq!(s, S::OK);
    assert_eq!(decode::<Value>(&b)["enabled"], true);
    let (s, _) = send_json(
        &env.router,
        "POST",
        "/v1/auth/2fa/setup",
        &json!({"current_password":user.password}),
        bearer,
    )
    .await;
    assert_eq!(s, S::CONFLICT);
    let (s, _) = send_json(
        &env.router,
        "DELETE",
        "/v1/auth/2fa",
        &json!({"current_password":"incorrect"}),
        bearer,
    )
    .await;
    assert_eq!(s, S::UNAUTHORIZED);
    let (s, _) = send_json(
        &env.router,
        "DELETE",
        "/v1/auth/2fa",
        &json!({"current_password":user.password}),
        bearer,
    )
    .await;
    assert_eq!(s, S::NO_CONTENT);
    let (_, b) = send_get(&env.router, "/v1/auth/2fa", bearer).await;
    assert_eq!(decode::<Value>(&b)["enabled"], false);
    cleanup(&env, &[user.id]).await;
}
#[tokio::test]
async fn email_confirmation_is_bound_expiring_single_use_and_attempt_limited() {
    let env = make_env().await;
    let a = seed_user(&env.state).await;
    let b = seed_user(&env.state).await;
    let aa = login_user(&env.router, &a).await;
    let bb = login_user(&env.router, &b).await;
    let bearer = Some(aa.access_token.as_str());
    let endpoint = "/v1/me/email-change/confirm";
    let (s, _) = send_json(
        &env.router,
        "POST",
        "/v1/me/email-change",
        &json!({"email":"invalid","current_password":a.password}),
        bearer,
    )
    .await;
    assert_eq!(s, S::BAD_REQUEST);
    let (s, _) = send_json(
        &env.router,
        "POST",
        "/v1/me/email-change",
        &json!({"email":"new@example.com","current_password":"wrong"}),
        bearer,
    )
    .await;
    assert_eq!(s, S::UNAUTHORIZED);
    let next = format!("changed-{}@example.com", a.id);
    pending(&env, &a, &next, "012345").await;
    let (s, _) = send_json(
        &env.router,
        "POST",
        endpoint,
        &json!({"code":"012345"}),
        Some(&bb.access_token),
    )
    .await;
    assert_eq!(s, S::BAD_REQUEST);
    let (s, _) = send_json(
        &env.router,
        "POST",
        endpoint,
        &json!({"code":"wrong"}),
        bearer,
    )
    .await;
    assert_eq!(s, S::BAD_REQUEST);
    let (s, _) = send_json(
        &env.router,
        "POST",
        endpoint,
        &json!({"code":"012345"}),
        bearer,
    )
    .await;
    assert_eq!(s, S::NO_CONTENT);
    let (_, body) = send_get(&env.router, "/v1/me", bearer).await;
    assert_eq!(decode::<Value>(&body)["email"], next);
    let (s, _) = send_json(
        &env.router,
        "POST",
        endpoint,
        &json!({"code":"012345"}),
        bearer,
    )
    .await;
    assert_eq!(s, S::BAD_REQUEST);
    pending(&env, &b, &a.email, "123456").await;
    sqlx::query(
        "UPDATE email_change_requests SET expires_at=now()-interval '1 second' WHERE user_id=$1",
    )
    .bind(b.id)
    .execute(&env.state.pg)
    .await
    .unwrap();
    let (s, _) = send_json(
        &env.router,
        "POST",
        endpoint,
        &json!({"code":"123456"}),
        Some(&bb.access_token),
    )
    .await;
    assert_eq!(s, S::BAD_REQUEST);
    pending(&env, &b, &a.email, "123456").await;
    for _ in 0..5 {
        let (s, _) = send_json(
            &env.router,
            "POST",
            endpoint,
            &json!({"code":"wrong"}),
            Some(&bb.access_token),
        )
        .await;
        assert_eq!(s, S::BAD_REQUEST);
    }
    let (s, _) = send_json(
        &env.router,
        "POST",
        endpoint,
        &json!({"code":"123456"}),
        Some(&bb.access_token),
    )
    .await;
    assert_eq!(s, S::BAD_REQUEST);
    cleanup(&env, &[a.id, b.id]).await;
}
#[tokio::test]
async fn profile_preferences_tokens_and_notifications_respect_account_boundaries() {
    let env = make_env().await;
    let a = seed_user(&env.state).await;
    let b = seed_user(&env.state).await;
    let aa = login_user(&env.router, &a).await;
    let bb = login_user(&env.router, &b).await;
    let bearer = Some(aa.access_token.as_str());
    for theme in ["light", "dark", "system"] {
        let (s,body)=send_json(&env.router,"PATCH","/v1/me",&json!({"display_name":"Settings QA","avatar_url":"https://example.com/avatar.png","settings":{"theme":theme,"enhanceContrast":true}}),bearer).await;
        assert_eq!(s, S::OK);
        let me: Value = decode(&body);
        assert_eq!(me["settings"]["theme"], theme);
        assert_eq!(me["display_name"], "Settings QA");
    }
    let (s, _) = send_json(
        &env.router,
        "PATCH",
        "/v1/me",
        &json!({"avatar_url":"javascript:alert(1)"}),
        bearer,
    )
    .await;
    assert_eq!(s, S::BAD_REQUEST);
    let expiry = (chrono::Utc::now() + chrono::Duration::days(1)).to_rfc3339();
    let (s, body) = send_json(
        &env.router,
        "POST",
        "/v1/auth/tokens",
        &json!({"name":"settings-qa","scopes":["current_user:read"],"expires_at":expiry}),
        bearer,
    )
    .await;
    assert_eq!(s, S::CREATED);
    let pat: Value = decode(&body);
    let secret = pat["secret"].as_str().unwrap();
    assert_eq!(send_get(&env.router, "/v1/me", Some(secret)).await.0, S::OK);
    assert_eq!(
        send_json(
            &env.router,
            "PATCH",
            "/v1/me",
            &json!({"display_name":"Forbidden"}),
            Some(secret)
        )
        .await
        .0,
        S::FORBIDDEN
    );
    assert_eq!(
        send_json(
            &env.router,
            "POST",
            "/v1/auth/2fa/setup",
            &json!({"current_password":a.password}),
            Some(secret)
        )
        .await
        .0,
        S::FORBIDDEN
    );
    let (_, body) = send_get(&env.router, "/v1/auth/tokens", bearer).await;
    let list: Value = decode(&body);
    assert!(list["tokens"][0].get("secret").is_none());
    let n = Uuid::new_v4();
    sqlx::query("INSERT INTO notifications(id,user_id,kind,title) VALUES($1,$2,'document_shared','QA notification')").bind(n).bind(a.id).execute(&env.state.pg).await.unwrap();
    let route = format!("/v1/notifications/{n}/read");
    assert_eq!(
        send_json(
            &env.router,
            "POST",
            &route,
            &json!({}),
            Some(&bb.access_token)
        )
        .await
        .0,
        S::NOT_FOUND
    );
    assert_eq!(
        send_json(&env.router, "POST", &route, &json!({}), bearer)
            .await
            .0,
        S::NO_CONTENT
    );
    let read: bool =
        sqlx::query_scalar("SELECT read_at IS NOT NULL FROM notifications WHERE id=$1")
            .bind(n)
            .fetch_one(&env.state.pg)
            .await
            .unwrap();
    assert!(read);
    let (_, body) = send_get(&env.router, "/v1/auth/sessions", bearer).await;
    let sessions: Value = decode(&body);
    assert!(!sessions["sessions"].as_array().unwrap().is_empty());
    cleanup(&env, &[a.id, b.id]).await;
}
#[tokio::test]
async fn free_caps_pro_caps_and_billing_cannot_be_bypassed_via_workspace_patch() {
    let env = make_env().await;
    let a = seed_user(&env.state).await;
    let b = seed_user(&env.state).await;
    let auth = login_user(&env.router, &a).await;
    let ws = Uuid::new_v4();
    sqlx::query("INSERT INTO workspaces(id,name,plan) VALUES($1,'Account QA','free')")
        .bind(ws)
        .execute(&env.state.pg)
        .await
        .unwrap();
    sqlx::query("INSERT INTO workspace_members(workspace_id,user_id,role) VALUES($1,$2,'owner')")
        .bind(ws)
        .bind(a.id)
        .execute(&env.state.pg)
        .await
        .unwrap();
    let (s, _) = send_json(
        &env.router,
        "PATCH",
        &format!("/v1/workspaces/{ws}"),
        &json!({"name":"Should not apply","plan":"pro"}),
        Some(&auth.access_token),
    )
    .await;
    assert_eq!(s, S::FORBIDDEN);
    let name: String = sqlx::query_scalar("SELECT name FROM workspaces WHERE id=$1")
        .bind(ws)
        .fetch_one(&env.state.pg)
        .await
        .unwrap();
    assert_eq!(name, "Account QA");
    for _ in 0..10 {
        sqlx::query(
            "INSERT INTO documents(id,workspace_id,name,owner_user_id) VALUES($1,$2,'QA',$3)",
        )
        .bind(Uuid::new_v4())
        .bind(ws)
        .bind(a.id)
        .execute(&env.state.pg)
        .await
        .unwrap();
    }
    assert!(
        figma_api::plan_limits::check_document_create(&env.state.pg, ws)
            .await
            .is_err()
    );
    sqlx::query("UPDATE workspaces SET plan='pro' WHERE id=$1")
        .bind(ws)
        .execute(&env.state.pg)
        .await
        .unwrap();
    assert!(
        figma_api::plan_limits::check_document_create(&env.state.pg, ws)
            .await
            .is_ok()
    );
    let outsider = login_user(&env.router, &b).await;
    assert_eq!(
        send_get(
            &env.router,
            &format!("/v1/workspaces/{ws}"),
            Some(&outsider.access_token)
        )
        .await
        .0,
        S::NOT_FOUND
    );
    sqlx::query("DELETE FROM documents WHERE workspace_id=$1")
        .bind(ws)
        .execute(&env.state.pg)
        .await
        .unwrap();
    sqlx::query("DELETE FROM workspaces WHERE id=$1")
        .bind(ws)
        .execute(&env.state.pg)
        .await
        .unwrap();
    cleanup(&env, &[a.id, b.id]).await;
}
