//! Durable, Figma-style comment email digests.
//!
//! Source events are inserted by migration-owned database triggers. This
//! module expands closed grouping windows into per-user/per-document batches,
//! then dispatches those batches through the existing email provider seam.
//! Expansion and claiming both use `FOR UPDATE SKIP LOCKED`, so multiple API
//! nodes can run the same loop without double-owning work.

use std::collections::{HashMap, HashSet};
use std::future::Future;
use std::time::Duration;

use anyhow::{anyhow, Context};
use chrono::{DateTime, TimeDelta, Utc};
use figma_storage::{
    email_delivery::{record_acceptance, EmailAcceptance},
    PgPool,
};
use sqlx::{Postgres, Row, Transaction};
use uuid::Uuid;

use crate::email::{self, Email};

const DEFAULT_GROUP_WINDOW_SECS: u64 = 30 * 60;
const DEFAULT_POLL_INTERVAL_SECS: u64 = 30;
const DEFAULT_CLAIM_LEASE_SECS: u64 = 10 * 60;
const DEFAULT_RETRY_BASE_SECS: u64 = 30;
const DEFAULT_RETRY_MAX_SECS: u64 = 60 * 60;
const DEFAULT_RETENTION_DAYS: i64 = 30;
const DEFAULT_EXPAND_LIMIT: i64 = 250;
const DEFAULT_DISPATCH_LIMIT: i64 = 20;
const MAX_EMAIL_EVENTS: usize = 50;

const GLOBAL_EVERYTHING_KEY: &str = "email.comments.global.everything";
const GLOBAL_MENTIONS_KEY: &str = "email.comments.global.mentions";
const GLOBAL_NOTHING_KEY: &str = "email.comments.global.nothing";
const EMAIL_MASTER_KEY: &str = "email.master";

#[derive(Debug, Clone)]
pub struct CommentEmailConfig {
    pub enabled: bool,
    pub group_window: Duration,
    pub poll_interval: Duration,
    pub claim_lease: Duration,
    pub retry_base: Duration,
    pub retry_max: Duration,
    pub retention_days: i64,
    pub expand_limit: i64,
    pub dispatch_limit: i64,
    pub base_url: String,
    /// Optional diagnostic/test scope. Production leaves this unset; a
    /// document-scoped pass is useful for deterministic integration tests and
    /// targeted operational replay.
    pub document_filter: Option<Uuid>,
}

impl Default for CommentEmailConfig {
    fn default() -> Self {
        Self {
            enabled: true,
            group_window: Duration::from_secs(DEFAULT_GROUP_WINDOW_SECS),
            poll_interval: Duration::from_secs(DEFAULT_POLL_INTERVAL_SECS),
            claim_lease: Duration::from_secs(DEFAULT_CLAIM_LEASE_SECS),
            retry_base: Duration::from_secs(DEFAULT_RETRY_BASE_SECS),
            retry_max: Duration::from_secs(DEFAULT_RETRY_MAX_SECS),
            retention_days: DEFAULT_RETENTION_DAYS,
            expand_limit: DEFAULT_EXPAND_LIMIT,
            dispatch_limit: DEFAULT_DISPATCH_LIMIT,
            base_url: std::env::var("FIGMA_EXTERNAL_BASE_URL")
                .unwrap_or_else(|_| "http://127.0.0.1:8123".to_string()),
            document_filter: None,
        }
    }
}

impl CommentEmailConfig {
    pub fn from_env() -> anyhow::Result<Self> {
        let defaults = Self::default();
        let config = Self {
            enabled: env_bool("COMMENT_EMAIL_ENABLED", defaults.enabled)?,
            group_window: Duration::from_secs(env_u64(
                "COMMENT_EMAIL_GROUP_WINDOW_SECS",
                defaults.group_window.as_secs(),
                1,
            )?),
            poll_interval: Duration::from_secs(env_u64(
                "COMMENT_EMAIL_POLL_INTERVAL_SECS",
                defaults.poll_interval.as_secs(),
                1,
            )?),
            claim_lease: Duration::from_secs(env_u64(
                "COMMENT_EMAIL_CLAIM_LEASE_SECS",
                defaults.claim_lease.as_secs(),
                5,
            )?),
            retry_base: Duration::from_secs(env_u64(
                "COMMENT_EMAIL_RETRY_BASE_SECS",
                defaults.retry_base.as_secs(),
                1,
            )?),
            retry_max: Duration::from_secs(env_u64(
                "COMMENT_EMAIL_RETRY_MAX_SECS",
                defaults.retry_max.as_secs(),
                1,
            )?),
            retention_days: env_i64("COMMENT_EMAIL_RETENTION_DAYS", defaults.retention_days, 1)?,
            expand_limit: env_i64("COMMENT_EMAIL_EXPAND_LIMIT", defaults.expand_limit, 1)?,
            dispatch_limit: env_i64("COMMENT_EMAIL_DISPATCH_LIMIT", defaults.dispatch_limit, 1)?,
            base_url: std::env::var("FIGMA_EXTERNAL_BASE_URL")
                .unwrap_or(defaults.base_url)
                .trim_end_matches('/')
                .to_string(),
            document_filter: std::env::var("COMMENT_EMAIL_DOCUMENT_FILTER")
                .ok()
                .filter(|raw| !raw.trim().is_empty())
                .map(|raw| {
                    raw.parse::<Uuid>()
                        .context("COMMENT_EMAIL_DOCUMENT_FILTER must be a UUID")
                })
                .transpose()?,
        };
        if config.retry_max < config.retry_base {
            return Err(anyhow!(
                "COMMENT_EMAIL_RETRY_MAX_SECS must be >= COMMENT_EMAIL_RETRY_BASE_SECS"
            ));
        }
        Ok(config)
    }
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct CommentEmailRunStats {
    pub events_expanded: usize,
    pub batch_items_created: usize,
    pub batches_claimed: usize,
    pub batches_sent: usize,
    pub batches_retried: usize,
    pub batches_cancelled: usize,
}

#[derive(Debug, Clone)]
pub struct OutboundCommentEmail {
    pub batch_id: Uuid,
    pub recipient_user_id: Uuid,
    pub receipt_flows: Vec<String>,
    pub to: String,
    pub subject: String,
    pub body_text: String,
    pub body_html: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum EventKind {
    NewComment,
    Reply,
    Reaction,
    MentionEdit,
}

impl EventKind {
    fn parse(raw: &str) -> anyhow::Result<Self> {
        match raw {
            "new_comment" => Ok(Self::NewComment),
            "reply" => Ok(Self::Reply),
            "reaction" => Ok(Self::Reaction),
            "mention_edit" => Ok(Self::MentionEdit),
            other => Err(anyhow!("unknown comment email event kind: {other}")),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum FileMode {
    Everything,
    Mentions,
    Nothing,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum GlobalMode {
    Everything,
    Mentions,
    Nothing,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum EligibilityReason {
    Everything,
    Thread,
    Mention,
}

impl EligibilityReason {
    fn as_str(self) -> &'static str {
        match self {
            Self::Everything => "everything",
            Self::Thread => "thread",
            Self::Mention => "mention",
        }
    }

    fn priority(self) -> u8 {
        match self {
            Self::Everything => 1,
            Self::Thread => 2,
            Self::Mention => 3,
        }
    }
}

#[derive(Debug, Clone)]
struct SourceEvent {
    id: Uuid,
    document_id: Uuid,
    comment_id: Uuid,
    actor_user_id: Option<Uuid>,
    kind: EventKind,
    body_snapshot: String,
    previous_body_snapshot: Option<String>,
    emoji: Option<String>,
    created_at: DateTime<Utc>,
}

#[derive(Debug)]
struct Candidate {
    id: Uuid,
    email: String,
    is_owner: bool,
    authored_count: i64,
    email_master: bool,
    file_everything: Option<bool>,
    file_mentions: Option<bool>,
    file_nothing: Option<bool>,
    global_everything: Option<bool>,
    global_mentions: Option<bool>,
    global_nothing: Option<bool>,
}

impl Candidate {
    fn explicit_file_mode(&self) -> Option<FileMode> {
        // A valid client writes a one-hot triplet atomically. If legacy or
        // malformed data leaves multiple true rows, choose the most
        // restrictive value so we never send more mail than requested.
        if self.file_nothing == Some(true) {
            Some(FileMode::Nothing)
        } else if self.file_mentions == Some(true) {
            Some(FileMode::Mentions)
        } else if self.file_everything == Some(true) {
            Some(FileMode::Everything)
        } else {
            None
        }
    }

    fn global_mode(&self) -> GlobalMode {
        if self.global_nothing == Some(true) {
            GlobalMode::Nothing
        } else if self.global_mentions == Some(true) {
            GlobalMode::Mentions
        } else if self.global_everything == Some(true) {
            GlobalMode::Everything
        } else {
            // Figma enables comment emails by default. `Everything` here
            // means "all comments on files you own + threads you joined";
            // it does not subscribe a non-owner to unrelated file comments.
            GlobalMode::Everything
        }
    }
}

#[derive(Debug)]
struct ClaimedBatch {
    id: Uuid,
    claim_token: Uuid,
    attempt_count: i32,
}

#[derive(Debug)]
struct SendEvent {
    source: SourceEvent,
    reason: EligibilityReason,
    actor_display_name: String,
}

#[derive(Debug)]
struct BatchData {
    batch_id: Uuid,
    recipient_id: Uuid,
    recipient_email: String,
    recipient_display_name: String,
    document_name: String,
    events: Vec<SendEvent>,
}

/// Start the production dispatcher loop. The returned handle should be
/// aborted during service shutdown after the HTTP server has drained.
pub fn spawn_dispatcher(pool: PgPool, config: CommentEmailConfig) -> tokio::task::JoinHandle<()> {
    tokio::spawn(async move {
        if !config.enabled {
            tracing::info!("comment email dispatcher disabled");
            return;
        }
        tracing::info!(
            group_window_secs = config.group_window.as_secs(),
            poll_interval_secs = config.poll_interval.as_secs(),
            "comment email dispatcher started"
        );
        let mut ticker = tokio::time::interval(config.poll_interval);
        ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
        loop {
            ticker.tick().await;
            match process_once(&pool, &config).await {
                Ok(stats) => {
                    if stats != CommentEmailRunStats::default() {
                        tracing::info!(?stats, "comment email dispatcher pass complete");
                    }
                }
                Err(error) => {
                    tracing::warn!(error = %error, "comment email dispatcher pass failed");
                }
            }
        }
    })
}

pub async fn process_once(
    pool: &PgPool,
    config: &CommentEmailConfig,
) -> anyhow::Result<CommentEmailRunStats> {
    let receipt_pool = pool.clone();
    process_once_with_sender(pool, config, move |outbound| {
        let receipt_pool = receipt_pool.clone();
        async move {
            let receipt = email::send(Email {
                to: &outbound.to,
                subject: &outbound.subject,
                body_text: &outbound.body_text,
                body_html: Some(&outbound.body_html),
            })
            .await?;

            // Acceptance is already final from the provider's perspective. A
            // receipt-ledger failure must not cause a blind resend.
            for flow in &outbound.receipt_flows {
                let acceptance = EmailAcceptance {
                    flow,
                    source_kind: "comment_email_batch",
                    source_id: Some(outbound.batch_id),
                    recipient_user_id: Some(outbound.recipient_user_id),
                    recipient_domain: &receipt.recipient_domain,
                    provider: &receipt.provider,
                    provider_message_id: receipt.provider_message_id.as_deref(),
                    provider_response_code: receipt.response_code,
                    accepted_at: receipt.accepted_at,
                };
                if let Err(error) = record_acceptance(&receipt_pool, &acceptance).await {
                    tracing::warn!(
                        batch_id = %outbound.batch_id,
                        flow,
                        provider = %receipt.provider,
                        provider_message_id = %receipt.provider_message_id.as_deref().unwrap_or(""),
                        error = %error,
                        "comment email acceptance receipt persistence failed",
                    );
                }
            }
            Ok(())
        }
    })
    .await
}

/// Public test seam: production calls [`process_once`], while integration
/// tests inject a recording or failing sender and assert durable DB state.
pub async fn process_once_with_sender<F, Fut>(
    pool: &PgPool,
    config: &CommentEmailConfig,
    mut sender: F,
) -> anyhow::Result<CommentEmailRunStats>
where
    F: FnMut(OutboundCommentEmail) -> Fut,
    Fut: Future<Output = Result<(), anyhow::Error>>,
{
    if !config.enabled {
        return Ok(CommentEmailRunStats::default());
    }

    let mut stats = expand_closed_windows(pool, config).await?;
    stats.batches_cancelled += cancel_empty_batches(pool, config.document_filter).await?;

    let claimed = claim_ready_batches(pool, config).await?;
    stats.batches_claimed = claimed.len();
    for batch in claimed {
        match prepare_batch(pool, config, &batch).await {
            Ok(Some(outbound)) => match sender(outbound).await {
                Ok(()) => {
                    mark_batch_sent(pool, &batch).await?;
                    stats.batches_sent += 1;
                    figma_observability::audit::count_event("figma_comment_email_batch_sent_total");
                }
                Err(error) => {
                    tracing::warn!(
                        batch_id = %batch.id,
                        attempt = batch.attempt_count,
                        error = %error,
                        "comment email provider dispatch failed"
                    );
                    mark_batch_retry(pool, config, &batch, &error).await?;
                    stats.batches_retried += 1;
                    figma_observability::audit::count_event(
                        "figma_comment_email_batch_retry_total",
                    );
                }
            },
            Ok(None) => {
                cancel_claimed_batch(pool, &batch, "no longer eligible").await?;
                stats.batches_cancelled += 1;
            }
            Err(error) => {
                tracing::warn!(
                    batch_id = %batch.id,
                    attempt = batch.attempt_count,
                    error = %error,
                    "comment email batch preparation failed"
                );
                mark_batch_retry(pool, config, &batch, &error).await?;
                stats.batches_retried += 1;
            }
        }
    }

    cleanup_old_delivery_rows(pool, config.retention_days).await?;
    Ok(stats)
}

async fn expand_closed_windows(
    pool: &PgPool,
    config: &CommentEmailConfig,
) -> anyhow::Result<CommentEmailRunStats> {
    let now = Utc::now();
    let cutoff = window_start(now, config.group_window)?;
    let mut tx = pool.begin().await?;
    let rows = sqlx::query(
        r#"
        SELECT id, document_id, comment_id, actor_user_id, event_kind,
               body_snapshot, previous_body_snapshot, emoji, created_at
        FROM comment_email_events
        WHERE expanded_at IS NULL
          AND created_at < $1
          AND ($3::uuid IS NULL OR document_id = $3)
        ORDER BY created_at, id
        LIMIT $2
        FOR UPDATE SKIP LOCKED
        "#,
    )
    .bind(cutoff)
    .bind(config.expand_limit)
    .bind(config.document_filter)
    .fetch_all(&mut *tx)
    .await?;

    let mut stats = CommentEmailRunStats::default();
    for row in rows {
        let event = SourceEvent {
            id: row.try_get("id")?,
            document_id: row.try_get("document_id")?,
            comment_id: row.try_get("comment_id")?,
            actor_user_id: row.try_get("actor_user_id")?,
            kind: EventKind::parse(row.try_get::<String, _>("event_kind")?.as_str())?,
            body_snapshot: row.try_get("body_snapshot")?,
            previous_body_snapshot: row.try_get("previous_body_snapshot")?,
            emoji: row.try_get("emoji")?,
            created_at: row.try_get("created_at")?,
        };
        let recipients = eligible_recipients(&mut tx, &event).await?;
        let start = window_start(event.created_at, config.group_window)?;
        let end = start
            + TimeDelta::seconds(
                i64::try_from(config.group_window.as_secs())
                    .context("comment email group window exceeds i64")?,
            );
        for (recipient_id, reason) in recipients {
            let batch_id: Uuid = sqlx::query_scalar(
                r#"
                INSERT INTO comment_email_batches (
                    recipient_user_id, document_id, window_start, window_end
                )
                VALUES ($1, $2, $3, $4)
                ON CONFLICT (recipient_user_id, document_id, window_start)
                DO UPDATE SET window_end = GREATEST(
                    comment_email_batches.window_end,
                    EXCLUDED.window_end
                )
                RETURNING id
                "#,
            )
            .bind(recipient_id)
            .bind(event.document_id)
            .bind(start)
            .bind(end)
            .fetch_one(&mut *tx)
            .await?;

            sqlx::query(
                r#"
                INSERT INTO comment_email_batch_events (batch_id, event_id, reason)
                VALUES ($1, $2, $3)
                ON CONFLICT (batch_id, event_id)
                DO UPDATE SET reason = CASE
                    WHEN comment_email_batch_events.reason = 'mention'
                      OR EXCLUDED.reason = 'mention' THEN 'mention'
                    WHEN comment_email_batch_events.reason = 'thread'
                      OR EXCLUDED.reason = 'thread' THEN 'thread'
                    ELSE 'everything'
                END
                "#,
            )
            .bind(batch_id)
            .bind(event.id)
            .bind(reason.as_str())
            .execute(&mut *tx)
            .await?;
            stats.batch_items_created += 1;
        }

        sqlx::query(
            r#"
            UPDATE comment_email_events
            SET expanded_at = now()
            WHERE id = $1
            "#,
        )
        .bind(event.id)
        .execute(&mut *tx)
        .await?;
        stats.events_expanded += 1;
    }
    tx.commit().await?;
    Ok(stats)
}

async fn eligible_recipients(
    tx: &mut Transaction<'_, Postgres>,
    event: &SourceEvent,
) -> anyhow::Result<HashMap<Uuid, EligibilityReason>> {
    let participants = match event.kind {
        EventKind::Reply | EventKind::Reaction => thread_participants(tx, event.comment_id).await?,
        EventKind::NewComment | EventKind::MentionEdit => HashSet::new(),
    };

    let new_mentions = mention_emails_for_event(event);
    let mention_emails: Vec<String> = new_mentions.iter().cloned().collect();
    let participant_ids: Vec<Uuid> = participants.iter().copied().collect();
    let candidates = candidate_users(tx, event, &participant_ids, &mention_emails).await?;

    let mut out = HashMap::new();
    for candidate in candidates {
        if event.actor_user_id == Some(candidate.id) || !candidate.email_master {
            continue;
        }
        let is_mention = new_mentions.contains(&candidate.email.to_ascii_lowercase());
        if is_mention {
            out.insert(candidate.id, EligibilityReason::Mention);
            continue;
        }
        let is_participant = participants.contains(&candidate.id);
        if let Some(reason) = non_mention_eligibility(&candidate, event.kind, is_participant) {
            out.entry(candidate.id)
                .and_modify(|current| {
                    if reason.priority() > current.priority() {
                        *current = reason;
                    }
                })
                .or_insert(reason);
        }
    }
    Ok(out)
}

fn non_mention_eligibility(
    candidate: &Candidate,
    kind: EventKind,
    is_participant: bool,
) -> Option<EligibilityReason> {
    if kind == EventKind::MentionEdit {
        return None;
    }

    let explicit = candidate.explicit_file_mode();
    let automatic_everything = candidate.is_owner || candidate.authored_count >= 2;
    let gets_all_comments = match explicit {
        Some(FileMode::Everything) => true,
        Some(FileMode::Mentions | FileMode::Nothing) => false,
        None => automatic_everything,
    };

    match kind {
        EventKind::NewComment | EventKind::Reply if gets_all_comments => {
            Some(EligibilityReason::Everything)
        }
        EventKind::Reply | EventKind::Reaction if is_participant => {
            let gets_thread_activity = match explicit {
                Some(FileMode::Everything | FileMode::Mentions) => true,
                Some(FileMode::Nothing) => false,
                None => !matches!(candidate.global_mode(), GlobalMode::Nothing),
            };
            gets_thread_activity.then_some(EligibilityReason::Thread)
        }
        EventKind::NewComment | EventKind::Reply | EventKind::Reaction | EventKind::MentionEdit => {
            None
        }
    }
}

async fn candidate_users(
    tx: &mut Transaction<'_, Postgres>,
    event: &SourceEvent,
    participant_ids: &[Uuid],
    mention_emails: &[String],
) -> anyhow::Result<Vec<Candidate>> {
    let file_everything_key = file_pref_key(event.document_id, "everything");
    let file_mentions_key = file_pref_key(event.document_id, "mentions");
    let file_nothing_key = file_pref_key(event.document_id, "nothing");
    let rows = sqlx::query(
        r#"
        WITH doc AS (
            SELECT id, workspace_id, owner_user_id
            FROM documents
            WHERE id = $1 AND deleted_at IS NULL
        ),
        seed AS (
            SELECT owner_user_id AS user_id FROM doc
            UNION
            SELECT p.user_id
            FROM user_notification_prefs p
            WHERE p.key IN ($3, $4, $5)
            UNION
            SELECT c.author_user_id
            FROM comments c
            WHERE c.document_id = $1
              AND c.author_user_id IS NOT NULL
              AND c.created_at <= $2
            GROUP BY c.author_user_id
            HAVING COUNT(*) >= 2
            UNION
            SELECT UNNEST($6::uuid[])
            UNION
            SELECT u.id
            FROM users u
            WHERE lower(u.email::text) = ANY($7::text[])
        )
        SELECT
            u.id,
            u.email::text AS email,
            (u.id = d.owner_user_id) AS is_owner,
            (
                SELECT COUNT(*)
                FROM comments c
                WHERE c.document_id = d.id
                  AND c.author_user_id = u.id
                  AND c.created_at <= $2
            )::bigint AS authored_count,
            (
                SELECT enabled FROM user_notification_prefs
                WHERE user_id = u.id AND key = $8
            ) AS email_master,
            (
                SELECT enabled FROM user_notification_prefs
                WHERE user_id = u.id AND key = $3
            ) AS file_everything,
            (
                SELECT enabled FROM user_notification_prefs
                WHERE user_id = u.id AND key = $4
            ) AS file_mentions,
            (
                SELECT enabled FROM user_notification_prefs
                WHERE user_id = u.id AND key = $5
            ) AS file_nothing,
            (
                SELECT enabled FROM user_notification_prefs
                WHERE user_id = u.id AND key = $9
            ) AS global_everything,
            (
                SELECT enabled FROM user_notification_prefs
                WHERE user_id = u.id AND key = $10
            ) AS global_mentions,
            (
                SELECT enabled FROM user_notification_prefs
                WHERE user_id = u.id AND key = $11
            ) AS global_nothing
        FROM seed s
        JOIN users u ON u.id = s.user_id
        CROSS JOIN doc d
        JOIN workspaces w ON w.id = d.workspace_id AND w.deleted_at IS NULL
        WHERE
            u.id = d.owner_user_id
            OR EXISTS (
                SELECT 1 FROM workspace_members wm
                WHERE wm.workspace_id = d.workspace_id AND wm.user_id = u.id
            )
            OR EXISTS (
                SELECT 1 FROM document_acl acl
                WHERE acl.document_id = d.id
                  AND acl.principal_type = 'user'
                  AND acl.principal_id = u.id
            )
            OR EXISTS (
                SELECT 1
                FROM workspace_group_members gm
                JOIN document_group_acl ga ON ga.group_id = gm.group_id
                WHERE gm.user_id = u.id AND ga.document_id = d.id
            )
        "#,
    )
    .bind(event.document_id)
    .bind(event.created_at)
    .bind(&file_everything_key)
    .bind(&file_mentions_key)
    .bind(&file_nothing_key)
    .bind(participant_ids)
    .bind(mention_emails)
    .bind(EMAIL_MASTER_KEY)
    .bind(GLOBAL_EVERYTHING_KEY)
    .bind(GLOBAL_MENTIONS_KEY)
    .bind(GLOBAL_NOTHING_KEY)
    .fetch_all(&mut **tx)
    .await?;

    rows.into_iter()
        .map(|row| {
            Ok(Candidate {
                id: row.try_get("id")?,
                email: row.try_get("email")?,
                is_owner: row.try_get("is_owner")?,
                authored_count: row.try_get("authored_count")?,
                email_master: row
                    .try_get::<Option<bool>, _>("email_master")?
                    .unwrap_or(true),
                file_everything: row.try_get("file_everything")?,
                file_mentions: row.try_get("file_mentions")?,
                file_nothing: row.try_get("file_nothing")?,
                global_everything: row.try_get("global_everything")?,
                global_mentions: row.try_get("global_mentions")?,
                global_nothing: row.try_get("global_nothing")?,
            })
        })
        .collect()
}

async fn thread_participants(
    tx: &mut Transaction<'_, Postgres>,
    comment_id: Uuid,
) -> anyhow::Result<HashSet<Uuid>> {
    let rows = sqlx::query(
        r#"
        WITH RECURSIVE ancestors AS (
            SELECT id, parent_id
            FROM comments
            WHERE id = $1
            UNION ALL
            SELECT parent.id, parent.parent_id
            FROM comments parent
            JOIN ancestors child ON child.parent_id = parent.id
        ),
        root AS (
            SELECT id
            FROM ancestors
            WHERE parent_id IS NULL
            LIMIT 1
        ),
        thread AS (
            SELECT c.id, c.author_user_id
            FROM comments c
            JOIN root r ON r.id = c.id
            UNION ALL
            SELECT child.id, child.author_user_id
            FROM comments child
            JOIN thread parent ON child.parent_id = parent.id
        )
        SELECT DISTINCT author_user_id
        FROM thread
        WHERE author_user_id IS NOT NULL
        "#,
    )
    .bind(comment_id)
    .fetch_all(&mut **tx)
    .await?;
    rows.into_iter()
        .map(|row| row.try_get("author_user_id").map_err(Into::into))
        .collect()
}

fn mention_emails_for_event(event: &SourceEvent) -> HashSet<String> {
    let current: HashSet<String> = crate::comments::parse_mention_emails(&event.body_snapshot)
        .into_iter()
        .map(|email| email.to_ascii_lowercase())
        .collect();
    if event.kind != EventKind::MentionEdit {
        return current;
    }
    let previous: HashSet<String> = event
        .previous_body_snapshot
        .as_deref()
        .map(crate::comments::parse_mention_emails)
        .unwrap_or_default()
        .into_iter()
        .map(|email| email.to_ascii_lowercase())
        .collect();
    current.difference(&previous).cloned().collect()
}

async fn claim_ready_batches(
    pool: &PgPool,
    config: &CommentEmailConfig,
) -> anyhow::Result<Vec<ClaimedBatch>> {
    let now = Utc::now();
    let lease_expired_before = now
        - TimeDelta::seconds(
            i64::try_from(config.claim_lease.as_secs())
                .context("comment email claim lease exceeds i64")?,
        );
    let token = Uuid::new_v4();
    let rows = sqlx::query(
        r#"
        WITH picked AS (
            SELECT b.id
            FROM comment_email_batches b
            WHERE b.sent_at IS NULL
              AND b.cancelled_at IS NULL
              AND b.available_at <= $1
              AND (b.claimed_at IS NULL OR b.claimed_at < $2)
              AND EXISTS (
                  SELECT 1 FROM comment_email_batch_events item
                  WHERE item.batch_id = b.id
              )
              AND ($5::uuid IS NULL OR b.document_id = $5)
            ORDER BY b.window_start, b.id
            LIMIT $3
            FOR UPDATE SKIP LOCKED
        )
        UPDATE comment_email_batches b
        SET claimed_at = $1,
            claim_token = $4,
            attempt_count = b.attempt_count + 1,
            last_error = NULL
        FROM picked
        WHERE b.id = picked.id
        RETURNING b.id, b.attempt_count
        "#,
    )
    .bind(now)
    .bind(lease_expired_before)
    .bind(config.dispatch_limit)
    .bind(token)
    .bind(config.document_filter)
    .fetch_all(pool)
    .await?;
    rows.into_iter()
        .map(|row| {
            Ok(ClaimedBatch {
                id: row.try_get("id")?,
                claim_token: token,
                attempt_count: row.try_get("attempt_count")?,
            })
        })
        .collect()
}

async fn prepare_batch(
    pool: &PgPool,
    config: &CommentEmailConfig,
    claimed: &ClaimedBatch,
) -> anyhow::Result<Option<OutboundCommentEmail>> {
    let mut tx = pool.begin().await?;
    let metadata = sqlx::query(
        r#"
        SELECT b.recipient_user_id,
               u.email::text AS recipient_email,
               u.display_name AS recipient_display_name,
               d.name AS document_name
        FROM comment_email_batches b
        JOIN users u ON u.id = b.recipient_user_id
        JOIN documents d ON d.id = b.document_id
        WHERE b.id = $1
          AND b.claim_token = $2
          AND b.sent_at IS NULL
          AND b.cancelled_at IS NULL
        FOR UPDATE
        "#,
    )
    .bind(claimed.id)
    .bind(claimed.claim_token)
    .fetch_optional(&mut *tx)
    .await?;
    let Some(metadata) = metadata else {
        tx.commit().await?;
        return Ok(None);
    };
    let recipient_id: Uuid = metadata.try_get("recipient_user_id")?;

    let rows = sqlx::query(
        r#"
        SELECT e.id, e.document_id, e.comment_id, e.actor_user_id,
               e.event_kind, e.body_snapshot, e.previous_body_snapshot,
               e.emoji, e.created_at, item.reason,
               COALESCE(actor.display_name, 'Someone') AS actor_display_name
        FROM comment_email_batch_events item
        JOIN comment_email_events e ON e.id = item.event_id
        LEFT JOIN users actor ON actor.id = e.actor_user_id
        WHERE item.batch_id = $1
        ORDER BY e.created_at, e.id
        "#,
    )
    .bind(claimed.id)
    .fetch_all(&mut *tx)
    .await?;

    let mut events = Vec::with_capacity(rows.len());
    for row in rows {
        let source = SourceEvent {
            id: row.try_get("id")?,
            document_id: row.try_get("document_id")?,
            comment_id: row.try_get("comment_id")?,
            actor_user_id: row.try_get("actor_user_id")?,
            kind: EventKind::parse(row.try_get::<String, _>("event_kind")?.as_str())?,
            body_snapshot: row.try_get("body_snapshot")?,
            previous_body_snapshot: row.try_get("previous_body_snapshot")?,
            emoji: row.try_get("emoji")?,
            created_at: row.try_get("created_at")?,
        };
        let current = eligible_recipients(&mut tx, &source).await?;
        let Some(reason) = current.get(&recipient_id).copied() else {
            sqlx::query(
                r#"
                DELETE FROM comment_email_batch_events
                WHERE batch_id = $1 AND event_id = $2
                "#,
            )
            .bind(claimed.id)
            .bind(source.id)
            .execute(&mut *tx)
            .await?;
            continue;
        };
        let stored_reason: String = row.try_get("reason")?;
        if stored_reason != reason.as_str() {
            sqlx::query(
                r#"
                UPDATE comment_email_batch_events
                SET reason = $3
                WHERE batch_id = $1 AND event_id = $2
                "#,
            )
            .bind(claimed.id)
            .bind(source.id)
            .bind(reason.as_str())
            .execute(&mut *tx)
            .await?;
        }
        events.push(SendEvent {
            source,
            reason,
            actor_display_name: row.try_get("actor_display_name")?,
        });
    }

    if events.is_empty() {
        tx.commit().await?;
        return Ok(None);
    }
    let batch = BatchData {
        batch_id: claimed.id,
        recipient_id,
        recipient_email: metadata.try_get("recipient_email")?,
        recipient_display_name: metadata.try_get("recipient_display_name")?,
        document_name: metadata.try_get("document_name")?,
        events,
    };
    tx.commit().await?;
    Ok(Some(render_batch_email(&batch, &config.base_url)))
}

fn render_batch_email(batch: &BatchData, base_url: &str) -> OutboundCommentEmail {
    let count = batch.events.len();
    let mut receipt_flows = vec!["comment_activity".to_string()];
    if batch
        .events
        .iter()
        .any(|event| event.reason == EligibilityReason::Mention)
    {
        receipt_flows.push("comment_mention".to_string());
    }
    if batch
        .events
        .iter()
        .any(|event| event.source.kind == EventKind::Reply)
    {
        receipt_flows.push("comment_reply".to_string());
    }
    let subject = if count == 1 {
        format!("New comment activity in “{}”", batch.document_name)
    } else {
        format!("{count} comment updates in “{}”", batch.document_name)
    };
    let mut text = format!(
        "Hi {},\n\n{} in “{}”:\n\n",
        display_first_name(&batch.recipient_display_name),
        if count == 1 {
            "There is 1 new comment update".to_string()
        } else {
            format!("There are {count} new comment updates")
        },
        batch.document_name,
    );
    let mut html_items = String::new();
    let visible = batch.events.iter().take(MAX_EMAIL_EVENTS);
    for event in visible {
        let verb = event_verb(event);
        let excerpt = compact_excerpt(&event.source.body_snapshot, 240);
        let link = format!(
            "{}/design/?doc={}#comment={}",
            base_url.trim_end_matches('/'),
            event.source.document_id,
            event.source.comment_id,
        );
        text.push_str(&format!("• {} {}\n", event.actor_display_name, verb));
        if !excerpt.is_empty() && event.source.kind != EventKind::Reaction {
            text.push_str(&format!("  {excerpt}\n"));
        }
        text.push_str(&format!("  {link}\n\n"));

        html_items.push_str("<li style=\"margin:0 0 16px 0\">");
        html_items.push_str(&format!(
            "<strong>{}</strong> {}",
            escape_html(&event.actor_display_name),
            escape_html(&verb),
        ));
        if !excerpt.is_empty() && event.source.kind != EventKind::Reaction {
            html_items.push_str(&format!(
                "<div style=\"margin:6px 0;color:#555\">{}</div>",
                escape_html(&excerpt),
            ));
        }
        html_items.push_str(&format!(
            "<a href=\"{}\" style=\"color:#0d99ff\">View comment</a></li>",
            escape_html(&link),
        ));
    }
    if count > MAX_EMAIL_EVENTS {
        let remaining = count - MAX_EMAIL_EVENTS;
        text.push_str(&format!("…and {remaining} more updates.\n\n"));
        html_items.push_str(&format!("<li>…and {} more updates.</li>", remaining,));
    }
    text.push_str("— Figmig\n");
    let body_html = format!(
        "<!doctype html><html><body style=\"font-family:Inter,Arial,sans-serif;color:#1e1e1e\">\
         <p>Hi {},</p><p>{} in <strong>“{}”</strong>:</p>\
         <ul style=\"padding-left:20px\">{}</ul><p>— Figmig</p></body></html>",
        escape_html(display_first_name(&batch.recipient_display_name)),
        if count == 1 {
            "There is 1 new comment update".to_string()
        } else {
            format!("There are {count} new comment updates")
        },
        escape_html(&batch.document_name),
        html_items,
    );
    OutboundCommentEmail {
        batch_id: batch.batch_id,
        recipient_user_id: batch.recipient_id,
        receipt_flows,
        to: batch.recipient_email.clone(),
        subject,
        body_text: text,
        body_html,
    }
}

fn event_verb(event: &SendEvent) -> String {
    match event.source.kind {
        EventKind::Reaction => format!(
            "reacted {} to a thread you participated in",
            event.source.emoji.as_deref().unwrap_or(""),
        ),
        EventKind::MentionEdit => "mentioned you in an edited comment".to_string(),
        EventKind::NewComment | EventKind::Reply if event.reason == EligibilityReason::Mention => {
            "mentioned you".to_string()
        }
        EventKind::Reply if event.reason == EligibilityReason::Thread => {
            "replied in a thread you participated in".to_string()
        }
        EventKind::Reply => "replied".to_string(),
        EventKind::NewComment => "commented".to_string(),
    }
}

async fn mark_batch_sent(pool: &PgPool, batch: &ClaimedBatch) -> anyhow::Result<()> {
    let result = sqlx::query(
        r#"
        UPDATE comment_email_batches
        SET sent_at = now(),
            claimed_at = NULL,
            claim_token = NULL,
            last_error = NULL
        WHERE id = $1 AND claim_token = $2 AND sent_at IS NULL
        "#,
    )
    .bind(batch.id)
    .bind(batch.claim_token)
    .execute(pool)
    .await?;
    if result.rows_affected() != 1 {
        return Err(anyhow!(
            "comment email batch {} lost its claim before sent acknowledgement",
            batch.id
        ));
    }
    Ok(())
}

async fn mark_batch_retry(
    pool: &PgPool,
    config: &CommentEmailConfig,
    batch: &ClaimedBatch,
    error: &anyhow::Error,
) -> anyhow::Result<()> {
    let exponent = u32::try_from(batch.attempt_count.saturating_sub(1))
        .unwrap_or(u32::MAX)
        .min(20);
    let multiplier = 1_u64.checked_shl(exponent).unwrap_or(u64::MAX);
    let delay_secs = config
        .retry_base
        .as_secs()
        .saturating_mul(multiplier)
        .min(config.retry_max.as_secs());
    let available_at = Utc::now()
        + TimeDelta::seconds(i64::try_from(delay_secs).context("retry delay exceeds i64")?);
    let error_text: String = error.to_string().chars().take(1_000).collect();
    let result = sqlx::query(
        r#"
        UPDATE comment_email_batches
        SET available_at = $3,
            claimed_at = NULL,
            claim_token = NULL,
            last_error = $4
        WHERE id = $1 AND claim_token = $2 AND sent_at IS NULL
        "#,
    )
    .bind(batch.id)
    .bind(batch.claim_token)
    .bind(available_at)
    .bind(error_text)
    .execute(pool)
    .await?;
    if result.rows_affected() != 1 {
        return Err(anyhow!(
            "comment email batch {} lost its claim before retry scheduling",
            batch.id
        ));
    }
    Ok(())
}

async fn cancel_claimed_batch(
    pool: &PgPool,
    batch: &ClaimedBatch,
    reason: &str,
) -> anyhow::Result<()> {
    let result = sqlx::query(
        r#"
        UPDATE comment_email_batches
        SET cancelled_at = now(),
            claimed_at = NULL,
            claim_token = NULL,
            last_error = $3
        WHERE id = $1 AND claim_token = $2 AND sent_at IS NULL
        "#,
    )
    .bind(batch.id)
    .bind(batch.claim_token)
    .bind(reason)
    .execute(pool)
    .await?;
    if result.rows_affected() != 1 {
        return Err(anyhow!(
            "comment email batch {} lost its claim before cancellation",
            batch.id
        ));
    }
    Ok(())
}

async fn cancel_empty_batches(
    pool: &PgPool,
    document_filter: Option<Uuid>,
) -> anyhow::Result<usize> {
    let result = sqlx::query(
        r#"
        UPDATE comment_email_batches b
        SET cancelled_at = now(),
            claimed_at = NULL,
            claim_token = NULL,
            last_error = 'no pending events'
        WHERE b.sent_at IS NULL
          AND b.cancelled_at IS NULL
          AND ($1::uuid IS NULL OR b.document_id = $1)
          AND NOT EXISTS (
              SELECT 1 FROM comment_email_batch_events item
              WHERE item.batch_id = b.id
          )
        "#,
    )
    .bind(document_filter)
    .execute(pool)
    .await?;
    Ok(usize::try_from(result.rows_affected()).unwrap_or(usize::MAX))
}

async fn cleanup_old_delivery_rows(pool: &PgPool, retention_days: i64) -> anyhow::Result<()> {
    let cutoff = Utc::now() - TimeDelta::days(retention_days);
    sqlx::query(
        r#"
        DELETE FROM comment_email_batches
        WHERE COALESCE(sent_at, cancelled_at) < $1
        "#,
    )
    .bind(cutoff)
    .execute(pool)
    .await?;
    sqlx::query(
        r#"
        DELETE FROM comment_email_events e
        WHERE e.expanded_at IS NOT NULL
          AND e.created_at < $1
          AND NOT EXISTS (
              SELECT 1 FROM comment_email_batch_events item
              WHERE item.event_id = e.id
          )
        "#,
    )
    .bind(cutoff)
    .execute(pool)
    .await?;
    Ok(())
}

fn window_start(timestamp: DateTime<Utc>, window: Duration) -> anyhow::Result<DateTime<Utc>> {
    let seconds =
        i64::try_from(window.as_secs()).context("comment email group window exceeds i64")?;
    if seconds <= 0 {
        return Err(anyhow!("comment email group window must be positive"));
    }
    let bucket = timestamp.timestamp().div_euclid(seconds) * seconds;
    DateTime::from_timestamp(bucket, 0).ok_or_else(|| anyhow!("invalid email window timestamp"))
}

fn file_pref_key(document_id: Uuid, mode: &str) -> String {
    format!("email.comments.file.{document_id}.{mode}")
}

fn compact_excerpt(body: &str, max_chars: usize) -> String {
    let normalized = body.split_whitespace().collect::<Vec<_>>().join(" ");
    let count = normalized.chars().count();
    if count <= max_chars {
        return normalized;
    }
    let mut excerpt: String = normalized
        .chars()
        .take(max_chars.saturating_sub(1))
        .collect();
    excerpt.push('…');
    excerpt
}

fn display_first_name(display_name: &str) -> &str {
    display_name
        .split_whitespace()
        .next()
        .filter(|value| !value.is_empty())
        .unwrap_or("there")
}

fn escape_html(value: &str) -> String {
    value
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&#39;")
}

fn env_bool(name: &str, default: bool) -> anyhow::Result<bool> {
    let Ok(raw) = std::env::var(name) else {
        return Ok(default);
    };
    match raw.trim().to_ascii_lowercase().as_str() {
        "1" | "true" | "yes" | "on" => Ok(true),
        "0" | "false" | "no" | "off" => Ok(false),
        _ => Err(anyhow!("{name} must be a boolean")),
    }
}

fn env_u64(name: &str, default: u64, min: u64) -> anyhow::Result<u64> {
    let value = match std::env::var(name) {
        Ok(raw) => raw
            .trim()
            .parse::<u64>()
            .with_context(|| format!("{name} must be an unsigned integer"))?,
        Err(_) => default,
    };
    if value < min {
        return Err(anyhow!("{name} must be >= {min}"));
    }
    Ok(value)
}

fn env_i64(name: &str, default: i64, min: i64) -> anyhow::Result<i64> {
    let value = match std::env::var(name) {
        Ok(raw) => raw
            .trim()
            .parse::<i64>()
            .with_context(|| format!("{name} must be an integer"))?,
        Err(_) => default,
    };
    if value < min {
        return Err(anyhow!("{name} must be >= {min}"));
    }
    Ok(value)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn candidate(
        file_mode: Option<FileMode>,
        global_mode: GlobalMode,
        is_owner: bool,
        authored_count: i64,
    ) -> Candidate {
        Candidate {
            id: Uuid::nil(),
            email: "user@example.com".to_string(),
            is_owner,
            authored_count,
            email_master: true,
            file_everything: (file_mode == Some(FileMode::Everything)).then_some(true),
            file_mentions: (file_mode == Some(FileMode::Mentions)).then_some(true),
            file_nothing: (file_mode == Some(FileMode::Nothing)).then_some(true),
            global_everything: (global_mode == GlobalMode::Everything).then_some(true),
            global_mentions: (global_mode == GlobalMode::Mentions).then_some(true),
            global_nothing: (global_mode == GlobalMode::Nothing).then_some(true),
        }
    }

    #[test]
    fn owner_and_two_commenter_get_unrelated_new_comments() {
        let owner = candidate(None, GlobalMode::Mentions, true, 0);
        assert_eq!(
            non_mention_eligibility(&owner, EventKind::NewComment, false),
            Some(EligibilityReason::Everything)
        );
        let active_non_owner = candidate(None, GlobalMode::Mentions, false, 2);
        assert_eq!(
            non_mention_eligibility(&active_non_owner, EventKind::NewComment, false),
            Some(EligibilityReason::Everything)
        );
    }

    #[test]
    fn explicit_nothing_suppresses_thread_but_mentions_are_separate() {
        let user = candidate(Some(FileMode::Nothing), GlobalMode::Everything, false, 8);
        assert_eq!(non_mention_eligibility(&user, EventKind::Reply, true), None);
        assert_eq!(
            non_mention_eligibility(&user, EventKind::Reaction, true),
            None
        );
    }

    #[test]
    fn mentions_mode_includes_replies_and_reactions_to_participated_threads() {
        let user = candidate(Some(FileMode::Mentions), GlobalMode::Nothing, false, 0);
        assert_eq!(
            non_mention_eligibility(&user, EventKind::Reply, true),
            Some(EligibilityReason::Thread)
        );
        assert_eq!(
            non_mention_eligibility(&user, EventKind::Reaction, true),
            Some(EligibilityReason::Thread)
        );
        assert_eq!(
            non_mention_eligibility(&user, EventKind::NewComment, false),
            None
        );
    }

    #[test]
    fn window_start_uses_fixed_thirty_minute_buckets() {
        let ts = DateTime::parse_from_rfc3339("2026-07-16T10:29:59Z")
            .unwrap()
            .with_timezone(&Utc);
        assert_eq!(
            window_start(ts, Duration::from_secs(1_800)).unwrap(),
            DateTime::parse_from_rfc3339("2026-07-16T10:00:00Z")
                .unwrap()
                .with_timezone(&Utc)
        );
    }

    #[test]
    fn mention_edit_only_keeps_new_mentions() {
        let event = SourceEvent {
            id: Uuid::new_v4(),
            document_id: Uuid::new_v4(),
            comment_id: Uuid::new_v4(),
            actor_user_id: None,
            kind: EventKind::MentionEdit,
            body_snapshot: "keep @one@example.com add @two@example.com".to_string(),
            previous_body_snapshot: Some("keep @one@example.com".to_string()),
            emoji: None,
            created_at: Utc::now(),
        };
        assert_eq!(
            mention_emails_for_event(&event),
            HashSet::from(["two@example.com".to_string()])
        );
    }
}
