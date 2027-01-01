//! Canonical thumbnail job path.
//!
//! This separate job kind shares the revision-aware scene renderer used by
//! `ExportFormat::Thumbnail`, while honoring caller-selected dimensions and an
//! optional custom-thumbnail frame.

use std::time::Duration;

use figma_domain::jobs::payload::ThumbnailInput;
use figma_domain::jobs::result::{StoredArtifact, ThumbnailResult};
use figma_storage::s3;

use crate::{Converter, ConverterError, JobContext};

const PRESIGN_EXPIRY: Duration = Duration::from_secs(3600);

impl Converter {
    pub async fn generate_thumbnail(
        &self,
        ctx: JobContext,
        input: &ThumbnailInput,
    ) -> Result<ThumbnailResult, ConverterError> {
        let prepared = self
            .prepare_thumbnail_artifact(
                &ctx,
                &input.page_id,
                input.width,
                input.height,
                input.revision,
                input.node_id.as_deref(),
                input.fit,
            )
            .await?;
        let key = thumbnail_object_key(
            &ctx,
            &input.page_id,
            prepared.source_revision,
            input.width,
            input.height,
        );
        let bucket = self.s3_config.bucket_exports.clone();
        let bytes_len = prepared.bytes.len() as u64;
        s3::put_object(&self.s3, &bucket, &key, prepared.bytes)
            .await
            .map_err(|error| ConverterError::Storage(error.to_string()))?;
        let download_url = match s3::presign_get_url(&self.s3, &bucket, &key, PRESIGN_EXPIRY).await
        {
            Ok(url) => Some(url),
            Err(error) => {
                tracing::warn!(
                    job_id = %ctx.job_id,
                    bucket = %bucket,
                    key = %key,
                    error = %error,
                    "thumbnail presign failed; returning the stable storage tuple",
                );
                None
            }
        };
        Ok(ThumbnailResult {
            artifact: StoredArtifact {
                bucket,
                object_key: key,
                bytes: bytes_len,
                content_type: prepared.content_type,
            },
            page_id: input.page_id.clone(),
            width: input.width,
            height: input.height,
            source_revision: prepared.source_revision,
            scene_digest: prepared.scene_digest,
            download_url,
        })
    }
}

fn thumbnail_object_key(
    ctx: &JobContext,
    page_id: &str,
    revision: i64,
    width: u32,
    height: u32,
) -> String {
    format!(
        "thumbnails/{doc}/{page}/{job}-r{revision}-{width}x{height}.png",
        doc = ctx.document_id,
        page = safe_component(page_id),
        job = ctx.job_id,
    )
}

fn safe_component(value: &str) -> String {
    let value: String = value
        .chars()
        .map(|character| {
            if character.is_ascii_alphanumeric() || matches!(character, '-' | '_' | '.') {
                character
            } else {
                '_'
            }
        })
        .collect();
    if value.is_empty() {
        "page".to_owned()
    } else {
        value
    }
}

#[cfg(test)]
mod tests {
    use uuid::Uuid;

    use super::*;

    #[test]
    fn thumbnail_key_is_png_revision_and_size_aware() {
        let ctx = JobContext {
            job_id: Uuid::nil(),
            workspace_id: Uuid::nil(),
            document_id: Uuid::nil(),
        };
        let key = thumbnail_object_key(&ctx, "page/1", 9, 1920, 1080);
        assert!(key.ends_with("-r9-1920x1080.png"));
        assert!(key.contains("page_1"));
    }
}
