use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use sha2::{Digest, Sha256};
use yrs::types::ToJson;
use yrs::{Doc, ReadTxn, Transact};

use crate::svg::render_page_svg;
use crate::RenderError;

const MANIFEST_SCHEMA_VERSION: u64 = figma_domain::manifest::MANIFEST_SCHEMA_VERSION;
const MAX_RASTER_DIMENSION: u32 = 32_768;
const MAX_RASTER_PIXELS: u64 = 268_435_456;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq)]
pub struct SceneBounds {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

impl SceneBounds {
    pub fn new(x: f64, y: f64, width: f64, height: f64) -> Result<Self, RenderError> {
        let bounds = Self {
            x,
            y,
            width,
            height,
        };
        if bounds.is_valid() {
            Ok(bounds)
        } else {
            Err(RenderError::InvalidOptions(format!(
                "bounds must be finite and positive, got x={x}, y={y}, width={width}, height={height}"
            )))
        }
    }

    pub(crate) fn from_json(value: &Value) -> Option<Self> {
        let object = value.as_object()?;
        let width = number_from(object, &["width", "w"])?;
        let height = number_from(object, &["height", "h"])?;
        let bounds = Self {
            x: number_from(object, &["x"]).unwrap_or(0.0),
            y: number_from(object, &["y"]).unwrap_or(0.0),
            width,
            height,
        };
        bounds.is_valid().then_some(bounds)
    }

    pub(crate) fn from_node(value: &Value) -> Option<Self> {
        let object = value.as_object()?;
        let width = number_from(object, &["width", "localWidth"])?;
        let height = number_from(object, &["height", "localHeight"])?;
        let mut bounds = Self {
            x: number_from(object, &["x"]).unwrap_or_else(|| {
                object
                    .get("absoluteTransform")
                    .and_then(Value::as_object)
                    .and_then(|matrix| number_from(matrix, &["m02"]))
                    .unwrap_or(0.0)
            }),
            y: number_from(object, &["y"]).unwrap_or_else(|| {
                object
                    .get("absoluteTransform")
                    .and_then(Value::as_object)
                    .and_then(|matrix| number_from(matrix, &["m12"]))
                    .unwrap_or(0.0)
            }),
            width,
            height,
        };
        if !bounds.is_valid() {
            return None;
        }

        if let Some(effects) = object.get("effects").and_then(Value::as_array) {
            for effect in effects {
                if effect.get("visible").and_then(Value::as_bool) == Some(false) {
                    continue;
                }
                let kind = effect
                    .get("type")
                    .and_then(Value::as_str)
                    .unwrap_or_default();
                if !matches!(kind, "DROP_SHADOW" | "LAYER_BLUR" | "FOREGROUND_BLUR") {
                    continue;
                }
                let radius = effect
                    .get("radius")
                    .and_then(Value::as_f64)
                    .unwrap_or(0.0)
                    .max(0.0);
                let spread = effect
                    .get("spread")
                    .and_then(Value::as_f64)
                    .unwrap_or(0.0)
                    .max(0.0);
                let offset = effect.get("offset").and_then(Value::as_object);
                let dx = offset.and_then(|v| number_from(v, &["x"])).unwrap_or(0.0);
                let dy = offset.and_then(|v| number_from(v, &["y"])).unwrap_or(0.0);
                let left = (radius + spread - dx).max(0.0);
                let right = (radius + spread + dx).max(0.0);
                let top = (radius + spread - dy).max(0.0);
                let bottom = (radius + spread + dy).max(0.0);
                bounds.x -= left;
                bounds.y -= top;
                bounds.width += left + right;
                bounds.height += top + bottom;
            }
        }
        Some(bounds)
    }

    pub(crate) fn union(self, other: Self) -> Self {
        let x = self.x.min(other.x);
        let y = self.y.min(other.y);
        let right = (self.x + self.width).max(other.x + other.width);
        let bottom = (self.y + self.height).max(other.y + other.height);
        Self {
            x,
            y,
            width: right - x,
            height: bottom - y,
        }
    }

    fn is_valid(self) -> bool {
        self.x.is_finite()
            && self.y.is_finite()
            && self.width.is_finite()
            && self.height.is_finite()
            && self.width > 0.0
            && self.height > 0.0
    }

    fn fit_aspect(self, target_width: u32, target_height: u32, mode: FitMode) -> Self {
        let target_aspect = f64::from(target_width) / f64::from(target_height);
        let source_aspect = self.width / self.height;
        let mut adjusted = self;
        match mode {
            FitMode::Cover if source_aspect > target_aspect => {
                let width = self.height * target_aspect;
                adjusted.x += (self.width - width) * 0.5;
                adjusted.width = width;
            }
            FitMode::Cover => {
                let height = self.width / target_aspect;
                adjusted.y += (self.height - height) * 0.5;
                adjusted.height = height;
            }
            FitMode::Contain if source_aspect > target_aspect => {
                let height = self.width / target_aspect;
                adjusted.y -= (height - self.height) * 0.5;
                adjusted.height = height;
            }
            FitMode::Contain => {
                let width = self.height * target_aspect;
                adjusted.x -= (width - self.width) * 0.5;
                adjusted.width = width;
            }
        }
        adjusted
    }
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub enum FitMode {
    #[default]
    Cover,
    Contain,
}

#[derive(Debug, Clone)]
pub struct PageRenderOptions {
    pub page_id: String,
    pub scale: f64,
    pub bounds: Option<SceneBounds>,
    pub node_ids: Vec<String>,
    pub include_background: bool,
    pub target_size: Option<(u32, u32)>,
    pub fit: FitMode,
}

impl PageRenderOptions {
    #[must_use]
    pub fn new(page_id: impl Into<String>) -> Self {
        Self {
            page_id: page_id.into(),
            scale: 1.0,
            bounds: None,
            node_ids: Vec::new(),
            include_background: true,
            target_size: None,
            fit: FitMode::Contain,
        }
    }
}

#[derive(Debug, Clone, Default)]
pub struct RenderAssets {
    /// Image hash/ref -> portable data URI. Missing entries fall back to the
    /// manifest's original imageMap URL for SVG-only consumers.
    pub image_data_uris: BTreeMap<String, String>,
    /// Font programs loaded directly into usvg for PNG/PDF text shaping.
    pub font_data: Vec<Vec<u8>>,
    /// Optional @font-face CSS, normally rewritten to data URIs by the worker.
    pub font_face_css: String,
}

#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord)]
pub struct FontFaceRequest {
    pub family: String,
    pub weight: u16,
    pub italic: bool,
}

#[derive(Debug, Clone)]
pub struct RenderedSvg {
    pub svg: String,
    pub bounds: SceneBounds,
    pub pixel_width: u32,
    pub pixel_height: u32,
    pub source_revision: i64,
    pub scene_digest: String,
}

#[derive(Debug, Clone)]
pub struct CanonicalDocument {
    manifest: Value,
    source_revision: i64,
}

impl CanonicalDocument {
    /// Project an immutable converter manifest plus the Yjs delta maps stored
    /// in one page subdocument into a deterministic canonical document.
    pub fn project(
        manifest: Option<Value>,
        delta_doc: &Doc,
        source_revision: i64,
    ) -> Result<Self, RenderError> {
        if source_revision < 0 {
            return Err(RenderError::InvalidOptions(format!(
                "source revision must be non-negative, got {source_revision}"
            )));
        }

        if let Some(value) = manifest.as_ref() {
            figma_domain::manifest::validate_manifest_value(value)
                .map_err(RenderError::InvalidManifest)?;
        }
        let mut manifest = manifest.unwrap_or_else(empty_manifest);
        let root = manifest.as_object_mut().ok_or_else(|| {
            RenderError::InvalidManifest("manifest root must be a JSON object".to_owned())
        })?;

        let baseline_pages = root
            .get("pages")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default();
        let baseline_nodes = collect_baseline_nodes(root, &baseline_pages)?;
        let page_deltas = y_map_json(delta_doc, "pages")?;
        let node_deltas = y_map_json(delta_doc, "nodes")?;
        let meta_deltas = y_map_json(delta_doc, "meta")?;

        let mut nodes = BTreeMap::<String, Value>::new();
        for node in baseline_nodes {
            if let Some(id) = node.get("id").and_then(Value::as_str) {
                nodes.insert(id.to_owned(), node);
            }
        }
        for (node_id, value) in node_deltas {
            if value.is_null() {
                nodes.remove(&node_id);
            } else if let Some(mut object) = value.as_object().cloned() {
                object
                    .entry("id".to_owned())
                    .or_insert_with(|| Value::String(node_id.clone()));
                nodes.insert(node_id, Value::Object(object));
            }
        }

        let baseline_page_order: HashMap<String, usize> = baseline_pages
            .iter()
            .enumerate()
            .filter_map(|(index, page)| {
                page.get("id")
                    .and_then(Value::as_str)
                    .map(|id| (id.to_owned(), index))
            })
            .collect();
        let mut pages = BTreeMap::<String, Value>::new();
        for page in baseline_pages {
            if let Some(id) = page.get("id").and_then(Value::as_str) {
                pages.insert(id.to_owned(), page);
            }
        }
        for (page_id, value) in page_deltas {
            if value.is_null() {
                pages.remove(&page_id);
            } else if let Some(delta) = value.as_object() {
                let mut merged = pages
                    .get(&page_id)
                    .and_then(Value::as_object)
                    .cloned()
                    .unwrap_or_default();
                for (key, value) in delta {
                    merged.insert(key.clone(), value.clone());
                }
                merged
                    .entry("id".to_owned())
                    .or_insert_with(|| Value::String(page_id.clone()));
                pages.insert(page_id, Value::Object(merged));
            }
        }

        let mut node_values: Vec<Value> = nodes.into_values().collect();
        node_values.sort_by(compare_nodes);
        let mut page_values: Vec<Value> = pages.into_values().collect();
        page_values.sort_by(|left, right| compare_pages(left, right, &baseline_page_order));

        root.insert(
            "schemaVersion".to_owned(),
            Value::from(MANIFEST_SCHEMA_VERSION),
        );
        root.entry("manifestVersion".to_owned())
            .or_insert_with(|| Value::from(MANIFEST_SCHEMA_VERSION));
        root.insert("sourceRevision".to_owned(), Value::from(source_revision));
        root.insert("pages".to_owned(), Value::Array(page_values));
        root.insert("nodes".to_owned(), Value::Array(node_values));
        root.entry("imageMap".to_owned())
            .or_insert_with(|| Value::Object(Map::new()));

        if let Some(file_name) = meta_deltas
            .get("file_name")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|value| !value.is_empty())
        {
            root.insert("fileName".to_owned(), Value::String(file_name.to_owned()));
        }

        Ok(Self {
            manifest,
            source_revision,
        })
    }

    #[must_use]
    pub fn source_revision(&self) -> i64 {
        self.source_revision
    }

    #[must_use]
    pub fn manifest(&self) -> &Value {
        &self.manifest
    }

    pub fn to_json_bytes(&self) -> Result<Vec<u8>, RenderError> {
        let canonical = canonicalize_json(&self.manifest);
        serde_json::to_vec_pretty(&canonical).map_err(|error| RenderError::Json(error.to_string()))
    }

    #[must_use]
    pub fn page_ids(&self) -> Vec<String> {
        self.manifest
            .get("pages")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
            .filter_map(|page| page.get("id").and_then(Value::as_str).map(str::to_owned))
            .collect()
    }

    pub fn render_svg(
        &self,
        options: &PageRenderOptions,
        assets: &RenderAssets,
    ) -> Result<RenderedSvg, RenderError> {
        let page = self.resolve_page(options)?;
        render_page_svg(self, &page, assets)
    }

    pub fn used_image_urls(
        &self,
        options: &PageRenderOptions,
    ) -> Result<Vec<(String, String)>, RenderError> {
        let page = self.resolve_page(options)?;
        let image_map = self
            .manifest
            .get("imageMap")
            .and_then(Value::as_object)
            .cloned()
            .unwrap_or_default();
        let mut refs = BTreeSet::new();
        for node in &page.nodes {
            collect_image_refs(node, &mut refs);
        }
        Ok(refs
            .into_iter()
            .filter_map(|image_ref| {
                image_map
                    .get(&image_ref)
                    .and_then(Value::as_str)
                    .map(|url| (image_ref, url.to_owned()))
            })
            .collect())
    }

    pub fn used_font_faces(
        &self,
        options: &PageRenderOptions,
    ) -> Result<Vec<FontFaceRequest>, RenderError> {
        let page = self.resolve_page(options)?;
        let mut faces = BTreeSet::new();
        for node in &page.nodes {
            if node.get("type").and_then(Value::as_str) != Some("TEXT") {
                continue;
            }
            let family = node
                .get("fontFamily")
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|value| !value.is_empty())
                .unwrap_or("Inter");
            let style = node
                .get("fontStyle")
                .and_then(Value::as_str)
                .unwrap_or_default();
            faces.insert(FontFaceRequest {
                family: family.to_owned(),
                weight: node
                    .get("fontWeight")
                    .and_then(Value::as_f64)
                    .map(|value| value.round().clamp(1.0, 1000.0) as u16)
                    .unwrap_or_else(|| font_weight_from_style(style)),
                italic: style.to_ascii_lowercase().contains("italic")
                    || style.to_ascii_lowercase().contains("oblique"),
            });
        }
        Ok(faces.into_iter().collect())
    }

    pub(crate) fn resolve_page(
        &self,
        options: &PageRenderOptions,
    ) -> Result<ResolvedPage, RenderError> {
        validate_options(options)?;
        let page = self
            .manifest
            .get("pages")
            .and_then(Value::as_array)
            .and_then(|pages| {
                pages.iter().find(|page| {
                    page.get("id").and_then(Value::as_str) == Some(options.page_id.as_str())
                })
            })
            .cloned()
            .ok_or_else(|| RenderError::MissingPage(options.page_id.clone()))?;

        let all_nodes = self
            .manifest
            .get("nodes")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default();
        let mut by_id: HashMap<String, Value> = all_nodes
            .into_iter()
            .filter_map(|node| {
                node.get("id")
                    .and_then(Value::as_str)
                    .map(|id| (id.to_owned(), node.clone()))
            })
            .collect();

        let mut included: HashSet<String> = by_id
            .iter()
            .filter(|(_, node)| {
                node.get("pageId").and_then(Value::as_str) == Some(options.page_id.as_str())
            })
            .map(|(id, _)| id.clone())
            .collect();
        if let Some(page_nodes) = page.get("nodes").and_then(Value::as_array) {
            for node in page_nodes {
                if let Some(id) = node.get("id").and_then(Value::as_str) {
                    by_id.insert(id.to_owned(), node.clone());
                    included.insert(id.to_owned());
                }
            }
        }

        loop {
            let mut changed = false;
            for (id, node) in &by_id {
                if included.contains(id) {
                    continue;
                }
                let parent = node
                    .get("parentId")
                    .and_then(Value::as_str)
                    .unwrap_or_default();
                if parent == options.page_id || included.contains(parent) {
                    included.insert(id.clone());
                    changed = true;
                }
            }
            if !changed {
                break;
            }
        }
        by_id.retain(|id, _| included.contains(id));

        let selected: BTreeSet<String> = options.node_ids.iter().cloned().collect();
        if let Some(missing) = selected.iter().find(|id| !by_id.contains_key(*id)) {
            return Err(RenderError::InvalidOptions(format!(
                "export node `{missing}` is not on page `{}`",
                options.page_id
            )));
        }

        let mut roots = if selected.is_empty() {
            page.get("topLevelIds")
                .and_then(Value::as_array)
                .into_iter()
                .flatten()
                .filter_map(Value::as_str)
                .filter(|id| by_id.contains_key(*id))
                .map(str::to_owned)
                .collect::<Vec<_>>()
        } else {
            selected
                .iter()
                .filter(|id| !has_selected_ancestor(id, &selected, &by_id))
                .cloned()
                .collect::<Vec<_>>()
        };
        if roots.is_empty() {
            roots = by_id
                .iter()
                .filter(|(_, node)| {
                    let parent = node
                        .get("parentId")
                        .and_then(Value::as_str)
                        .unwrap_or_default();
                    parent == options.page_id || !by_id.contains_key(parent)
                })
                .map(|(id, _)| id.clone())
                .collect();
            roots.sort_by(|left, right| {
                compare_nodes(
                    by_id.get(left).unwrap_or(&Value::Null),
                    by_id.get(right).unwrap_or(&Value::Null),
                )
            });
        }

        let mut nodes: Vec<Value> = by_id.into_values().collect();
        nodes.sort_by(compare_nodes);
        let rendered_ids = descendant_node_ids(&roots, &nodes);
        nodes.retain(|node| node_id(node).is_some_and(|id| rendered_ids.contains(id)));
        let mut bounds = options.bounds.or_else(|| {
            (!selected.is_empty())
                .then(|| {
                    selected
                        .iter()
                        .filter_map(|id| {
                            nodes.iter().find(|node| node_id(node) == Some(id.as_str()))
                        })
                        .filter_map(SceneBounds::from_node)
                        .reduce(SceneBounds::union)
                })
                .flatten()
        });
        if bounds.is_none() {
            bounds = page.get("bounds").and_then(SceneBounds::from_json);
        }
        if bounds.is_none() {
            bounds = roots
                .iter()
                .filter_map(|id| nodes.iter().find(|node| node_id(node) == Some(id.as_str())))
                .filter_map(SceneBounds::from_node)
                .reduce(SceneBounds::union);
        }
        let mut bounds = bounds.ok_or_else(|| {
            RenderError::InvalidOptions(format!(
                "page `{}` has no finite render bounds",
                options.page_id
            ))
        })?;

        let (pixel_width, pixel_height) = if let Some((width, height)) = options.target_size {
            bounds = bounds.fit_aspect(width, height, options.fit);
            (width, height)
        } else {
            (
                round_pixel_dimension(bounds.width * options.scale)?,
                round_pixel_dimension(bounds.height * options.scale)?,
            )
        };
        if u64::from(pixel_width) * u64::from(pixel_height) > MAX_RASTER_PIXELS {
            return Err(RenderError::InvalidOptions(format!(
                "render size {pixel_width}x{pixel_height} exceeds the {MAX_RASTER_PIXELS}-pixel limit"
            )));
        }

        let digest_value = serde_json::json!({
            "sourceRevision": self.source_revision,
            "page": page,
            "nodes": nodes,
            "roots": roots,
            "bounds": bounds,
            "pixelWidth": pixel_width,
            "pixelHeight": pixel_height,
            "includeBackground": options.include_background,
        });
        let scene_digest = sha256_json(&digest_value)?;

        Ok(ResolvedPage {
            page,
            nodes,
            roots,
            bounds,
            pixel_width,
            pixel_height,
            include_background: options.include_background,
            source_revision: self.source_revision,
            scene_digest,
        })
    }
}

fn descendant_node_ids(roots: &[String], nodes: &[Value]) -> HashSet<String> {
    let mut children = HashMap::<String, Vec<String>>::new();
    for node in nodes {
        let Some(id) = node_id(node) else {
            continue;
        };
        if let Some(parent_id) = node.get("parentId").and_then(Value::as_str) {
            children
                .entry(parent_id.to_owned())
                .or_default()
                .push(id.to_owned());
        }
    }
    let mut included = HashSet::new();
    let mut stack = roots.to_vec();
    while let Some(id) = stack.pop() {
        if !included.insert(id.clone()) {
            continue;
        }
        if let Some(child_ids) = children.get(&id) {
            stack.extend(child_ids.iter().cloned());
        }
    }
    included
}

fn font_weight_from_style(style: &str) -> u16 {
    let normalized = style.to_ascii_lowercase();
    if normalized.contains("thin") || normalized.contains("hairline") {
        100
    } else if normalized.contains("extra light") || normalized.contains("ultra light") {
        200
    } else if normalized.contains("light") {
        300
    } else if normalized.contains("medium") {
        500
    } else if normalized.contains("semi bold") || normalized.contains("demi bold") {
        600
    } else if normalized.contains("extra bold") || normalized.contains("ultra bold") {
        800
    } else if normalized.contains("black") || normalized.contains("heavy") {
        900
    } else if normalized.contains("bold") {
        700
    } else {
        400
    }
}

#[derive(Debug, Clone)]
pub(crate) struct ResolvedPage {
    pub page: Value,
    pub nodes: Vec<Value>,
    pub roots: Vec<String>,
    pub bounds: SceneBounds,
    pub pixel_width: u32,
    pub pixel_height: u32,
    pub include_background: bool,
    pub source_revision: i64,
    pub scene_digest: String,
}

fn empty_manifest() -> Value {
    serde_json::json!({
        "schemaVersion": MANIFEST_SCHEMA_VERSION,
        "manifestVersion": MANIFEST_SCHEMA_VERSION,
        "pages": [],
        "nodes": [],
        "imageMap": {},
    })
}

fn collect_baseline_nodes(
    root: &Map<String, Value>,
    pages: &[Value],
) -> Result<Vec<Value>, RenderError> {
    if let Some(nodes) = root.get("nodes") {
        return nodes
            .as_array()
            .cloned()
            .ok_or_else(|| RenderError::InvalidManifest("`nodes` must be an array".to_owned()));
    }
    let mut nodes = Vec::new();
    for (index, page) in pages.iter().enumerate() {
        let page_nodes = page.get("nodes").and_then(Value::as_array).ok_or_else(|| {
            RenderError::InvalidManifest(format!(
                "manifest has no top-level `nodes` array and `pages[{index}].nodes` is missing"
            ))
        })?;
        nodes.extend(page_nodes.iter().cloned());
    }
    Ok(nodes)
}

fn y_map_json(doc: &Doc, name: &str) -> Result<BTreeMap<String, Value>, RenderError> {
    let transaction = doc.transact();
    let Some(map) = transaction.get_map(name) else {
        return Ok(BTreeMap::new());
    };
    let value = serde_json::to_value(map.to_json(&transaction))
        .map_err(|error| RenderError::Json(error.to_string()))?;
    let object = value.as_object().cloned().unwrap_or_default();
    Ok(object.into_iter().collect())
}

fn compare_nodes(left: &Value, right: &Value) -> std::cmp::Ordering {
    let left_index = left
        .get("index")
        .and_then(Value::as_i64)
        .unwrap_or(i64::MAX);
    let right_index = right
        .get("index")
        .and_then(Value::as_i64)
        .unwrap_or(i64::MAX);
    left_index.cmp(&right_index).then_with(|| {
        node_id(left)
            .unwrap_or_default()
            .cmp(node_id(right).unwrap_or_default())
    })
}

fn compare_pages(
    left: &Value,
    right: &Value,
    baseline_order: &HashMap<String, usize>,
) -> std::cmp::Ordering {
    let sort_index = |page: &Value| {
        page.get("sort_index")
            .or_else(|| page.get("sortIndex"))
            .and_then(Value::as_i64)
            .map_or_else(
                || {
                    page.get("id")
                        .and_then(Value::as_str)
                        .and_then(|id| baseline_order.get(id).copied())
                        .unwrap_or(usize::MAX) as i64
                },
                |value| value,
            )
    };
    sort_index(left).cmp(&sort_index(right)).then_with(|| {
        left.get("id")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .cmp(right.get("id").and_then(Value::as_str).unwrap_or_default())
    })
}

fn has_selected_ancestor(
    node_id: &str,
    selected: &BTreeSet<String>,
    nodes: &HashMap<String, Value>,
) -> bool {
    let mut cursor = nodes
        .get(node_id)
        .and_then(|node| node.get("parentId"))
        .and_then(Value::as_str);
    let mut seen = HashSet::new();
    while let Some(parent_id) = cursor {
        if !seen.insert(parent_id.to_owned()) {
            break;
        }
        if selected.contains(parent_id) {
            return true;
        }
        cursor = nodes
            .get(parent_id)
            .and_then(|node| node.get("parentId"))
            .and_then(Value::as_str);
    }
    false
}

fn validate_options(options: &PageRenderOptions) -> Result<(), RenderError> {
    if options.page_id.trim().is_empty() {
        return Err(RenderError::InvalidOptions(
            "page_id must not be empty".to_owned(),
        ));
    }
    if !options.scale.is_finite() || options.scale <= 0.0 || options.scale > 64.0 {
        return Err(RenderError::InvalidOptions(format!(
            "scale must be finite and in (0, 64], got {}",
            options.scale
        )));
    }
    if let Some((width, height)) = options.target_size {
        if width == 0
            || height == 0
            || width > MAX_RASTER_DIMENSION
            || height > MAX_RASTER_DIMENSION
        {
            return Err(RenderError::InvalidOptions(format!(
                "target size must be 1..={MAX_RASTER_DIMENSION} on each axis, got {width}x{height}"
            )));
        }
    }
    Ok(())
}

fn round_pixel_dimension(value: f64) -> Result<u32, RenderError> {
    if !value.is_finite() || value <= 0.0 || value > f64::from(MAX_RASTER_DIMENSION) {
        return Err(RenderError::InvalidOptions(format!(
            "render dimension must be in (0, {MAX_RASTER_DIMENSION}], got {value}"
        )));
    }
    Ok(value.ceil().max(1.0) as u32)
}

fn node_id(node: &Value) -> Option<&str> {
    node.get("id").and_then(Value::as_str)
}

fn number_from(object: &Map<String, Value>, keys: &[&str]) -> Option<f64> {
    keys.iter()
        .find_map(|key| object.get(*key).and_then(Value::as_f64))
}

fn collect_image_refs(value: &Value, refs: &mut BTreeSet<String>) {
    match value {
        Value::Object(object) => {
            if object.get("type").and_then(Value::as_str) == Some("IMAGE") {
                if let Some(image_ref) = object
                    .get("imageRef")
                    .or_else(|| object.get("imageHash"))
                    .and_then(Value::as_str)
                {
                    refs.insert(image_ref.to_owned());
                }
            }
            for value in object.values() {
                collect_image_refs(value, refs);
            }
        }
        Value::Array(values) => {
            for value in values {
                collect_image_refs(value, refs);
            }
        }
        _ => {}
    }
}

fn canonicalize_json(value: &Value) -> Value {
    match value {
        Value::Object(object) => {
            let mut sorted = BTreeMap::new();
            for (key, value) in object {
                sorted.insert(key.clone(), canonicalize_json(value));
            }
            Value::Object(sorted.into_iter().collect())
        }
        Value::Array(values) => Value::Array(values.iter().map(canonicalize_json).collect()),
        _ => value.clone(),
    }
}

fn sha256_json(value: &Value) -> Result<String, RenderError> {
    let bytes = serde_json::to_vec(&canonicalize_json(value))
        .map_err(|error| RenderError::Json(error.to_string()))?;
    let digest = Sha256::digest(bytes);
    let mut output = String::with_capacity(64);
    for byte in digest {
        use std::fmt::Write as _;
        write!(&mut output, "{byte:02x}").map_err(|error| RenderError::Json(error.to_string()))?;
    }
    Ok(output)
}

#[cfg(test)]
mod tests {
    use yrs::{Any, Map, MapPrelim, Transact, WriteTxn};

    use super::*;

    fn manifest() -> Value {
        serde_json::json!({
            "schemaVersion": 1,
            "pages": [{
                "id": "page-1",
                "name": "Page 1",
                "bounds": {"x": 0, "y": 0, "w": 200, "h": 100},
                "topLevelIds": ["frame-1"]
            }],
            "nodes": [{
                "id": "frame-1",
                "pageId": "page-1",
                "type": "FRAME",
                "name": "Frame",
                "index": 1,
                "x": 0,
                "y": 0,
                "width": 200,
                "height": 100,
                "fills": [{"type": "SOLID", "color": "rgba(255, 0, 0, 1)"}]
            }],
            "imageMap": {}
        })
    }

    #[test]
    fn projects_node_and_meta_deltas_over_manifest() {
        let doc = Doc::new();
        {
            let mut transaction = doc.transact_mut();
            let nodes = transaction.get_or_insert_map("nodes");
            nodes.insert(
                &mut transaction,
                "frame-1",
                MapPrelim::from([
                    ("id", Any::from("frame-1")),
                    ("pageId", Any::from("page-1")),
                    ("type", Any::from("FRAME")),
                    ("name", Any::from("Edited")),
                    ("index", Any::from(1_i64)),
                    ("x", Any::from(0_i64)),
                    ("y", Any::from(0_i64)),
                    ("width", Any::from(200_i64)),
                    ("height", Any::from(100_i64)),
                ]),
            );
            let meta = transaction.get_or_insert_map("meta");
            meta.insert(&mut transaction, "file_name", "Revision name");
        }

        let projected = CanonicalDocument::project(Some(manifest()), &doc, 42).unwrap();
        assert_eq!(projected.source_revision(), 42);
        assert_eq!(projected.manifest()["fileName"], "Revision name");
        assert_eq!(projected.manifest()["nodes"][0]["name"], "Edited");
        assert_eq!(projected.manifest()["sourceRevision"], 42);
    }

    #[test]
    fn resolves_node_bounds_and_scaled_output() {
        let doc = Doc::new();
        let projected = CanonicalDocument::project(Some(manifest()), &doc, 7).unwrap();
        let mut options = PageRenderOptions::new("page-1");
        options.node_ids = vec!["frame-1".to_owned()];
        options.scale = 2.0;
        options.include_background = false;
        let resolved = projected.resolve_page(&options).unwrap();
        assert_eq!(resolved.bounds.width, 200.0);
        assert_eq!(resolved.pixel_width, 400);
        assert_eq!(resolved.pixel_height, 200);
        assert_eq!(resolved.source_revision, 7);
        assert_eq!(resolved.scene_digest.len(), 64);
    }

    #[test]
    fn thumbnail_cover_crops_to_target_aspect() {
        let doc = Doc::new();
        let projected = CanonicalDocument::project(Some(manifest()), &doc, 1).unwrap();
        let mut options = PageRenderOptions::new("page-1");
        options.target_size = Some((100, 100));
        options.fit = FitMode::Cover;
        let resolved = projected.resolve_page(&options).unwrap();
        assert_eq!(resolved.pixel_width, 100);
        assert_eq!(resolved.pixel_height, 100);
        assert_eq!(resolved.bounds.width, 100.0);
        assert_eq!(resolved.bounds.height, 100.0);
    }
}
