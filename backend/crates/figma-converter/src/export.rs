//! Revision-aware canonical export pipeline.
//!
//! Static artifacts are all derived from the same projected scene:
//! immutable converter manifest + Yjs `nodes/pages/meta` deltas at one pinned
//! durable revision. SVG is the shared visual representation; PNG and PDF
//! consume that exact SVG through `figma-render`.

use std::collections::{BTreeMap, BTreeSet};
use std::time::Duration;

use base64::Engine as _;
use figma_crdt::LoadedSubdoc;
use figma_domain::jobs::payload::{ExportFormat, ExportInput, ThumbnailFit};
use figma_domain::jobs::result::{ExportResult, StoredArtifact};
use figma_domain::manifest::{manifest_exceeds_size_limit, MAX_MANIFEST_BYTES};
use figma_render::{
    render_pdf, render_png, CanonicalDocument, FitMode, FontFaceRequest, PageRenderOptions,
    RenderAssets, RenderError, SceneBounds,
};
use figma_storage::s3;
use serde_json::Value;
use sha2::{Digest, Sha256};
use uuid::Uuid;
use yrs::{merge_updates_v2, ReadTxn, StateVector, Transact};

use crate::{Converter, ConverterError, JobContext};

const PRESIGN_EXPIRY: Duration = Duration::from_secs(3600);
const MAX_REMOTE_ASSET_BYTES: usize = 128 * 1024 * 1024;
const DEFAULT_THUMBNAIL_SIZE: (u32, u32) = (1920, 1080);
// The current browser client keeps one document-wide delta Y.Doc while the
// manifest retains the real Figma page ids. Keep that storage id separate
// from the logical page selected for rendering. Future clients may add true
// per-page subdocs; those are layered after this shared stream.
const SHARED_DOCUMENT_SUBDOC_ID: &str = "page-1";

#[derive(Debug, Clone)]
struct DocumentExportSource {
    name: String,
    manifest_url: Option<String>,
    owner_user_id: Uuid,
    created_at: chrono::DateTime<chrono::Utc>,
    schema_version: i32,
    head_revision: i64,
}

#[derive(Debug)]
struct AssetFile {
    path: String,
    source_url: String,
    content_type: String,
    bytes: Vec<u8>,
}

#[derive(Debug, Default)]
struct FetchedAssets {
    render: RenderAssets,
    files: Vec<AssetFile>,
}

#[derive(Debug, Clone)]
struct FontSource {
    block: String,
    url: String,
    family: String,
    weight: u16,
    italic: bool,
}

pub(crate) struct PreparedArtifact {
    pub bytes: Vec<u8>,
    pub content_type: String,
    pub source_revision: i64,
    pub scene_digest: Option<String>,
}

impl Converter {
    pub async fn export_document(
        &self,
        ctx: JobContext,
        input: &ExportInput,
    ) -> Result<ExportResult, ConverterError> {
        let prepared = self.prepare_export(&ctx, input).await?;
        let key = export_object_key(&ctx, &input.page_id, input.format, prepared.source_revision);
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
                    "presign failed; returning the stable storage tuple",
                );
                None
            }
        };

        Ok(ExportResult {
            artifact: StoredArtifact {
                bucket,
                object_key: key,
                bytes: bytes_len,
                content_type: prepared.content_type,
            },
            format: input.format,
            page_id: input.page_id.clone(),
            source_revision: prepared.source_revision,
            scene_digest: prepared.scene_digest,
            download_url,
        })
    }

    pub(crate) async fn prepare_thumbnail_artifact(
        &self,
        ctx: &JobContext,
        page_id: &str,
        width: u32,
        height: u32,
        requested_revision: Option<i64>,
        node_id: Option<&str>,
        fit: ThumbnailFit,
    ) -> Result<PreparedArtifact, ConverterError> {
        if width == 0 || height == 0 {
            return Err(ConverterError::BadInput(format!(
                "thumbnail width and height must be > 0 (got {width}x{height})"
            )));
        }
        let source = self.lookup_export_source(ctx.document_id).await?;
        let revision = self
            .resolve_pinned_revision(ctx, requested_revision, source.head_revision)
            .await?;
        let manifest = self.fetch_manifest(source.manifest_url.as_deref()).await?;
        let (canonical, _) = self.project_page(ctx, page_id, revision, manifest).await?;
        let mut options = PageRenderOptions::new(page_id);
        options.target_size = Some((width, height));
        options.fit = match fit {
            ThumbnailFit::Cover => FitMode::Cover,
            ThumbnailFit::Contain => FitMode::Contain,
        };
        options.include_background = true;
        if let Some(node_id) = node_id.filter(|value| !value.trim().is_empty()) {
            options.node_ids = vec![node_id.to_owned()];
        }
        let assets = self.fetch_render_assets(&canonical, &options).await?;
        let rendered = canonical
            .render_svg(&options, &assets.render)
            .map_err(map_render_error)?;
        let png = render_png(&rendered, &assets.render).map_err(map_render_error)?;
        Ok(PreparedArtifact {
            bytes: png,
            content_type: ExportFormat::Thumbnail.content_type().to_owned(),
            source_revision: revision,
            scene_digest: Some(rendered.scene_digest),
        })
    }

    async fn prepare_export(
        &self,
        ctx: &JobContext,
        input: &ExportInput,
    ) -> Result<PreparedArtifact, ConverterError> {
        let source = self.lookup_export_source(ctx.document_id).await?;
        let revision = self
            .resolve_pinned_revision(ctx, input.revision, source.head_revision)
            .await?;

        if input.format == ExportFormat::Bundle {
            return self.prepare_bundle(ctx, input, &source, revision).await;
        }

        let manifest = self.fetch_manifest(source.manifest_url.as_deref()).await?;
        let (canonical, yrs_bytes) = self
            .project_page(ctx, &input.page_id, revision, manifest)
            .await?;

        if input.format == ExportFormat::YrsBinary {
            return Ok(PreparedArtifact {
                scene_digest: Some(sha256_bytes(&yrs_bytes)),
                bytes: yrs_bytes,
                content_type: input.format.content_type().to_owned(),
                source_revision: revision,
            });
        }
        if input.format == ExportFormat::Json {
            let bytes = canonical.to_json_bytes().map_err(map_render_error)?;
            return Ok(PreparedArtifact {
                scene_digest: Some(sha256_bytes(&bytes)),
                bytes,
                content_type: input.format.content_type().to_owned(),
                source_revision: revision,
            });
        }

        let mut options = export_render_options(input)?;
        if input.format == ExportFormat::Thumbnail {
            options.target_size = Some(DEFAULT_THUMBNAIL_SIZE);
            options.fit = FitMode::Cover;
            options.include_background = true;
        }
        let assets = self.fetch_render_assets(&canonical, &options).await?;
        let rendered = canonical
            .render_svg(&options, &assets.render)
            .map_err(map_render_error)?;
        let scene_digest = Some(rendered.scene_digest.clone());
        let bytes = match input.format {
            ExportFormat::Svg => rendered.svg.into_bytes(),
            ExportFormat::Png | ExportFormat::Thumbnail => {
                render_png(&rendered, &assets.render).map_err(map_render_error)?
            }
            ExportFormat::Pdf => render_pdf(&rendered, &assets.render).map_err(map_render_error)?,
            ExportFormat::YrsBinary | ExportFormat::Json | ExportFormat::Bundle => {
                unreachable!("handled above")
            }
        };
        Ok(PreparedArtifact {
            bytes,
            content_type: input.format.content_type().to_owned(),
            source_revision: revision,
            scene_digest,
        })
    }

    async fn prepare_bundle(
        &self,
        ctx: &JobContext,
        input: &ExportInput,
        source: &DocumentExportSource,
        revision: i64,
    ) -> Result<PreparedArtifact, ConverterError> {
        let baseline = self.fetch_manifest(source.manifest_url.as_deref()).await?;
        let available_subdocs = self.document_subdoc_ids(ctx.document_id).await?;
        let subdoc_ids = ordered_document_subdoc_ids(&available_subdocs, &input.page_id);
        if subdoc_ids.is_empty() {
            return Err(ConverterError::BadInput(
                "bundle export found no document pages or revision subdocs".to_owned(),
            ));
        }

        let mut manifest = baseline;
        let mut snapshots = BTreeMap::<String, Vec<u8>>::new();
        let mut canonical = None;
        for subdoc_id in &subdoc_ids {
            let loaded = self
                .store
                .load_subdoc_at(ctx.workspace_id, ctx.document_id, subdoc_id, revision)
                .await
                .map_err(|error| ConverterError::Storage(error.to_string()))?;
            let state = encode_full_state(&loaded);
            let projected = CanonicalDocument::project(manifest.take(), &loaded.doc, revision)
                .map_err(map_render_error)?;
            manifest = Some(projected.manifest().clone());
            canonical = Some(projected);
            snapshots.insert(subdoc_id.clone(), state);
        }
        let canonical = canonical.ok_or_else(|| {
            ConverterError::Internal("bundle canonical projection was empty".to_owned())
        })?;

        // Visual pages come from the projected canonical manifest. Storage
        // subdoc ids are revision plumbing and must never become fake pages in
        // export.json or image/font traversal.
        let mut page_ids = page_ids_from_manifest(Some(canonical.manifest()));
        if page_ids.is_empty() && !input.page_id.trim().is_empty() {
            page_ids.push(input.page_id.clone());
        }
        if page_ids.is_empty() {
            return Err(ConverterError::BadInput(
                "bundle export found no canonical document pages".to_owned(),
            ));
        }

        let preview_page = if page_ids.contains(&input.page_id) {
            input.page_id.clone()
        } else {
            page_ids[0].clone()
        };
        let mut preview_options = PageRenderOptions::new(&preview_page);
        preview_options.target_size = Some((512, 512));
        preview_options.fit = FitMode::Contain;
        preview_options.include_background = true;

        let all_image_urls = collect_all_image_urls(&canonical, &page_ids)?;
        let assets = self
            .fetch_assets(&canonical, all_image_urls, None, true)
            .await?;
        let preview = canonical
            .render_svg(&preview_options, &assets.render)
            .map_err(map_render_error)?;
        let preview_png = render_png(&preview, &assets.render).map_err(map_render_error)?;

        let manifest_bytes = canonical.to_json_bytes().map_err(map_render_error)?;
        let scene_digest = sha256_bytes(&manifest_bytes);
        let export_meta = serde_json::json!({
            "schema_version": 1,
            "document_id": ctx.document_id,
            "job_id": ctx.job_id,
            "name": source.name,
            "owner_user_id": source.owner_user_id,
            "created_at": source.created_at,
            "document_schema_version": source.schema_version,
            "source_revision": revision,
            "scene_digest": scene_digest,
            "preview_page_id": preview_page,
            "pages": page_ids,
            "revision_subdocs": subdoc_ids,
            "suffix": input.suffix,
        });
        let export_meta = serde_json::to_vec_pretty(&export_meta)
            .map_err(|error| ConverterError::Internal(error.to_string()))?;

        let mut entries = vec![
            ("manifest.json".to_owned(), manifest_bytes),
            ("export.json".to_owned(), export_meta),
            ("preview.svg".to_owned(), preview.svg.into_bytes()),
            ("preview.png".to_owned(), preview_png),
        ];
        for (page_id, bytes) in snapshots {
            entries.push((
                format!("pages/{}/snapshot.yrs", safe_component(&page_id)),
                bytes,
            ));
        }
        let asset_index: Vec<Value> = assets
            .files
            .iter()
            .map(|file| {
                serde_json::json!({
                    "path": file.path,
                    "source_url": file.source_url,
                    "content_type": file.content_type,
                    "bytes": file.bytes.len(),
                })
            })
            .collect();
        entries.push((
            "assets.json".to_owned(),
            serde_json::to_vec_pretty(&asset_index)
                .map_err(|error| ConverterError::Internal(error.to_string()))?,
        ));
        for file in assets.files {
            entries.push((file.path, file.bytes));
        }
        entries.push((
            "README.txt".to_owned(),
            format!(
                "Figmig document bundle.\nDocument: {}\nRevision: {}\nScene digest: {}\n",
                ctx.document_id, revision, scene_digest
            )
            .into_bytes(),
        ));
        entries.sort_by(|left, right| left.0.cmp(&right.0));
        Ok(PreparedArtifact {
            bytes: write_stored_zip(&entries),
            content_type: ExportFormat::Bundle.content_type().to_owned(),
            source_revision: revision,
            scene_digest: Some(scene_digest),
        })
    }

    async fn project_page(
        &self,
        ctx: &JobContext,
        page_id: &str,
        revision: i64,
        manifest: Option<Value>,
    ) -> Result<(CanonicalDocument, Vec<u8>), ConverterError> {
        let available_subdocs = self.document_subdoc_ids(ctx.document_id).await?;
        let subdoc_ids = revision_subdoc_ids_for_page(&available_subdocs, page_id);
        let mut projected_manifest = manifest;
        let mut canonical = None;
        let mut states = Vec::with_capacity(subdoc_ids.len());
        for subdoc_id in subdoc_ids {
            let loaded = self
                .store
                .load_subdoc_at(ctx.workspace_id, ctx.document_id, &subdoc_id, revision)
                .await
                .map_err(|error| ConverterError::Storage(error.to_string()))?;
            states.push(encode_full_state(&loaded));
            let projected =
                CanonicalDocument::project(projected_manifest.take(), &loaded.doc, revision)
                    .map_err(map_render_error)?;
            projected_manifest = Some(projected.manifest().clone());
            canonical = Some(projected);
        }
        let canonical = canonical.ok_or_else(|| {
            ConverterError::Internal("canonical page projection was empty".to_owned())
        })?;
        let state = match states.as_slice() {
            [state] => state.clone(),
            states => merge_updates_v2(states.iter())
                .map_err(|error| ConverterError::Storage(error.to_string()))?,
        };
        Ok((canonical, state))
    }

    async fn lookup_export_source(
        &self,
        document_id: Uuid,
    ) -> Result<DocumentExportSource, ConverterError> {
        let row: Option<(
            String,
            Option<String>,
            Uuid,
            chrono::DateTime<chrono::Utc>,
            i32,
            i64,
            i64,
        )> = sqlx::query_as(
            r#"SELECT name, manifest_url, owner_user_id, created_at,
                      schema_version, latest_update_seq, latest_snapshot_seq
               FROM documents
               WHERE id = $1 AND deleted_at IS NULL"#,
        )
        .bind(document_id)
        .fetch_optional(&self.pg)
        .await
        .map_err(|error| ConverterError::Storage(error.to_string()))?;
        let Some((name, manifest_url, owner_user_id, created_at, schema_version, update, snapshot)) =
            row
        else {
            return Err(ConverterError::BadInput(format!(
                "document {document_id} not found or deleted"
            )));
        };
        Ok(DocumentExportSource {
            name,
            manifest_url,
            owner_user_id,
            created_at,
            schema_version,
            head_revision: update.max(snapshot),
        })
    }

    async fn resolve_pinned_revision(
        &self,
        ctx: &JobContext,
        requested: Option<i64>,
        head_revision: i64,
    ) -> Result<i64, ConverterError> {
        if let Some(revision) = requested {
            if revision < 0 || revision > head_revision {
                return Err(ConverterError::BadInput(format!(
                    "requested revision {revision} is outside 0..={head_revision}"
                )));
            }
        }
        let existing = self.job_pinned_revision(ctx.job_id).await?;
        if let (Some(requested), Some(existing)) = (requested, existing) {
            if requested != existing {
                return Err(ConverterError::BadInput(format!(
                    "job {} is already pinned to revision {existing}, not requested revision {requested}",
                    ctx.job_id
                )));
            }
        }
        if let Some(existing) = existing {
            return Ok(existing);
        }

        let chosen = requested.unwrap_or(head_revision);
        sqlx::query(
            r#"UPDATE job_executions
               SET result = COALESCE(result, '{}'::jsonb)
                            || jsonb_build_object('source_revision', $2)
               WHERE id = $1
                 AND (result IS NULL OR NOT (result ? 'source_revision'))"#,
        )
        .bind(ctx.job_id)
        .bind(chosen)
        .execute(&self.pg)
        .await
        .map_err(|error| ConverterError::Storage(error.to_string()))?;
        Ok(self
            .job_pinned_revision(ctx.job_id)
            .await?
            .unwrap_or(chosen))
    }

    async fn job_pinned_revision(&self, job_id: Uuid) -> Result<Option<i64>, ConverterError> {
        let result: Option<Value> = sqlx::query_scalar::<_, Option<Value>>(
            "SELECT result FROM job_executions WHERE id = $1",
        )
        .bind(job_id)
        .fetch_optional(&self.pg)
        .await
        .map_err(|error| ConverterError::Storage(error.to_string()))?
        .flatten();
        Ok(result
            .as_ref()
            .and_then(|value| value.get("source_revision"))
            .and_then(Value::as_i64))
    }

    async fn fetch_manifest(&self, url: Option<&str>) -> Result<Option<Value>, ConverterError> {
        let Some(url) = url.map(str::trim).filter(|value| !value.is_empty()) else {
            return Ok(None);
        };
        let response = reqwest::get(url)
            .await
            .map_err(|error| ConverterError::Storage(format!("fetch manifest {url}: {error}")))?;
        if !response.status().is_success() {
            return Err(ConverterError::Storage(format!(
                "fetch manifest {url}: HTTP {}",
                response.status()
            )));
        }
        let bytes = response
            .bytes()
            .await
            .map_err(|error| ConverterError::Storage(format!("read manifest {url}: {error}")))?;
        if manifest_exceeds_size_limit(bytes.len() as u64) {
            return Err(ConverterError::BadInput(format!(
                "manifest exceeds {} bytes",
                MAX_MANIFEST_BYTES
            )));
        }
        let manifest: Value = serde_json::from_slice(&bytes)
            .map_err(|error| ConverterError::BadInput(format!("parse manifest {url}: {error}")))?;
        figma_domain::manifest::validate_manifest_value(&manifest).map_err(|error| {
            ConverterError::BadInput(format!("invalid manifest {url}: {error}"))
        })?;
        Ok(Some(manifest))
    }

    async fn document_subdoc_ids(&self, document_id: Uuid) -> Result<Vec<String>, ConverterError> {
        sqlx::query_scalar(
            r#"SELECT DISTINCT page_id FROM (
                   SELECT page_id FROM document_updates WHERE document_id = $1
                   UNION
                   SELECT page_id FROM document_snapshots WHERE document_id = $1
               ) pages
               ORDER BY page_id"#,
        )
        .bind(document_id)
        .fetch_all(&self.pg)
        .await
        .map_err(|error| ConverterError::Storage(error.to_string()))
    }

    async fn fetch_render_assets(
        &self,
        canonical: &CanonicalDocument,
        options: &PageRenderOptions,
    ) -> Result<FetchedAssets, ConverterError> {
        let urls = canonical
            .used_image_urls(options)
            .map_err(map_render_error)?;
        let font_faces = canonical
            .used_font_faces(options)
            .map_err(map_render_error)?;
        self.fetch_assets(canonical, urls, Some(&font_faces), false)
            .await
    }

    async fn fetch_assets(
        &self,
        canonical: &CanonicalDocument,
        image_urls: Vec<(String, String)>,
        requested_fonts: Option<&[FontFaceRequest]>,
        include_all_files: bool,
    ) -> Result<FetchedAssets, ConverterError> {
        let mut fetched = FetchedAssets::default();
        let mut seen_urls = BTreeSet::new();
        for (image_ref, url) in image_urls {
            if let Some((content_type, bytes, data_uri)) = fetch_remote_asset(&url).await? {
                fetched
                    .render
                    .image_data_uris
                    .insert(image_ref.clone(), data_uri);
                if include_all_files && seen_urls.insert(url.clone()) {
                    fetched.files.push(AssetFile {
                        path: format!(
                            "assets/images/{}.{}",
                            safe_component(&image_ref),
                            extension_for_content_type(&content_type)
                        ),
                        source_url: url,
                        content_type,
                        bytes,
                    });
                }
            }
        }

        let original_css = canonical
            .manifest()
            .get("fontFaceCss")
            .and_then(Value::as_str)
            .unwrap_or_default();
        let all_font_sources = css_font_sources(original_css);
        let font_sources = requested_fonts.map_or(all_font_sources.clone(), |requests| {
            select_font_sources(&all_font_sources, requests)
        });
        let mut embedded_css = String::new();
        for source in font_sources {
            match fetch_remote_asset(&source.url).await {
                Ok(Some((content_type, bytes, data_uri))) => {
                    embedded_css.push_str(&source.block.replace(&source.url, &data_uri));
                    embedded_css.push('\n');
                    fetched.render.font_data.push(bytes.clone());
                    if include_all_files && seen_urls.insert(source.url.clone()) {
                        fetched.files.push(AssetFile {
                            path: format!(
                                "assets/fonts/{}-{}{}.{}",
                                safe_component(&source.family),
                                source.weight,
                                if source.italic { "-italic" } else { "" },
                                extension_for_content_type(&content_type)
                            ),
                            source_url: source.url,
                            content_type,
                            bytes,
                        });
                    }
                }
                Ok(None) => {}
                Err(error) => {
                    tracing::warn!(url = %source.url, error = %error, "font asset unavailable; using renderer fallback fonts");
                }
            }
        }
        fetched.render.font_face_css = embedded_css;
        Ok(fetched)
    }
}

fn export_render_options(input: &ExportInput) -> Result<PageRenderOptions, ConverterError> {
    let mut options = PageRenderOptions::new(&input.page_id);
    options.scale = input.scale.unwrap_or(1.0);
    options.node_ids.clone_from(&input.node_ids);
    options.include_background = input
        .include_background
        .unwrap_or(input.node_ids.is_empty());
    if let Some(bounds) = input.bounds {
        options.bounds = Some(
            SceneBounds::new(bounds.x, bounds.y, bounds.width, bounds.height)
                .map_err(map_render_error)?,
        );
    }
    Ok(options)
}

fn encode_full_state(loaded: &LoadedSubdoc) -> Vec<u8> {
    let transaction = loaded.doc.transact();
    transaction.encode_state_as_update_v2(&StateVector::default())
}

fn page_ids_from_manifest(manifest: Option<&Value>) -> Vec<String> {
    manifest
        .and_then(|value| value.get("pages"))
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|page| page.get("id").and_then(Value::as_str).map(str::to_owned))
        .collect()
}

fn revision_subdoc_ids_for_page(available: &[String], page_id: &str) -> Vec<String> {
    let mut selected = Vec::with_capacity(2);
    if available
        .iter()
        .any(|candidate| candidate == SHARED_DOCUMENT_SUBDOC_ID)
    {
        selected.push(SHARED_DOCUMENT_SUBDOC_ID.to_owned());
    }
    if page_id != SHARED_DOCUMENT_SUBDOC_ID
        && available.iter().any(|candidate| candidate == page_id)
    {
        selected.push(page_id.to_owned());
    }
    if selected.is_empty() && !page_id.trim().is_empty() {
        // Loading an absent subdoc is intentionally valid: the store returns
        // an empty Y.Doc, leaving the immutable manifest as the canonical
        // scene for never-edited imports.
        selected.push(page_id.to_owned());
    }
    selected
}

fn ordered_document_subdoc_ids(available: &[String], fallback: &str) -> Vec<String> {
    let mut unique = available
        .iter()
        .map(|value| value.trim())
        .filter(|value| !value.is_empty())
        .map(str::to_owned)
        .collect::<BTreeSet<_>>();
    let mut ordered = Vec::with_capacity(unique.len().max(1));
    if unique.remove(SHARED_DOCUMENT_SUBDOC_ID) {
        ordered.push(SHARED_DOCUMENT_SUBDOC_ID.to_owned());
    }
    ordered.extend(unique);
    if ordered.is_empty() && !fallback.trim().is_empty() {
        ordered.push(fallback.to_owned());
    }
    ordered
}

fn collect_all_image_urls(
    canonical: &CanonicalDocument,
    page_ids: &[String],
) -> Result<Vec<(String, String)>, ConverterError> {
    let mut urls = BTreeMap::new();
    for page_id in page_ids {
        let options = PageRenderOptions::new(page_id);
        for (image_ref, url) in canonical
            .used_image_urls(&options)
            .map_err(map_render_error)?
        {
            urls.insert(image_ref, url);
        }
    }
    Ok(urls.into_iter().collect())
}

async fn fetch_remote_asset(
    url: &str,
) -> Result<Option<(String, Vec<u8>, String)>, ConverterError> {
    if url.starts_with("data:") {
        return decode_data_uri(url).map(Some);
    }
    if !(url.starts_with("http://") || url.starts_with("https://")) {
        return Ok(None);
    }
    let response = reqwest::get(url)
        .await
        .map_err(|error| ConverterError::Storage(format!("fetch asset {url}: {error}")))?;
    if !response.status().is_success() {
        return Err(ConverterError::Storage(format!(
            "fetch asset {url}: HTTP {}",
            response.status()
        )));
    }
    let content_type = response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.split(';').next())
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .unwrap_or("application/octet-stream")
        .to_owned();
    let bytes = response
        .bytes()
        .await
        .map_err(|error| ConverterError::Storage(format!("read asset {url}: {error}")))?
        .to_vec();
    if bytes.len() > MAX_REMOTE_ASSET_BYTES {
        return Err(ConverterError::BadInput(format!(
            "asset {url} exceeds {} bytes",
            MAX_REMOTE_ASSET_BYTES
        )));
    }
    let data_uri = format!(
        "data:{content_type};base64,{}",
        base64::engine::general_purpose::STANDARD.encode(&bytes)
    );
    Ok(Some((content_type, bytes, data_uri)))
}

fn decode_data_uri(url: &str) -> Result<(String, Vec<u8>, String), ConverterError> {
    let (header, payload) = url
        .split_once(',')
        .ok_or_else(|| ConverterError::BadInput("invalid data URI: missing comma".to_owned()))?;
    let content_type = header
        .strip_prefix("data:")
        .and_then(|value| value.split(';').next())
        .filter(|value| !value.is_empty())
        .unwrap_or("application/octet-stream")
        .to_owned();
    if !header.ends_with(";base64") {
        return Err(ConverterError::BadInput(
            "only base64 data URI assets are supported".to_owned(),
        ));
    }
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(payload)
        .map_err(|error| ConverterError::BadInput(format!("invalid data URI base64: {error}")))?;
    Ok((content_type, bytes, url.to_owned()))
}

fn css_urls(css: &str) -> Vec<String> {
    let mut urls = Vec::new();
    let mut cursor = 0usize;
    while let Some(relative) = css[cursor..].find("url(") {
        let start = cursor + relative + 4;
        let Some(close_relative) = css[start..].find(')') else {
            break;
        };
        let end = start + close_relative;
        let raw = css[start..end].trim().trim_matches(['\'', '"']);
        if !raw.is_empty() {
            urls.push(raw.to_owned());
        }
        cursor = end + 1;
    }
    urls
}

fn css_font_sources(css: &str) -> Vec<FontSource> {
    let mut sources = Vec::new();
    let mut cursor = 0usize;
    while let Some(relative) = css[cursor..].find("@font-face") {
        let start = cursor + relative;
        let Some(open_relative) = css[start..].find('{') else {
            break;
        };
        let open = start + open_relative;
        let Some(close_relative) = css[open + 1..].find('}') else {
            break;
        };
        let close = open + 1 + close_relative;
        let block = css[start..=close].to_owned();
        let family = css_property(&block, "font-family")
            .map(|value| value.trim_matches(['\'', '"']).to_owned())
            .unwrap_or_default();
        let url = css_urls(&block).into_iter().next().unwrap_or_default();
        if !family.is_empty() && !url.is_empty() {
            sources.push(FontSource {
                weight: css_property(&block, "font-weight")
                    .and_then(|value| value.parse::<u16>().ok())
                    .unwrap_or(400),
                italic: css_property(&block, "font-style").is_some_and(|value| {
                    matches!(value.to_ascii_lowercase().as_str(), "italic" | "oblique")
                }),
                block,
                url,
                family,
            });
        }
        cursor = close + 1;
    }
    sources
}

fn css_property<'a>(block: &'a str, property: &str) -> Option<&'a str> {
    block
        .split(['{', ';', '}'])
        .filter_map(|declaration| declaration.split_once(':'))
        .find_map(|(name, value)| {
            name.trim()
                .eq_ignore_ascii_case(property)
                .then_some(value.trim())
        })
}

fn select_font_sources(sources: &[FontSource], requests: &[FontFaceRequest]) -> Vec<FontSource> {
    let mut selected = BTreeMap::<String, FontSource>::new();
    for request in requests {
        let best = sources
            .iter()
            .filter(|source| source.family.eq_ignore_ascii_case(&request.family))
            .min_by_key(|source| font_source_score(source, request));
        if let Some(source) = best {
            selected
                .entry(source.url.clone())
                .or_insert_with(|| source.clone());
        }
    }
    selected.into_values().collect()
}

fn font_source_score(source: &FontSource, request: &FontFaceRequest) -> (u8, u16, u8) {
    (
        u8::from(source.italic != request.italic),
        source.weight.abs_diff(request.weight),
        if matches!(
            source.url.to_ascii_lowercase().split('?').next(),
            Some(url) if url.ends_with(".ttf") || url.ends_with(".otf")
        ) {
            0
        } else {
            1
        },
    )
}

fn extension_for_content_type(content_type: &str) -> &'static str {
    match content_type {
        "image/png" => "png",
        "image/jpeg" => "jpg",
        "image/gif" => "gif",
        "image/webp" => "webp",
        "image/svg+xml" => "svg",
        "font/woff" | "application/font-woff" => "woff",
        "font/woff2" => "woff2",
        "font/ttf" | "application/x-font-ttf" => "ttf",
        "font/otf" | "application/x-font-opentype" => "otf",
        _ => "bin",
    }
}

fn export_object_key(
    ctx: &JobContext,
    page_id: &str,
    format: ExportFormat,
    revision: i64,
) -> String {
    format!(
        "exports/{doc}/{page}/{job}-r{revision}.{ext}",
        doc = ctx.document_id,
        page = safe_component(page_id),
        job = ctx.job_id,
        revision = revision,
        ext = format.extension(),
    )
}

fn safe_component(value: &str) -> String {
    let cleaned: String = value
        .chars()
        .map(|character| {
            if character.is_ascii_alphanumeric() || matches!(character, '-' | '_' | '.') {
                character
            } else {
                '_'
            }
        })
        .collect();
    if cleaned.is_empty() {
        "page".to_owned()
    } else {
        cleaned
    }
}

fn sha256_bytes(bytes: &[u8]) -> String {
    let digest = Sha256::digest(bytes);
    let mut output = String::with_capacity(64);
    for byte in digest {
        use std::fmt::Write as _;
        let _ = write!(&mut output, "{byte:02x}");
    }
    output
}

fn map_render_error(error: RenderError) -> ConverterError {
    match error {
        RenderError::InvalidManifest(message)
        | RenderError::MissingPage(message)
        | RenderError::InvalidOptions(message) => ConverterError::BadInput(message),
        RenderError::Json(message)
        | RenderError::Svg(message)
        | RenderError::Png(message)
        | RenderError::Pdf(message) => ConverterError::Internal(message),
    }
}

fn write_stored_zip(entries: &[(String, Vec<u8>)]) -> Vec<u8> {
    let mut out = Vec::new();
    let mut central = Vec::new();
    let total_entries = u16::try_from(entries.len()).unwrap_or(u16::MAX);
    for (name, body) in entries {
        let name_bytes = name.as_bytes();
        let crc = crc32(body);
        let size = u32::try_from(body.len()).unwrap_or(u32::MAX);
        let local_offset = u32::try_from(out.len()).unwrap_or(u32::MAX);

        out.extend_from_slice(&0x0403_4b50u32.to_le_bytes());
        out.extend_from_slice(&20u16.to_le_bytes());
        out.extend_from_slice(&0x0800u16.to_le_bytes());
        out.extend_from_slice(&0u16.to_le_bytes());
        out.extend_from_slice(&0u16.to_le_bytes());
        out.extend_from_slice(&0x0021u16.to_le_bytes());
        out.extend_from_slice(&crc.to_le_bytes());
        out.extend_from_slice(&size.to_le_bytes());
        out.extend_from_slice(&size.to_le_bytes());
        out.extend_from_slice(
            &u16::try_from(name_bytes.len())
                .unwrap_or(u16::MAX)
                .to_le_bytes(),
        );
        out.extend_from_slice(&0u16.to_le_bytes());
        out.extend_from_slice(name_bytes);
        out.extend_from_slice(body);

        central.extend_from_slice(&0x0201_4b50u32.to_le_bytes());
        central.extend_from_slice(&0x0014u16.to_le_bytes());
        central.extend_from_slice(&20u16.to_le_bytes());
        central.extend_from_slice(&0x0800u16.to_le_bytes());
        central.extend_from_slice(&0u16.to_le_bytes());
        central.extend_from_slice(&0u16.to_le_bytes());
        central.extend_from_slice(&0x0021u16.to_le_bytes());
        central.extend_from_slice(&crc.to_le_bytes());
        central.extend_from_slice(&size.to_le_bytes());
        central.extend_from_slice(&size.to_le_bytes());
        central.extend_from_slice(
            &u16::try_from(name_bytes.len())
                .unwrap_or(u16::MAX)
                .to_le_bytes(),
        );
        central.extend_from_slice(&0u16.to_le_bytes());
        central.extend_from_slice(&0u16.to_le_bytes());
        central.extend_from_slice(&0u16.to_le_bytes());
        central.extend_from_slice(&0u16.to_le_bytes());
        central.extend_from_slice(&0u32.to_le_bytes());
        central.extend_from_slice(&local_offset.to_le_bytes());
        central.extend_from_slice(name_bytes);
    }
    let central_offset = u32::try_from(out.len()).unwrap_or(u32::MAX);
    let central_size = u32::try_from(central.len()).unwrap_or(u32::MAX);
    out.extend_from_slice(&central);
    out.extend_from_slice(&0x0605_4b50u32.to_le_bytes());
    out.extend_from_slice(&0u16.to_le_bytes());
    out.extend_from_slice(&0u16.to_le_bytes());
    out.extend_from_slice(&total_entries.to_le_bytes());
    out.extend_from_slice(&total_entries.to_le_bytes());
    out.extend_from_slice(&central_size.to_le_bytes());
    out.extend_from_slice(&central_offset.to_le_bytes());
    out.extend_from_slice(&0u16.to_le_bytes());
    out
}

fn crc32(data: &[u8]) -> u32 {
    let mut table = [0u32; 256];
    for (index, slot) in table.iter_mut().enumerate() {
        let mut value = index as u32;
        for _ in 0..8 {
            value = if value & 1 != 0 {
                0xedb8_8320 ^ (value >> 1)
            } else {
                value >> 1
            };
        }
        *slot = value;
    }
    let mut value = 0xffff_ffff_u32;
    for byte in data {
        value = table[((value ^ u32::from(*byte)) & 0xff) as usize] ^ (value >> 8);
    }
    value ^ 0xffff_ffff
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn remote_asset_limit_remains_independent_from_manifest_limit() {
        assert_eq!(MAX_REMOTE_ASSET_BYTES, 128 * 1024 * 1024);
        assert_eq!(MAX_MANIFEST_BYTES, 1024 * 1024 * 1024);
    }

    #[test]
    fn export_key_is_revision_aware_and_path_safe() {
        let ctx = JobContext {
            job_id: Uuid::nil(),
            workspace_id: Uuid::nil(),
            document_id: Uuid::nil(),
        };
        let key = export_object_key(&ctx, "page/one:2", ExportFormat::Png, 41);
        assert!(key.ends_with("-r41.png"));
        assert!(!key.contains("page/one"));
        assert!(key.contains("page_one_2"));
    }

    #[test]
    fn logical_page_layers_the_shared_revision_stream_before_exact_page_deltas() {
        let available = vec![
            "705:8715".to_owned(),
            SHARED_DOCUMENT_SUBDOC_ID.to_owned(),
            "other-page".to_owned(),
        ];
        assert_eq!(
            revision_subdoc_ids_for_page(&available, "705:8715"),
            vec![SHARED_DOCUMENT_SUBDOC_ID.to_owned(), "705:8715".to_owned()]
        );
        assert_eq!(
            revision_subdoc_ids_for_page(&available, "missing-page"),
            vec![SHARED_DOCUMENT_SUBDOC_ID.to_owned()]
        );
    }

    #[test]
    fn never_edited_pages_keep_the_logical_page_as_an_empty_overlay() {
        assert_eq!(
            revision_subdoc_ids_for_page(&[], "705:8715"),
            vec!["705:8715".to_owned()]
        );
    }

    #[test]
    fn bundle_subdocs_are_deduplicated_and_shared_stream_is_first() {
        let available = vec![
            "z-page".to_owned(),
            SHARED_DOCUMENT_SUBDOC_ID.to_owned(),
            "a-page".to_owned(),
            "z-page".to_owned(),
        ];
        assert_eq!(
            ordered_document_subdoc_ids(&available, "fallback"),
            vec![
                SHARED_DOCUMENT_SUBDOC_ID.to_owned(),
                "a-page".to_owned(),
                "z-page".to_owned(),
            ]
        );
    }

    #[test]
    fn css_url_parser_handles_quoted_and_unquoted_sources() {
        let css = "@font-face{src:url(\"https://a/font.woff2\")} .x{background:url(data:image/png;base64,AA==)}";
        assert_eq!(
            css_urls(css),
            vec![
                "https://a/font.woff2".to_owned(),
                "data:image/png;base64,AA==".to_owned(),
            ]
        );
    }

    #[test]
    fn font_source_selection_fetches_only_the_closest_used_faces() {
        let css = r#"
            @font-face { font-family: "Inter"; src: url("https://a/inter-400.woff2"); font-weight: 400; font-style: normal; }
            @font-face { font-family: "Inter"; src: url("https://a/inter-700.ttf"); font-weight: 700; font-style: normal; }
            @font-face { font-family: "Varela"; src: url("https://a/varela-400.ttf"); font-weight: 400; font-style: normal; }
            @font-face { font-family: "Unused"; src: url("https://a/unused.ttf"); font-weight: 400; font-style: normal; }
        "#;
        let sources = css_font_sources(css);
        assert_eq!(sources.len(), 4);
        let selected = select_font_sources(
            &sources,
            &[
                FontFaceRequest {
                    family: "Inter".to_owned(),
                    weight: 700,
                    italic: false,
                },
                FontFaceRequest {
                    family: "Varela".to_owned(),
                    weight: 400,
                    italic: false,
                },
            ],
        );
        assert_eq!(selected.len(), 2);
        assert!(selected
            .iter()
            .any(|source| source.url.ends_with("inter-700.ttf")));
        assert!(selected
            .iter()
            .any(|source| source.url.ends_with("varela-400.ttf")));
        assert!(selected.iter().all(|source| !source.family.eq("Unused")));
    }

    #[test]
    fn stored_zip_is_deterministic_and_has_central_directory() {
        let entries = vec![
            ("a.txt".to_owned(), b"alpha".to_vec()),
            ("b.txt".to_owned(), b"beta".to_vec()),
        ];
        let first = write_stored_zip(&entries);
        let second = write_stored_zip(&entries);
        assert_eq!(first, second);
        assert!(first.starts_with(&0x0403_4b50u32.to_le_bytes()));
        assert!(first
            .windows(4)
            .any(|window| window == 0x0201_4b50u32.to_le_bytes()));
        assert!(first.ends_with(&0u16.to_le_bytes()));
    }

    #[test]
    fn base64_data_uri_roundtrips() {
        let uri = "data:image/png;base64,iVBORw0KGgo=";
        let (content_type, bytes, preserved) = decode_data_uri(uri).unwrap();
        assert_eq!(content_type, "image/png");
        assert_eq!(preserved, uri);
        assert!(!bytes.is_empty());
    }
}
