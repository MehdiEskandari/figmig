//! Run one provider-backed comment-email pass for a single document.
//!
//! This is intentionally document-scoped so qualification cannot dispatch
//! unrelated due batches. Provider configuration is read from the ordinary
//! transactional-email environment.

use std::str::FromStr;

use anyhow::{anyhow, Context};
use figma_api::comment_email::{process_once, CommentEmailConfig};
use figma_storage::{pg, PgConfig};
use uuid::Uuid;

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    let document_id = std::env::args()
        .nth(1)
        .context("usage: process_comment_email_once <document-uuid>")
        .and_then(|raw| Uuid::from_str(&raw).context("document id must be a UUID"))?;
    let pool = pg::connect(&PgConfig::from_env()?).await?;
    let mut config = CommentEmailConfig::from_env()?;
    config.document_filter = Some(document_id);
    let stats = process_once(&pool, &config).await?;
    if stats.batches_sent == 0 {
        return Err(anyhow!(
            "document-scoped pass sent no batches; confirm the grouping window is closed and the recipient remains eligible"
        ));
    }
    println!(
        "comment email qualification pass completed: sent={}, retried={}, cancelled={}",
        stats.batches_sent, stats.batches_retried, stats.batches_cancelled
    );
    Ok(())
}
