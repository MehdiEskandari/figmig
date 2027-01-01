//! Import an external blob into a document page.
//!
//! M7.2 implements the `YrsBinary` source format — bytes produced
//! by `export_document(YrsBinary)`, suitable for backup/restore or
//! workspace migration. The blob is fetched from S3, validated as a
//! Yrs v2 update, and applied via `DocStore::append_update`.
//!
//! Idempotency: `DocStore::append_update` already keys on
//! `(document_id, client_id, client_seq)` — we pass the `job_id`-
//! derived `(client_id, client_seq)` so retries return the original
//! `batch_seq` without writing a second row.

use figma_crdt::DocStore;
use figma_domain::jobs::payload::{ImportFormat, ImportInput};
use figma_domain::jobs::result::ImportResult;
use figma_storage::s3;
use yrs::updates::decoder::Decode;
use yrs::Update;

use crate::{Converter, ConverterError, JobContext};

fn validate_yrs_v2(bytes: &[u8]) -> Result<(), ConverterError> {
    let _ = Update::decode_v2(bytes)
        .map_err(|e| ConverterError::Yrs(format!("decode v2 update: {e}")))?;
    Ok(())
}

impl Converter {
    pub async fn import_document(
        &self,
        ctx: JobContext,
        input: &ImportInput,
    ) -> Result<ImportResult, ConverterError> {
        if input.source_format != ImportFormat::YrsBinary {
            return Err(ConverterError::BadInput(format!(
                "import format {:?} not implemented in M7.2; only YrsBinary is supported",
                input.source_format
            )));
        }
        let bucket = input
            .source_bucket
            .clone()
            .unwrap_or_else(|| self.s3_config.bucket_imports.clone());
        let bytes = s3::get_object(&self.s3, &bucket, &input.source_object_key)
            .await
            .map_err(|e| ConverterError::Storage(e.to_string()))?;

        // Validate before touching durable storage — a malformed
        // payload becomes BadInput (permanent failure). Decode runs
        // in a sync helper so the non-`Send` `yrs::Update` value
        // never lives across an `await` in this future.
        validate_yrs_v2(&bytes)?;

        // Idempotency keys derived from job_id. The DocStore
        // looks up `(document_id, client_id, client_seq)` and
        // returns the original batch_seq on retry. We use the
        // lower 63 bits of the job_id for client_id (positive
        // i64) and a stable client_seq of 1 — one import per
        // job, so the pair is unique per job_id.
        let client_id = job_id_to_client_id(ctx.job_id);
        let res = self
            .store
            .append_update(
                ctx.workspace_id,
                ctx.document_id,
                &input.page_id,
                client_id,
                1,
                &bytes,
            )
            .await
            .map_err(|e| match e {
                figma_crdt::DocStoreError::Yrs(s) => ConverterError::Yrs(s),
                other => ConverterError::Storage(other.to_string()),
            })?;
        Ok(ImportResult {
            page_id: input.page_id.clone(),
            applied_bytes: bytes.len() as u64,
            batch_seq: res.batch_seq,
        })
    }
}

/// Stable mapping `job_id -> positive i64` for the DocStore
/// idempotency triple. We fold the 128-bit UUID into 63 bits so the
/// result is a non-negative i64 (Postgres BIGINT).
fn job_id_to_client_id(job_id: uuid::Uuid) -> i64 {
    let (hi, lo) = job_id.as_u64_pair();
    let folded = hi ^ lo;
    // Mask out the high bit to keep it non-negative.
    (folded & ((1u64 << 63) - 1)) as i64
}

#[cfg(test)]
mod tests {
    use super::*;
    use uuid::Uuid;

    #[test]
    fn job_id_to_client_id_is_deterministic_and_nonnegative() {
        let id = Uuid::parse_str("01923456-789a-bcde-f012-3456789abcde").unwrap();
        let a = job_id_to_client_id(id);
        let b = job_id_to_client_id(id);
        assert_eq!(a, b);
        assert!(a >= 0);
    }

    #[test]
    fn distinct_job_ids_usually_map_to_distinct_client_ids() {
        let mut seen = std::collections::HashSet::new();
        for _ in 0..1024 {
            assert!(seen.insert(job_id_to_client_id(Uuid::new_v4())));
        }
    }
}
