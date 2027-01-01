//! Schema-version bump for a document.
//!
//! M7.2's "convert" is the simplest non-trivial job: it touches
//! `documents.schema_version` to record that the doc is now expected
//! to be interpreted under a newer schema. The actual content
//! migration (if any) is deferred — this hook exists so the
//! end-to-end job pipeline has a kind that doesn't write to S3.
//!
//! Idempotency: the UPDATE is conditional on `schema_version <
//! target`. Re-running with the same target returns `noop = true`.

use figma_domain::jobs::payload::ConvertInput;
use figma_domain::jobs::result::ConvertResult;

use crate::{Converter, ConverterError, JobContext};

impl Converter {
    pub async fn convert_document(
        &self,
        ctx: JobContext,
        input: &ConvertInput,
    ) -> Result<ConvertResult, ConverterError> {
        if input.target_schema_version < 1 {
            return Err(ConverterError::BadInput(format!(
                "target_schema_version must be >= 1 (got {})",
                input.target_schema_version
            )));
        }
        let row = sqlx::query!(
            r#"SELECT schema_version FROM documents WHERE id = $1 AND deleted_at IS NULL"#,
            ctx.document_id
        )
        .fetch_optional(&self.pg)
        .await
        .map_err(|e| ConverterError::Storage(e.to_string()))?;
        let Some(row) = row else {
            return Err(ConverterError::BadInput(format!(
                "document {} not found or deleted (convert_document)",
                ctx.document_id
            )));
        };
        let from = row.schema_version;
        if from >= input.target_schema_version {
            return Ok(ConvertResult {
                from_schema_version: from,
                to_schema_version: from,
                noop: true,
            });
        }
        sqlx::query!(
            r#"
            UPDATE documents
            SET schema_version = $2, updated_at = now()
            WHERE id = $1 AND deleted_at IS NULL AND schema_version < $2
            "#,
            ctx.document_id,
            input.target_schema_version,
        )
        .execute(&self.pg)
        .await
        .map_err(|e| ConverterError::Storage(e.to_string()))?;
        Ok(ConvertResult {
            from_schema_version: from,
            to_schema_version: input.target_schema_version,
            noop: false,
        })
    }
}
