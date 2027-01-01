//! Email digest periodic task.
//!
//! Sweeps for users who:
//!   1. Have at least one unread notification (`notifications.read_at IS NULL`).
//!   2. Have NOT opted out via `user_notification_prefs` (`email.digest` ≠ FALSE).
//!   3. Have NOT been emailed a digest in the last ~24h (tracked in Redis
//!      via `email_digest:last_sent:<user_id>` with a 23.5h TTL).
//!
//! Per-user dedupe uses an atomic Redis claim script. A short, token-owned
//! delivery lease prevents concurrent pods from sending while a separate
//! 23.5-hour marker is written only after the provider succeeds. A crashed
//! worker therefore becomes retryable when its short lease expires instead
//! of suppressing the recipient for almost a day.
//!
//! Delivery uses the shared `figma-email` provider seam, so the digest and API
//! transactional/comment-email paths share the same log, SMTP, and SendGrid
//! behavior without introducing a crate cycle.

use std::future::Future;
use std::time::Duration;

use figma_storage::{
    email_delivery::{record_acceptance, EmailAcceptance},
    PgPool, RedisPool,
};
use redis::AsyncCommands;
use tokio::task::JoinHandle;
use uuid::Uuid;

/// Redis key prefix for per-user "last digest sent" dedupe markers.
const REDIS_KEY_PREFIX: &str = "email_digest:last_sent:";

/// Redis key prefix for short-lived, token-owned delivery claims.
const CLAIM_KEY_PREFIX: &str = "email_digest:claim:";

/// TTL on the dedupe marker. Slightly below 24h so a daily sweep at
/// the same wall-clock hour always finds the key expired by then.
const DEDUPE_TTL_SECS: u64 = 84_600; // 23.5h

/// A provider call is bounded well below this lease. If the process dies while
/// dispatching, another pod can retry after five minutes.
const CLAIM_TTL_SECS: u64 = 300;
const SEND_TIMEOUT_SECS: u64 = 60;

/// How many candidates we consider per sweep. Keeps a single tick
/// bounded even on huge user counts; the rest get picked up next pass.
const SWEEP_LIMIT: i64 = 200;

/// How many unread notification titles to inline into the digest body.
const TOP_TITLES: i64 = 5;

/// Default base URL used in the CTA link if `EMAIL_DIGEST_BASE_URL`
/// isn't set. Matches the dev convention (frontend served alongside
/// the API on the same host).
const DEFAULT_BASE_URL: &str = "http://127.0.0.1:8123";

/// Spawn the periodic email digest task.
///
/// Runs forever on the current tokio runtime, sleeping
/// `interval_secs` between sweeps. Each sweep finds eligible users,
/// claims a Redis dedupe slot per user, and sends a digest through the
/// configured email provider.
pub fn spawn_email_digest(pool: PgPool, redis: RedisPool, interval_secs: u64) -> JoinHandle<()> {
    tokio::spawn(async move {
        loop {
            tokio::time::sleep(Duration::from_secs(interval_secs)).await;
            match sweep_once(&pool, &redis).await {
                Ok(n) => tracing::info!(dispatched = n, "email digest sweep"),
                Err(e) => tracing::warn!(error = ?e, "email digest sweep failed"),
            }
        }
    })
}

/// Aggregated candidate row pulled from Postgres.
struct Candidate {
    user_id: Uuid,
    email: String,
    display_name: String,
    unread_count: i64,
}

#[derive(Debug, Clone)]
struct OutboundDigestEmail {
    user_id: Uuid,
    email: String,
    subject: String,
    body: String,
}

/// Run one digest sweep. Returns the number of successfully dispatched users.
pub async fn sweep_once(pool: &PgPool, redis: &RedisPool) -> anyhow::Result<u64> {
    sweep_with_provider(pool, redis, None).await
}

/// Run a provider-backed sweep for one explicitly selected user. This keeps
/// production qualification from emailing every currently eligible account.
pub async fn sweep_user_once(
    pool: &PgPool,
    redis: &RedisPool,
    user_id: Uuid,
) -> anyhow::Result<u64> {
    sweep_with_provider(pool, redis, Some(user_id)).await
}

async fn sweep_with_provider(
    pool: &PgPool,
    redis: &RedisPool,
    user_filter: Option<Uuid>,
) -> anyhow::Result<u64> {
    let receipt_pool = pool.clone();
    sweep_once_with_sender(pool, redis, user_filter, move |message| {
        let receipt_pool = receipt_pool.clone();
        async move {
            let receipt = figma_email::send(figma_email::Email {
                to: &message.email,
                subject: &message.subject,
                body_text: &message.body,
                body_html: None,
            })
            .await?;
            let acceptance = EmailAcceptance {
                flow: "digest",
                source_kind: "digest_user",
                source_id: Some(message.user_id),
                recipient_user_id: Some(message.user_id),
                recipient_domain: &receipt.recipient_domain,
                provider: &receipt.provider,
                provider_message_id: receipt.provider_message_id.as_deref(),
                provider_response_code: receipt.response_code,
                accepted_at: receipt.accepted_at,
            };
            if let Err(error) = record_acceptance(&receipt_pool, &acceptance).await {
                // The provider has already accepted the message. Retrying it
                // merely because evidence persistence failed risks duplicates.
                tracing::warn!(
                    user_id = %message.user_id,
                    provider = %receipt.provider,
                    provider_message_id = %receipt.provider_message_id.as_deref().unwrap_or(""),
                    error = %error,
                    "email digest acceptance receipt persistence failed",
                );
            }
            Ok(())
        }
    })
    .await
}

async fn sweep_once_with_sender<F, Fut>(
    pool: &PgPool,
    redis: &RedisPool,
    user_filter: Option<Uuid>,
    mut sender: F,
) -> anyhow::Result<u64>
where
    F: FnMut(OutboundDigestEmail) -> Fut,
    Fut: Future<Output = anyhow::Result<()>>,
{
    let candidates = fetch_candidates(pool, user_filter).await?;
    let mut dispatched: u64 = 0;
    for c in candidates {
        // The Lua claim checks the durable sent marker and acquires a short
        // delivery lease atomically, so only one pod can dispatch.
        let Some(claim_token) = claim_dedupe_slot(redis, c.user_id).await? else {
            continue;
        };
        // Pull top-N unread titles for the body. Failures here don't
        // block dispatch — the digest can still ship with a generic
        // body if title lookup glitches.
        let titles = match fetch_top_unread_titles(pool, c.user_id).await {
            Ok(t) => t,
            Err(e) => {
                tracing::warn!(
                    user_id = %c.user_id,
                    error = ?e,
                    "email digest: title fetch failed; sending generic body",
                );
                Vec::new()
            }
        };
        let subject = build_subject(c.unread_count);
        let body = build_body(&c.display_name, c.unread_count, &titles);
        let message = OutboundDigestEmail {
            user_id: c.user_id,
            email: c.email.clone(),
            subject,
            body,
        };
        let send_result =
            match tokio::time::timeout(Duration::from_secs(SEND_TIMEOUT_SECS), sender(message))
                .await
            {
                Ok(result) => result,
                Err(_) => Err(anyhow::anyhow!(
                    "email provider timed out after {SEND_TIMEOUT_SECS}s"
                )),
            };
        if let Err(error) = send_result {
            tracing::warn!(
                user_id = %c.user_id,
                email = %c.email,
                error = ?error,
                "email digest dispatch failed",
            );
            if let Err(clear_error) = release_dedupe_claim(redis, c.user_id, &claim_token).await {
                tracing::warn!(
                    user_id = %c.user_id,
                    error = ?clear_error,
                    "email digest dedupe reset failed",
                );
            }
            continue;
        }
        if !commit_dedupe_slot(redis, c.user_id, &claim_token).await? {
            tracing::warn!(
                user_id = %c.user_id,
                "email digest delivered after its claim was lost; sent marker not committed",
            );
        }
        dispatched += 1;
    }
    Ok(dispatched)
}

/// Query the eligible-user set in a single round trip.
async fn fetch_candidates(
    pool: &PgPool,
    user_filter: Option<Uuid>,
) -> Result<Vec<Candidate>, sqlx::Error> {
    let rows: Vec<(Uuid, String, String, i64)> = sqlx::query_as(
        r#"
        SELECT u.id,
               u.email::TEXT,
               u.display_name,
               (
                   SELECT COUNT(*)::BIGINT
                     FROM notifications
                    WHERE user_id = u.id
                      AND read_at IS NULL
               ) AS unread_count
          FROM users u
         WHERE EXISTS (
                   SELECT 1
                     FROM notifications
                    WHERE user_id = u.id
                      AND read_at IS NULL
               )
           AND NOT EXISTS (
                   SELECT 1
                     FROM user_notification_prefs
                    WHERE user_id = u.id
                      AND key = 'email.digest'
                      AND enabled = FALSE
               )
           AND ($2::UUID IS NULL OR u.id = $2)
         LIMIT $1
        "#,
    )
    .bind(SWEEP_LIMIT)
    .bind(user_filter)
    .fetch_all(pool)
    .await?;
    Ok(rows
        .into_iter()
        .map(|(user_id, email, display_name, unread_count)| Candidate {
            user_id,
            email,
            display_name,
            unread_count,
        })
        .collect())
}

/// Look up the top N most-recent unread notification titles for a user.
async fn fetch_top_unread_titles(pool: &PgPool, user_id: Uuid) -> Result<Vec<String>, sqlx::Error> {
    let rows: Vec<(String,)> = sqlx::query_as(
        r#"
        SELECT title
          FROM notifications
         WHERE user_id = $1
           AND read_at IS NULL
         ORDER BY created_at DESC
         LIMIT $2
        "#,
    )
    .bind(user_id)
    .bind(TOP_TITLES)
    .fetch_all(pool)
    .await?;
    Ok(rows.into_iter().map(|(t,)| t).collect())
}

/// Atomically reject users with a successful-send marker and otherwise acquire
/// a short token-owned delivery claim. The token lets cleanup avoid deleting a
/// newer pod's lease if this worker stalls.
async fn claim_dedupe_slot(redis: &RedisPool, user_id: Uuid) -> anyhow::Result<Option<String>> {
    const CLAIM_SCRIPT: &str = r#"
        if redis.call('EXISTS', KEYS[1]) == 1 then
            return 0
        end
        if redis.call('SET', KEYS[2], ARGV[1], 'NX', 'EX', ARGV[2]) then
            return 1
        end
        return 0
    "#;
    let sent_key = format!("{REDIS_KEY_PREFIX}{user_id}");
    let claim_key = format!("{CLAIM_KEY_PREFIX}{user_id}");
    let token = Uuid::now_v7().to_string();
    let mut conn = redis
        .get()
        .await
        .map_err(|e| anyhow::anyhow!("redis conn: {e}"))?;
    let claimed: i64 = redis::cmd("EVAL")
        .arg(CLAIM_SCRIPT)
        .arg(2)
        .arg(&sent_key)
        .arg(&claim_key)
        .arg(&token)
        .arg(CLAIM_TTL_SECS)
        .query_async(&mut *conn)
        .await
        .map_err(|e| anyhow::anyhow!("claim digest slot: {e}"))?;
    Ok((claimed == 1).then_some(token))
}

/// Convert this worker's delivery claim into the 23.5-hour successful-send
/// marker. The compare-and-set script cannot consume a newer worker's claim.
async fn commit_dedupe_slot(redis: &RedisPool, user_id: Uuid, token: &str) -> anyhow::Result<bool> {
    const COMMIT_SCRIPT: &str = r#"
        if redis.call('GET', KEYS[2]) ~= ARGV[1] then
            return 0
        end
        redis.call('SET', KEYS[1], '1', 'EX', ARGV[2])
        redis.call('DEL', KEYS[2])
        return 1
    "#;
    let sent_key = format!("{REDIS_KEY_PREFIX}{user_id}");
    let claim_key = format!("{CLAIM_KEY_PREFIX}{user_id}");
    let mut conn = redis
        .get()
        .await
        .map_err(|e| anyhow::anyhow!("redis conn: {e}"))?;
    let committed: i64 = redis::cmd("EVAL")
        .arg(COMMIT_SCRIPT)
        .arg(2)
        .arg(&sent_key)
        .arg(&claim_key)
        .arg(token)
        .arg(DEDUPE_TTL_SECS)
        .query_async(&mut *conn)
        .await
        .map_err(|e| anyhow::anyhow!("commit digest slot: {e}"))?;
    Ok(committed == 1)
}

/// Release only this worker's failed delivery claim.
async fn release_dedupe_claim(
    redis: &RedisPool,
    user_id: Uuid,
    token: &str,
) -> anyhow::Result<bool> {
    const RELEASE_SCRIPT: &str = r#"
        if redis.call('GET', KEYS[1]) ~= ARGV[1] then
            return 0
        end
        return redis.call('DEL', KEYS[1])
    "#;
    let claim_key = format!("{CLAIM_KEY_PREFIX}{user_id}");
    let mut conn = redis
        .get()
        .await
        .map_err(|e| anyhow::anyhow!("redis conn: {e}"))?;
    let released: i64 = redis::cmd("EVAL")
        .arg(RELEASE_SCRIPT)
        .arg(1)
        .arg(&claim_key)
        .arg(token)
        .query_async(&mut *conn)
        .await
        .map_err(|e| anyhow::anyhow!("release digest claim: {e}"))?;
    Ok(released == 1)
}

/// Build the digest subject line.
fn build_subject(unread_count: i64) -> String {
    let suffix = if unread_count == 1 { "" } else { "s" };
    format!("Your Figmig digest: {unread_count} new notification{suffix}")
}

/// Build the plain-text digest body — greeting, top-N title list,
/// CTA back into the app.
fn build_body(display_name: &str, unread_count: i64, titles: &[String]) -> String {
    let base = std::env::var("EMAIL_DIGEST_BASE_URL")
        .or_else(|_| std::env::var("FIGMA_EXTERNAL_BASE_URL"))
        .unwrap_or_else(|_| DEFAULT_BASE_URL.to_string());
    let base = base.trim_end_matches('/');
    let mut body = String::new();
    body.push_str(&format!("Hi {display_name},\n\n"));
    body.push_str(&format!(
        "You have {unread_count} unread notification{}.\n\n",
        if unread_count == 1 { "" } else { "s" }
    ));
    if !titles.is_empty() {
        body.push_str("Recent:\n");
        for t in titles {
            body.push_str(&format!("  - {t}\n"));
        }
        body.push('\n');
    }
    body.push_str(&format!("Open Figmig -> {base}/files/\n"));
    body
}

/// Reset both successful-send and in-flight state for tests and ops tooling.
pub async fn clear_dedupe_slot(redis: &RedisPool, user_id: Uuid) -> anyhow::Result<()> {
    let sent_key = format!("{REDIS_KEY_PREFIX}{user_id}");
    let claim_key = format!("{CLAIM_KEY_PREFIX}{user_id}");
    let mut conn = redis
        .get()
        .await
        .map_err(|e| anyhow::anyhow!("redis conn: {e}"))?;
    let _: i64 = conn
        .del(&[sent_key, claim_key])
        .await
        .map_err(|e| anyhow::anyhow!("clear digest dedupe keys: {e}"))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{Arc, Mutex};

    use figma_storage::{pg, redis as storage_redis, PgConfig, RedisConfig};

    async fn try_resources() -> Option<(PgPool, RedisPool)> {
        let pg_config = PgConfig {
            url: std::env::var("DATABASE_URL").ok()?,
            max_connections: 2,
            min_connections: 1,
            connect_timeout: Duration::from_secs(5),
        };
        let redis_config = RedisConfig {
            url: std::env::var("REDIS_URL").ok()?,
            max_size: 2,
        };
        let pool = pg::connect(&pg_config).await.ok()?;
        let redis = storage_redis::connect(&redis_config).ok()?;
        redis.get().await.ok()?;
        Some((pool, redis))
    }

    #[test]
    fn subject_includes_count() {
        assert_eq!(build_subject(1), "Your Figmig digest: 1 new notification");
        let s = build_subject(7);
        assert_eq!(s, "Your Figmig digest: 7 new notifications");
    }

    #[test]
    fn body_lists_titles_and_cta() {
        let body = build_body(
            "Alex",
            3,
            &["Alice shared a doc".into(), "Bob mentioned you".into()],
        );
        assert!(body.contains("Hi Alex"));
        assert!(body.contains("3 unread notifications"));
        assert!(body.contains("Alice shared a doc"));
        assert!(body.contains("Bob mentioned you"));
        assert!(body.contains("Open Figmig ->"));
        assert!(body.contains("/files/"));
    }

    #[test]
    fn body_singular_when_one() {
        let body = build_body("Sam", 1, &[]);
        assert!(body.contains("1 unread notification."));
    }

    #[test]
    fn body_handles_empty_titles() {
        let body = build_body("Sam", 4, &[]);
        assert!(!body.contains("Recent:"));
        assert!(body.contains("Open Figmig ->"));
    }

    #[tokio::test]
    async fn sweep_dispatches_once_and_releases_failed_claim_for_retry() {
        let Some((pool, redis)) = try_resources().await else {
            eprintln!("digest sweep integration: local PostgreSQL/Redis unavailable, skipping");
            return;
        };

        let user_id = Uuid::now_v7();
        let notification_id = Uuid::now_v7();
        let email = format!("digest-{user_id}@figma-test.local");
        sqlx::query("INSERT INTO users (id, email, display_name) VALUES ($1, $2::citext, $3)")
            .bind(user_id)
            .bind(&email)
            .bind("Digest Test User")
            .execute(&pool)
            .await
            .expect("seed digest user");
        sqlx::query("INSERT INTO notifications (id, user_id, kind, title) VALUES ($1, $2, $3, $4)")
            .bind(notification_id)
            .bind(user_id)
            .bind("test.digest")
            .bind("Digest source notification")
            .execute(&pool)
            .await
            .expect("seed digest notification");
        clear_dedupe_slot(&redis, user_id)
            .await
            .expect("clear initial digest claim");

        let owned_claim = claim_dedupe_slot(&redis, user_id)
            .await
            .expect("acquire ownership probe claim")
            .expect("ownership probe should win claim");
        assert!(!release_dedupe_claim(&redis, user_id, "not-the-owner")
            .await
            .expect("foreign release probe"));
        assert!(claim_dedupe_slot(&redis, user_id)
            .await
            .expect("contended claim probe")
            .is_none());
        assert!(release_dedupe_claim(&redis, user_id, &owned_claim)
            .await
            .expect("owned release probe"));

        let failed = sweep_once_with_sender(&pool, &redis, Some(user_id), |_| async {
            Err(anyhow::anyhow!("synthetic provider failure"))
        })
        .await
        .expect("failed-provider sweep stays healthy");
        assert_eq!(failed, 0);

        let delivered = Arc::new(Mutex::new(Vec::<OutboundDigestEmail>::new()));
        let delivered_for_sender = Arc::clone(&delivered);
        let retried = sweep_once_with_sender(&pool, &redis, Some(user_id), move |message| {
            let delivered = Arc::clone(&delivered_for_sender);
            async move {
                delivered.lock().expect("delivered lock").push(message);
                Ok(())
            }
        })
        .await
        .expect("retry sweep");
        assert_eq!(retried, 1);

        let duplicate = sweep_once_with_sender(&pool, &redis, Some(user_id), |_| async { Ok(()) })
            .await
            .expect("deduped sweep");
        assert_eq!(duplicate, 0);

        let messages = delivered.lock().expect("delivered lock");
        assert_eq!(messages.len(), 1);
        assert_eq!(messages[0].user_id, user_id);
        assert_eq!(messages[0].email, email);
        assert_eq!(
            messages[0].subject,
            "Your Figmig digest: 1 new notification"
        );
        assert!(messages[0].body.contains("Digest source notification"));
        drop(messages);

        clear_dedupe_slot(&redis, user_id)
            .await
            .expect("clear final digest claim");
        sqlx::query("DELETE FROM users WHERE id = $1")
            .bind(user_id)
            .execute(&pool)
            .await
            .expect("clean digest user");
    }
}
