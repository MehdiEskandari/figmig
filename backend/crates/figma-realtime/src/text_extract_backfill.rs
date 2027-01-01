//! Periodic backfill of `documents.text_content` from the latest
//! manifest snapshot.
//!
//! Migration 0042 added `documents.text_content` (plain TEXT) + a
//! generated `text_content_fts` tsvector so the files-page "find by
//! content" surface can locate documents by what their layers say.
//! Existing rows ship with `text_content = NULL`, which means the
//! FTS index has nothing to match against until a backfill pass
//! populates the column.
//!
//! This task is the backfill loop (task 366; completes the
//! content-search loop opened by task 344). On a cadence
//! (`TEXT_BACKFILL_INTERVAL_SECS`, default 300 = 5 min) it:
//!
//! 1. Selects up to 50 documents where `text_content IS NULL AND
//!    deleted_at IS NULL AND manifest_url IS NOT NULL`, ordered by
//!    `updated_at DESC` so freshly active docs win.
//! 2. For each doc: fetches the manifest body over HTTP with a 10 s
//!    timeout, runs `figma_converter::extract_text_from_manifest`,
//!    UPDATEs `documents.text_content` (and bumps `updated_at` is
//!    deliberately NOT done — this is a behind-the-scenes index
//!    pass, not a user mutation).
//! 3. Throttles to **max 10 docs per minute**: after each chunk of
//!    10 it sleeps the remainder of a one-minute window before the
//!    next chunk in the same sweep.
//! 4. On a fetch / decode / I/O failure for a single doc: logs warn
//!    and **skips** the row — `text_content` stays NULL so the next
//!    sweep retries.
//! 5. On a successful extract that returns an empty string: stores
//!    `''` (empty string) rather than NULL so the sweep doesn't keep
//!    re-fetching the same manifest forever (idempotent).
//!
//! Errors that aren't tied to a single doc (the SELECT failing, the
//! reqwest client failing to build) are logged and the loop continues
//! at the next interval — we never crash the spawn.

use std::time::Duration;

use figma_storage::PgPool;
use tokio::task::JoinHandle;
use uuid::Uuid;

/// How many documents we look at per sweep. Bounded so a single sweep
/// can't monopolise the connection pool / outbound HTTP budget even on
/// a freshly migrated database with millions of empty rows.
const SWEEP_LIMIT: i64 = 50;

/// Throttle ceiling: at most this many docs are processed per rolling
/// 60 s window. Configured as a chunk size + a window sleep below.
const MAX_DOCS_PER_MINUTE: usize = 10;

/// Sliding throttle window. After every `MAX_DOCS_PER_MINUTE`
/// successful or skipped docs, we sleep the remainder of this window
/// before pulling the next chunk.
const THROTTLE_WINDOW: Duration = Duration::from_secs(60);

/// Per-request manifest fetch timeout. Manifests are small JSON
/// blobs hosted on the docs bucket; a generous 10 s covers slow DNS
/// + cold S3 reads while still bailing on a wedged endpoint.
const HTTP_TIMEOUT: Duration = Duration::from_secs(10);

/// Spawn the periodic text-content backfill task.
///
/// Runs forever on the current tokio runtime, sleeping `interval_secs`
/// between sweeps. Returns the join handle so the caller can keep it
/// alive for the process lifetime; dropping the handle does not abort
/// the task on its own (tokio detaches it).
pub fn spawn_text_extract_backfill(pool: PgPool, interval_secs: u64) -> JoinHandle<()> {
    tokio::spawn(async move {
        // One reqwest client reused across all sweeps. Connection
        // pooling matters when consecutive sweeps target the same S3
        // host.
        let http = match reqwest::Client::builder().timeout(HTTP_TIMEOUT).build() {
            Ok(c) => c,
            Err(err) => {
                tracing::warn!(
                    error = %err,
                    "text-extract backfill: build http client failed; task exiting",
                );
                return;
            }
        };

        loop {
            tokio::time::sleep(Duration::from_secs(interval_secs)).await;
            match backfill_once(&pool, &http).await {
                Ok(stats) => tracing::info!(
                    scanned = stats.scanned,
                    updated = stats.updated,
                    skipped = stats.skipped,
                    "text-extract backfill sweep",
                ),
                Err(err) => tracing::warn!(
                    error = ?err,
                    "text-extract backfill sweep failed",
                ),
            }
        }
    })
}

/// Per-sweep statistics surfaced for logging.
#[derive(Debug, Default)]
pub struct BackfillStats {
    /// Rows the SELECT returned in this sweep (bounded by
    /// [`SWEEP_LIMIT`]).
    pub scanned: usize,
    /// Rows where the UPDATE succeeded (including empty-string
    /// idempotent writes).
    pub updated: usize,
    /// Rows skipped due to a fetch / decode error.
    pub skipped: usize,
}

/// A single document row to backfill — only the columns the loop
/// reads back from the SELECT.
#[derive(Debug, Clone)]
struct Candidate {
    id: Uuid,
    manifest_url: String,
}

/// Run one sweep: pull up to [`SWEEP_LIMIT`] candidates, then process
/// them in throttled chunks of [`MAX_DOCS_PER_MINUTE`].
///
/// Returns aggregate stats. A SELECT failure bubbles up; per-doc
/// failures are absorbed into `stats.skipped` so a single bad
/// manifest can't poison the rest of the sweep.
pub async fn backfill_once(
    pool: &PgPool,
    http: &reqwest::Client,
) -> Result<BackfillStats, sqlx::Error> {
    let candidates = select_candidates(pool).await?;
    let mut stats = BackfillStats {
        scanned: candidates.len(),
        ..BackfillStats::default()
    };

    if candidates.is_empty() {
        return Ok(stats);
    }

    // Process in chunks of MAX_DOCS_PER_MINUTE; sleep the remainder of
    // THROTTLE_WINDOW between chunks. The last chunk doesn't need a
    // trailing sleep (the outer sweep interval already gates the next
    // pass).
    let mut iter = candidates.into_iter();
    loop {
        let chunk: Vec<Candidate> = iter.by_ref().take(MAX_DOCS_PER_MINUTE).collect();
        if chunk.is_empty() {
            break;
        }
        let chunk_started = tokio::time::Instant::now();
        for cand in chunk {
            match process_one(pool, http, &cand).await {
                Ok(()) => stats.updated += 1,
                Err(err) => {
                    stats.skipped += 1;
                    tracing::warn!(
                        document_id = %cand.id,
                        manifest_url = %cand.manifest_url,
                        error = ?err,
                        "text-extract backfill: doc skipped",
                    );
                }
            }
        }
        // Only sleep if there's still work queued — avoids an idle
        // wait at the tail of the sweep.
        if iter.len() > 0 {
            let elapsed = chunk_started.elapsed();
            if let Some(remaining) = THROTTLE_WINDOW.checked_sub(elapsed) {
                tokio::time::sleep(remaining).await;
            }
        }
    }

    Ok(stats)
}

/// Pick the next batch of documents needing a text-content backfill.
///
/// Ordering is `updated_at DESC` so freshly active docs surface in the
/// FTS index first; deleted (soft-trashed) docs and docs without a
/// manifest are excluded. Uses the runtime `sqlx::query_as` API
/// (rather than the compile-time `query!` macro) so the build doesn't
/// require a prepared sqlx cache entry for this exact statement.
async fn select_candidates(pool: &PgPool) -> Result<Vec<Candidate>, sqlx::Error> {
    let rows: Vec<(Uuid, String)> = sqlx::query_as(
        r#"
        SELECT id, manifest_url
          FROM documents
         WHERE text_content IS NULL
           AND deleted_at IS NULL
           AND manifest_url IS NOT NULL
         ORDER BY updated_at DESC
         LIMIT $1
        "#,
    )
    .bind(SWEEP_LIMIT)
    .fetch_all(pool)
    .await?;

    Ok(rows
        .into_iter()
        .map(|(id, manifest_url)| Candidate { id, manifest_url })
        .collect())
}

/// Errors that can short-circuit a single candidate without poisoning
/// the rest of the sweep.
#[derive(Debug, thiserror::Error)]
enum ProcessError {
    #[error("http fetch failed: {0}")]
    Http(#[from] reqwest::Error),
    #[error("update failed: {0}")]
    Sql(#[from] sqlx::Error),
}

/// Fetch the manifest, extract the text, write it back. An empty
/// extract is intentionally written as `''` (not NULL) so the row
/// drops out of the candidate set and the sweep stops retrying.
async fn process_one(
    pool: &PgPool,
    http: &reqwest::Client,
    cand: &Candidate,
) -> Result<(), ProcessError> {
    let resp = http
        .get(&cand.manifest_url)
        .send()
        .await?
        .error_for_status()?;
    let body = resp.text().await?;
    let extracted = figma_converter::extract_text_from_manifest(&body);
    update_text_content(pool, cand.id, &extracted).await?;
    Ok(())
}

/// Write the extracted text into `documents.text_content`.
///
/// Always writes the string we got back from
/// `extract_text_from_manifest` — including the empty string. That
/// guarantees idempotence: once a row has been processed it won't be
/// re-selected (the WHERE on `text_content IS NULL` no longer
/// matches), so a manifest with no text layers doesn't churn forever.
/// Runtime `sqlx::query` (not the macro) so we don't need a prepared
/// cache entry for the statement.
async fn update_text_content(pool: &PgPool, doc_id: Uuid, text: &str) -> Result<(), sqlx::Error> {
    sqlx::query(
        r#"
        UPDATE documents
           SET text_content = $2
         WHERE id = $1
        "#,
    )
    .bind(doc_id)
    .bind(text)
    .execute(pool)
    .await?;
    Ok(())
}
