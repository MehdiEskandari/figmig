//! Thin orchestration layer between the dispatcher and the
//! [`figma_converter::Converter`]. Each handler:
//!
//! 1. Validates the envelope (kind + presence of `document_id`).
//! 2. Deserializes `env.payload` into the typed input the converter
//!    expects.
//! 3. Calls the matching `Converter` method.
//! 4. Maps `Ok(typed_result)` → `HandlerOutcome::Done { result }`
//!    and `Err(ConverterError)` → `Retry` (transient) or `Failed`
//!    (permanent) based on `ConverterError::is_transient()`.
//!
//! No business logic lives here — that's all in figma-converter so
//! it can be unit-tested + reused (CLI tools, batch jobs).

use std::sync::Arc;

use async_trait::async_trait;
use figma_converter::{Converter, ConverterError, JobContext};
use figma_domain::jobs::{
    payload::{ConvertInput, ExportInput, ImportInput, ThumbnailInput},
    JobEnvelope, JobKind,
};
use serde::de::DeserializeOwned;
use serde::Serialize;

use crate::auto_thumbnail::AutoThumbnail;
use crate::{Handler, HandlerOutcome};

/// Common scaffolding shared by every handler. Pulled out so each
/// handler is one tiny `handle` method that picks the right
/// converter call.
struct Orchestrator;

impl Orchestrator {
    fn job_context(env: &JobEnvelope, kind: JobKind) -> Result<JobContext, HandlerOutcome> {
        if env.kind != kind {
            return Err(HandlerOutcome::Failed {
                error: format!(
                    "handler for {:?} received envelope of kind {:?}",
                    kind, env.kind
                ),
            });
        }
        let Some(document_id) = env.document_id else {
            return Err(HandlerOutcome::Failed {
                error: format!("{kind:?} job requires document_id"),
            });
        };
        Ok(JobContext {
            job_id: env.id,
            workspace_id: env.workspace_id,
            document_id,
        })
    }

    fn parse_payload<T: DeserializeOwned>(env: &JobEnvelope) -> Result<T, HandlerOutcome> {
        serde_json::from_value::<T>(env.payload.clone()).map_err(|e| HandlerOutcome::Failed {
            error: format!("decode payload: {e}"),
        })
    }

    fn outcome_from<T: Serialize>(res: Result<T, ConverterError>) -> HandlerOutcome {
        match res {
            Ok(value) => match serde_json::to_value(value) {
                Ok(json) => HandlerOutcome::Done { result: Some(json) },
                Err(e) => HandlerOutcome::Failed {
                    error: format!("serialize result: {e}"),
                },
            },
            Err(err) if err.is_transient() => HandlerOutcome::Retry {
                reason: err.to_string(),
            },
            Err(err) => HandlerOutcome::Failed {
                error: err.to_string(),
            },
        }
    }
}

pub struct ExportHandler {
    converter: Arc<Converter>,
    /// Optional auto-thumbnail side-effect carrier. When set, the
    /// handler stamps `documents.thumbnail_url` after a successful
    /// `Export(Thumbnail)` job. Tests instantiate without it; the
    /// production wiring in `main.rs` always provides one.
    auto_thumbnail: Option<AutoThumbnail>,
}
impl ExportHandler {
    pub fn new(converter: Arc<Converter>) -> Self {
        Self {
            converter,
            auto_thumbnail: None,
        }
    }

    /// Builder hook for `main.rs` to attach the auto-thumbnail
    /// completion writer. Returns `self` so registry construction
    /// stays a one-liner.
    #[must_use]
    pub fn with_auto_thumbnail(mut self, hooks: AutoThumbnail) -> Self {
        self.auto_thumbnail = Some(hooks);
        self
    }
}
#[async_trait]
impl Handler for ExportHandler {
    async fn handle(&self, env: &JobEnvelope) -> HandlerOutcome {
        let ctx = match Orchestrator::job_context(env, JobKind::Export) {
            Ok(c) => c,
            Err(o) => return o,
        };
        let input: ExportInput = match Orchestrator::parse_payload(env) {
            Ok(p) => p,
            Err(o) => return o,
        };
        let outcome = Orchestrator::outcome_from(self.converter.export_document(ctx, &input).await);
        // Auto-thumbnail side-effect: only on Done + only when the
        // original payload requested `Thumbnail`. The helper itself
        // re-checks the format from the JSON payload so this stays
        // a single source of truth for the predicate.
        if let (HandlerOutcome::Done { result: Some(res) }, Some(hooks)) =
            (&outcome, self.auto_thumbnail.as_ref())
        {
            hooks
                .record_export_completion(ctx.document_id, &env.payload, res)
                .await;
        }
        outcome
    }
}

pub struct ImportHandler {
    converter: Arc<Converter>,
    /// Optional auto-thumbnail trigger. When set, a successful
    /// import enqueues a follow-up `Export(Thumbnail)` job for the
    /// same page (subject to the Redis throttle inside the helper).
    auto_thumbnail: Option<AutoThumbnail>,
}
impl ImportHandler {
    pub fn new(converter: Arc<Converter>) -> Self {
        Self {
            converter,
            auto_thumbnail: None,
        }
    }

    /// Builder hook for `main.rs` to wire the post-import enqueue.
    #[must_use]
    pub fn with_auto_thumbnail(mut self, hooks: AutoThumbnail) -> Self {
        self.auto_thumbnail = Some(hooks);
        self
    }
}
#[async_trait]
impl Handler for ImportHandler {
    async fn handle(&self, env: &JobEnvelope) -> HandlerOutcome {
        let ctx = match Orchestrator::job_context(env, JobKind::Import) {
            Ok(c) => c,
            Err(o) => return o,
        };
        let input: ImportInput = match Orchestrator::parse_payload(env) {
            Ok(p) => p,
            Err(o) => return o,
        };
        let outcome = Orchestrator::outcome_from(self.converter.import_document(ctx, &input).await);
        // Only enqueue the follow-up thumbnail on a clean Done.
        // Retry / Failed paths skip it — the next import attempt
        // re-evaluates the throttle. Best-effort throughout, so a
        // failure here never demotes the import outcome.
        if let (HandlerOutcome::Done { .. }, Some(hooks)) = (&outcome, self.auto_thumbnail.as_ref())
        {
            hooks
                .enqueue_after_import(ctx.workspace_id, ctx.document_id, &input.page_id)
                .await;
        }
        outcome
    }
}

pub struct ConvertHandler {
    converter: Arc<Converter>,
}
impl ConvertHandler {
    pub fn new(converter: Arc<Converter>) -> Self {
        Self { converter }
    }
}
#[async_trait]
impl Handler for ConvertHandler {
    async fn handle(&self, env: &JobEnvelope) -> HandlerOutcome {
        let ctx = match Orchestrator::job_context(env, JobKind::Convert) {
            Ok(c) => c,
            Err(o) => return o,
        };
        let input: ConvertInput = match Orchestrator::parse_payload(env) {
            Ok(p) => p,
            Err(o) => return o,
        };
        Orchestrator::outcome_from(self.converter.convert_document(ctx, &input).await)
    }
}

pub struct ThumbnailHandler {
    converter: Arc<Converter>,
    auto_thumbnail: Option<AutoThumbnail>,
}
impl ThumbnailHandler {
    pub fn new(converter: Arc<Converter>) -> Self {
        Self {
            converter,
            auto_thumbnail: None,
        }
    }

    #[must_use]
    pub fn with_auto_thumbnail(mut self, hooks: AutoThumbnail) -> Self {
        self.auto_thumbnail = Some(hooks);
        self
    }
}
#[async_trait]
impl Handler for ThumbnailHandler {
    async fn handle(&self, env: &JobEnvelope) -> HandlerOutcome {
        let ctx = match Orchestrator::job_context(env, JobKind::Thumbnail) {
            Ok(c) => c,
            Err(o) => return o,
        };
        let input: ThumbnailInput = match Orchestrator::parse_payload(env) {
            Ok(p) => p,
            Err(o) => return o,
        };
        let outcome =
            Orchestrator::outcome_from(self.converter.generate_thumbnail(ctx, &input).await);
        if let (HandlerOutcome::Done { result: Some(res) }, Some(hooks)) =
            (&outcome, self.auto_thumbnail.as_ref())
        {
            hooks
                .record_thumbnail_completion(ctx.document_id, res)
                .await;
        }
        outcome
    }
}

/// Convenience: build a `HandlerRegistry` wired to a shared
/// [`Converter`] with all four kinds enabled. Used by the binary
/// `main.rs` and by integration tests.
///
/// This shape stays back-compat with M7.x callers that don't need
/// the auto-thumbnail side-effects (e.g. `figma-api`'s integration
/// test). Production wiring should call
/// [`register_all_with_thumbnail`] instead so import success
/// chains a follow-up thumbnail job and export success stamps
/// `documents.thumbnail_url`.
pub fn register_all(
    registry: &mut crate::HandlerRegistry,
    converter: Arc<Converter>,
) -> &mut crate::HandlerRegistry {
    register_all_with_thumbnail(registry, converter, None)
}

/// Same as [`register_all`] but threads an optional
/// [`AutoThumbnail`] carrier into the Import, Export, and Thumbnail handlers.
/// `None` is equivalent to the plain `register_all`.
pub fn register_all_with_thumbnail(
    registry: &mut crate::HandlerRegistry,
    converter: Arc<Converter>,
    auto_thumbnail: Option<AutoThumbnail>,
) -> &mut crate::HandlerRegistry {
    let export = match auto_thumbnail.clone() {
        Some(hooks) => ExportHandler::new(converter.clone()).with_auto_thumbnail(hooks),
        None => ExportHandler::new(converter.clone()),
    };
    let import = match auto_thumbnail.clone() {
        Some(hooks) => ImportHandler::new(converter.clone()).with_auto_thumbnail(hooks),
        None => ImportHandler::new(converter.clone()),
    };
    let thumbnail = match auto_thumbnail {
        Some(hooks) => ThumbnailHandler::new(converter.clone()).with_auto_thumbnail(hooks),
        None => ThumbnailHandler::new(converter.clone()),
    };
    registry
        .register(JobKind::Export, Arc::new(export))
        .register(JobKind::Import, Arc::new(import))
        .register(
            JobKind::Convert,
            Arc::new(ConvertHandler::new(converter.clone())),
        )
        .register(JobKind::Thumbnail, Arc::new(thumbnail));
    registry
}
