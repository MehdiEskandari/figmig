//! Revision-aware headless renderer used by `figma-worker` for canonical
//! JSON, SVG, PNG, PDF, bundle, and thumbnail artifacts.
//!
//! The immutable converter manifest is the baseline. Yjs `nodes`, `pages`,
//! and `meta` root maps are deltas over that baseline, matching the viewer's
//! historical-preview contract. Every rendered artifact therefore identifies
//! one document revision and is reproducible from the same inputs.

mod raster;
mod scene;
mod svg;

pub use raster::{render_pdf, render_png};
pub use scene::{
    CanonicalDocument, FitMode, FontFaceRequest, PageRenderOptions, RenderAssets, RenderedSvg,
    SceneBounds,
};

use thiserror::Error;

#[derive(Debug, Error)]
pub enum RenderError {
    #[error("invalid manifest: {0}")]
    InvalidManifest(String),
    #[error("page `{0}` was not found in the canonical scene")]
    MissingPage(String),
    #[error("invalid render options: {0}")]
    InvalidOptions(String),
    #[error("canonical JSON encoding failed: {0}")]
    Json(String),
    #[error("SVG parsing failed: {0}")]
    Svg(String),
    #[error("PNG rendering failed: {0}")]
    Png(String),
    #[error("PDF rendering failed: {0}")]
    Pdf(String),
}
