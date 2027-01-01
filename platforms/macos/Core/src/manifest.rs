use std::borrow::Cow;
use std::cmp::Ordering;
use std::collections::HashMap;

use serde::Deserialize;

use crate::vector::{NativeVectorFillRule, NativeVectorPathSource};
use crate::{
    FigmigAffineTransform, FigmigBounds, FigmigImageLayoutItem, FigmigPaintItem,
    FigmigRenderItem, FigmigTextLayoutItem, FIGMIG_IMAGE_SCALE_FILL,
    FIGMIG_IMAGE_SCALE_STRETCH, FIGMIG_PAINT_KIND_ANALYTIC, FIGMIG_PAINT_KIND_IMAGE,
    FIGMIG_PAINT_KIND_TEXT, FIGMIG_PAINT_KIND_VECTOR,
};

pub const MANIFEST_SCHEMA_VERSION: u64 = 1;
pub const MAX_MANIFEST_BYTES: usize = 1024 * 1024 * 1024;

const NO_INDEX: u32 = u32::MAX;
const NODE_LOCAL_VISIBLE: u16 = 1 << 0;
const NODE_EFFECTIVE_VISIBLE: u16 = 1 << 1;
const NODE_LOCKED: u16 = 1 << 2;
const NODE_CLIPS_CONTENT: u16 = 1 << 3;
const NODE_MASK: u16 = 1 << 4;
const NODE_VECTOR_ELIGIBLE: u16 = 1 << 5;
const NODE_REVERSES_CHILD_PAINT: u16 = 1 << 6;
const NODE_IMAGE_ELIGIBLE: u16 = 1 << 7;
const TEXT_AUTO_WIDTH: u32 = 1 << 0;
const TEXT_AUTO_HEIGHT: u32 = 1 << 1;
const TEXT_HAS_DECODED_BASELINE_X: u32 = 1 << 2;
const TEXT_HAS_DECODED_BASELINE_Y: u32 = 1 << 3;
const TEXT_HAS_DECODED_LINE_WIDTH: u32 = 1 << 4;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct StringSpan {
    pub offset: u32,
    pub length: u32,
}

#[derive(Debug, Default)]
pub struct StringTable {
    bytes: Vec<u8>,
}

impl StringTable {
    fn push(&mut self, value: &str) -> Result<StringSpan, String> {
        let offset = u32::try_from(self.bytes.len())
            .map_err(|_| "native manifest string table exceeds 4 GiB".to_owned())?;
        let length = u32::try_from(value.len())
            .map_err(|_| "one native manifest string exceeds 4 GiB".to_owned())?;
        self.bytes.extend_from_slice(value.as_bytes());
        Ok(StringSpan { offset, length })
    }

    pub fn get(&self, span: StringSpan) -> &str {
        let start = span.offset as usize;
        let end = start + span.length as usize;
        // Values only enter this table from valid UTF-8 JSON strings.
        std::str::from_utf8(&self.bytes[start..end]).unwrap_or_default()
    }

    pub fn bytes(&self, span: StringSpan) -> &[u8] {
        let start = span.offset as usize;
        let end = start + span.length as usize;
        &self.bytes[start..end]
    }

    pub fn capacity_bytes(&self) -> usize {
        self.bytes.capacity()
    }

    pub fn all_bytes(&self) -> &[u8] {
        &self.bytes
    }
}

#[repr(u16)]
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum NodeKind {
    #[default]
    Unknown = 0,
    Document = 1,
    Canvas = 2,
    Frame = 3,
    Group = 4,
    Rectangle = 5,
    Ellipse = 6,
    Vector = 7,
    Text = 8,
    Image = 9,
    Component = 10,
    Instance = 11,
    Boolean = 12,
    Line = 13,
    Polygon = 14,
    Star = 15,
    Section = 16,
}

impl NodeKind {
    fn parse(value: &str) -> Self {
        match value {
            "DOCUMENT" => Self::Document,
            "CANVAS" | "PAGE" => Self::Canvas,
            "FRAME" => Self::Frame,
            "GROUP" => Self::Group,
            "RECTANGLE" | "ROUNDED_RECTANGLE" => Self::Rectangle,
            "ELLIPSE" => Self::Ellipse,
            "VECTOR" => Self::Vector,
            "TEXT" => Self::Text,
            "IMAGE" => Self::Image,
            "COMPONENT" | "SYMBOL" | "COMPONENT_SET" => Self::Component,
            "INSTANCE" => Self::Instance,
            "BOOLEAN_OPERATION" | "BOOLEAN" => Self::Boolean,
            "LINE" => Self::Line,
            "POLYGON" => Self::Polygon,
            "STAR" => Self::Star,
            "SECTION" => Self::Section,
            _ => Self::Unknown,
        }
    }

    fn supports_analytic_fill(self) -> bool {
        matches!(
            self,
            Self::Frame
                | Self::Rectangle
                | Self::Ellipse
                | Self::Component
                | Self::Instance
                | Self::Section
        )
    }

    fn supports_image_fill(self) -> bool {
        matches!(
            self,
            Self::Frame
                | Self::Rectangle
                | Self::Component
                | Self::Instance
                | Self::Section
        )
    }
}

#[repr(u16)]
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
enum RenderClass {
    #[default]
    None = 0,
    AnalyticRectangle = 1,
    AnalyticEllipse = 2,
}

#[derive(Clone, Copy, Debug)]
pub struct DocumentNode {
    pub id: u64,
    pub parent_id: u64,
    pub page_id: u64,
    pub bounds: FigmigBounds,
    pub transform: FigmigAffineTransform,
    pub local_width: f32,
    pub local_height: f32,
    pub source_id: StringSpan,
    pub name: StringSpan,
    order_position: StringSpan,
    pub parent_index: u32,
    order_index: u32,
    pub fill_rgba8: u32,
    pub corner_radius: f32,
    pub opacity: f32,
    pub kind: NodeKind,
    text_record_index: u32,
    image_record_index: u32,
    vector_path_start: u32,
    vector_path_count: u32,
    flags: u16,
    render_class: RenderClass,
    _padding: u16,
}

#[derive(Clone, Copy, Debug)]
pub struct TextRecord {
    pub text: StringSpan,
    pub font_family: StringSpan,
    pub font_style: StringSpan,
    pub fill_rgba8: u32,
    pub font_size: f32,
    pub line_height: f32,
    pub letter_spacing: f32,
    pub decoded_baseline_x: f32,
    pub decoded_baseline_y: f32,
    pub decoded_line_width: f32,
    pub font_weight: u16,
    pub horizontal_alignment: u8,
    pub vertical_alignment: u8,
    pub flags: u32,
}

#[derive(Clone, Copy, Debug)]
pub struct ImageRecord {
    pub asset_ref: StringSpan,
    pub asset_url: StringSpan,
    pub paint_transform: FigmigAffineTransform,
    pub opacity: f32,
    pub original_width: u32,
    pub original_height: u32,
    pub scale_mode: u16,
    pub flags: u16,
}

#[derive(Clone, Copy, Debug)]
pub struct VectorPathRecord {
    pub svg_path: StringSpan,
    pub fill_rule: NativeVectorFillRule,
}

impl DocumentNode {
    pub fn is_effectively_visible(self) -> bool {
        self.flags & NODE_EFFECTIVE_VISIBLE != 0
    }

    pub fn render_item(self) -> Option<FigmigRenderItem> {
        if !self.is_effectively_visible() || self.render_class == RenderClass::None {
            return None;
        }
        let mut rgba8 = self.fill_rgba8;
        let alpha = ((rgba8 >> 24) & 0xff) as f32 / 255.0;
        let effective_alpha = (alpha * self.opacity.clamp(0.0, 1.0) * 255.0).round() as u32;
        rgba8 = (rgba8 & 0x00ff_ffff) | (effective_alpha.min(255) << 24);
        if effective_alpha == 0 {
            return None;
        }
        let width = self.bounds.width();
        let height = self.bounds.height();
        Some(FigmigRenderItem {
            id: self.id,
            x: self.bounds.min_x,
            y: self.bounds.min_y,
            width,
            height,
            rgba8,
            corner_radius: if self.render_class == RenderClass::AnalyticEllipse {
                width.min(height) * 0.5
            } else {
                self.corner_radius.clamp(0.0, width.min(height) * 0.5)
            },
            flags: 0,
            reserved: self.render_class as u32,
        })
    }

    pub fn presentation_flags(self) -> u32 {
        u32::from(self.flags)
    }
}

#[derive(Debug)]
pub struct DocumentPage {
    pub id: u64,
    pub source_id: StringSpan,
    pub name: StringSpan,
    pub node_indices: Vec<u32>,
    pub background_rgba8: u32,
}

#[derive(Debug)]
pub struct DocumentGraph {
    pub pages: Vec<DocumentPage>,
    pub nodes: Vec<DocumentNode>,
    pub text_records: Vec<TextRecord>,
    pub image_records: Vec<ImageRecord>,
    pub vector_paths: Vec<VectorPathRecord>,
    pub strings: StringTable,
    pub unsupported_visible_node_count: usize,
}

impl DocumentGraph {
    pub fn parse(input: &[u8]) -> Result<Self, String> {
        if input.len() > MAX_MANIFEST_BYTES {
            return Err(format!(
                "manifest is {} bytes; native limit is {MAX_MANIFEST_BYTES}",
                input.len()
            ));
        }
        let manifest: ManifestInput<'_> = serde_json::from_slice(input)
            .map_err(|error| format!("manifest is not valid JSON: {error}"))?;
        let version = manifest
            .schema_version
            .or(manifest.manifest_version)
            .ok_or_else(|| {
                "manifest missing `schemaVersion` or legacy `manifestVersion`".to_owned()
            })?;
        if version != MANIFEST_SCHEMA_VERSION {
            return Err(format!(
                "manifest schema version must be {MANIFEST_SCHEMA_VERSION}, found {version}"
            ));
        }
        if manifest.pages.is_empty() {
            return Err("manifest must contain at least one page".to_owned());
        }

        let mut strings = StringTable::default();
        let mut pages = Vec::with_capacity(manifest.pages.len());
        let mut page_id_to_index = HashMap::with_capacity(manifest.pages.len());
        for (page_index, page) in manifest.pages.iter().enumerate() {
            let source_id = required_id(&page.id, "page", page_index)?;
            let id = stable_id(source_id);
            if let Some(existing) = page_id_to_index.insert(id, page_index as u32) {
                let prior = manifest.pages[existing as usize]
                    .id
                    .as_deref()
                    .unwrap_or_default();
                return Err(collision_or_duplicate("page", prior, source_id));
            }
            let source_span = strings.push(source_id)?;
            let name = page.name.as_deref().unwrap_or(source_id);
            let name_span = strings.push(name)?;
            pages.push(DocumentPage {
                id,
                source_id: source_span,
                name: name_span,
                node_indices: Vec::with_capacity(
                    page.node_count.unwrap_or(0).min(u32::MAX as usize),
                ),
                background_rgba8: page
                    .background_color
                    .as_deref()
                    .and_then(parse_css_color)
                    .unwrap_or(0xffe5_e5e5),
            });
        }

        let legacy_count = manifest
            .pages
            .iter()
            .map(|page| page.nodes.len())
            .sum::<usize>();
        let mut nodes = Vec::with_capacity(manifest.nodes.len().saturating_add(legacy_count));
        let mut text_records = Vec::new();
        let mut image_records = Vec::new();
        let mut vector_paths = Vec::new();
        let mut id_to_node_index = HashMap::<u64, u32>::with_capacity(nodes.capacity());
        {
            let mut arenas = DocumentArenas {
                nodes: &mut nodes,
                text_records: &mut text_records,
                image_records: &mut image_records,
                vector_paths: &mut vector_paths,
                strings: &mut strings,
                id_to_node_index: &mut id_to_node_index,
                image_map: &manifest.image_map,
            };
            for (index, node) in manifest.nodes.iter().enumerate() {
                push_node(&mut arenas, &page_id_to_index, node, None, index)?;
            }
            let mut source_index = manifest.nodes.len();
            for page in &manifest.pages {
                let default_page_id = stable_id(required_id(&page.id, "page", 0)?);
                for node in &page.nodes {
                    push_node(
                        &mut arenas,
                        &page_id_to_index,
                        node,
                        Some(default_page_id),
                        source_index,
                    )?;
                    source_index += 1;
                }
            }
        }

        for node in &mut nodes {
            node.parent_index = id_to_node_index
                .get(&node.parent_id)
                .copied()
                .unwrap_or(NO_INDEX);
            if node.page_id == 0
                && node.kind == NodeKind::Canvas
                && page_id_to_index.contains_key(&node.id)
            {
                node.page_id = node.id;
            }
        }
        propagate_page_ids(&mut nodes)?;
        propagate_visibility_and_opacity(&mut nodes)?;

        let mut unsupported_visible_node_count = 0;
        for (node_index, node) in nodes.iter().enumerate() {
            if node.page_id != 0 {
                if let Some(page_index) = page_id_to_index.get(&node.page_id) {
                    pages[*page_index as usize]
                        .node_indices
                        .push(node_index as u32);
                }
            }
            if node.is_effectively_visible()
                && node.render_class == RenderClass::None
                && !matches!(
                    node.kind,
                    NodeKind::Document | NodeKind::Canvas | NodeKind::Group
                )
            {
                unsupported_visible_node_count += 1;
            }
        }
        sort_page_nodes_in_paint_order(&mut pages, &nodes, &strings);

        Ok(Self {
            pages,
            nodes,
            text_records,
            image_records,
            vector_paths,
            strings,
            unsupported_visible_node_count,
        })
    }

    pub fn active_page_items(&self, page_index: usize) -> Result<Vec<FigmigRenderItem>, String> {
        let page = self
            .pages
            .get(page_index)
            .ok_or_else(|| format!("page index {page_index} is out of bounds"))?;
        let mut items = Vec::with_capacity(page.node_indices.len());
        for node_index in &page.node_indices {
            if let Some(item) = self.nodes[*node_index as usize].render_item() {
                items.push(item);
            }
        }
        items.shrink_to_fit();
        Ok(items)
    }

    pub fn active_page_paint_items(
        &self,
        page_index: usize,
    ) -> Result<Vec<FigmigPaintItem>, String> {
        let page = self
            .pages
            .get(page_index)
            .ok_or_else(|| format!("page index {page_index} is out of bounds"))?;
        let mut paint_items = Vec::new();
        let mut analytic_index = 0_u32;
        let mut vector_index = 0_u32;
        let mut text_index = 0_u32;
        let mut image_index = 0_u32;
        for node_index in &page.node_indices {
            let node = self.nodes[*node_index as usize];
            if node.render_item().is_some() {
                paint_items.push(FigmigPaintItem {
                    id: node.id,
                    bounds: node.bounds,
                    resource_index: analytic_index,
                    kind: FIGMIG_PAINT_KIND_ANALYTIC,
                    flags: 0,
                });
                analytic_index = analytic_index.saturating_add(1);
            } else if node.is_effectively_visible()
                && node.flags & NODE_IMAGE_ELIGIBLE != 0
                && node.image_record_index != NO_INDEX
                && self.image_records[node.image_record_index as usize].opacity * node.opacity > 0.0
            {
                paint_items.push(FigmigPaintItem {
                    id: node.id,
                    bounds: node.bounds,
                    resource_index: image_index,
                    kind: FIGMIG_PAINT_KIND_IMAGE,
                    flags: 0,
                });
                image_index = image_index.saturating_add(1);
            } else if node.is_effectively_visible()
                && node.flags & NODE_VECTOR_ELIGIBLE != 0
                && node.vector_path_count > 0
                && multiply_alpha(node.fill_rgba8, node.opacity) >> 24 != 0
            {
                paint_items.push(FigmigPaintItem {
                    id: node.id,
                    bounds: node.bounds,
                    resource_index: vector_index,
                    kind: FIGMIG_PAINT_KIND_VECTOR,
                    flags: 0,
                });
                vector_index = vector_index.saturating_add(1);
            } else if node.is_effectively_visible()
                && node.text_record_index != NO_INDEX
                && multiply_alpha(
                    self.text_records[node.text_record_index as usize].fill_rgba8,
                    node.opacity,
                ) >> 24
                    != 0
            {
                paint_items.push(FigmigPaintItem {
                    id: node.id,
                    bounds: node.bounds,
                    resource_index: text_index,
                    kind: FIGMIG_PAINT_KIND_TEXT,
                    flags: 0,
                });
                text_index = text_index.saturating_add(1);
            }
        }
        paint_items.shrink_to_fit();
        Ok(paint_items)
    }

    pub fn active_page_text_layout_items(
        &self,
        page_index: usize,
    ) -> Result<Vec<FigmigTextLayoutItem>, String> {
        let page = self
            .pages
            .get(page_index)
            .ok_or_else(|| format!("page index {page_index} is out of bounds"))?;
        let mut items = Vec::new();
        for node_index in &page.node_indices {
            let node = self.nodes[*node_index as usize];
            if !node.is_effectively_visible() || node.text_record_index == NO_INDEX {
                continue;
            }
            let record = self.text_records[node.text_record_index as usize];
            let rgba8 = multiply_alpha(record.fill_rgba8, node.opacity);
            if rgba8 >> 24 == 0 {
                continue;
            }
            items.push(FigmigTextLayoutItem {
                id: node.id,
                transform: node.transform,
                local_width: node.local_width,
                local_height: node.local_height,
                text_offset: record.text.offset,
                text_length: record.text.length,
                font_family_offset: record.font_family.offset,
                font_family_length: record.font_family.length,
                font_style_offset: record.font_style.offset,
                font_style_length: record.font_style.length,
                rgba8,
                font_size: record.font_size,
                line_height: record.line_height,
                letter_spacing: record.letter_spacing,
                decoded_baseline_x: record.decoded_baseline_x,
                decoded_baseline_y: record.decoded_baseline_y,
                decoded_line_width: record.decoded_line_width,
                font_weight: record.font_weight,
                horizontal_alignment: record.horizontal_alignment,
                vertical_alignment: record.vertical_alignment,
                flags: record.flags,
            });
        }
        items.shrink_to_fit();
        Ok(items)
    }

    pub fn active_page_image_layout_items(
        &self,
        page_index: usize,
    ) -> Result<Vec<FigmigImageLayoutItem>, String> {
        let page = self
            .pages
            .get(page_index)
            .ok_or_else(|| format!("page index {page_index} is out of bounds"))?;
        let mut items = Vec::new();
        for node_index in &page.node_indices {
            let node = self.nodes[*node_index as usize];
            if !node.is_effectively_visible()
                || node.flags & NODE_IMAGE_ELIGIBLE == 0
                || node.image_record_index == NO_INDEX
            {
                continue;
            }
            let record = self.image_records[node.image_record_index as usize];
            let opacity = (record.opacity * node.opacity).clamp(0.0, 1.0);
            if opacity <= 0.0 {
                continue;
            }
            items.push(FigmigImageLayoutItem {
                id: node.id,
                transform: node.transform,
                local_width: node.local_width,
                local_height: node.local_height,
                asset_ref_offset: record.asset_ref.offset,
                asset_ref_length: record.asset_ref.length,
                asset_url_offset: record.asset_url.offset,
                asset_url_length: record.asset_url.length,
                paint_transform: record.paint_transform,
                opacity,
                corner_radius: node.corner_radius,
                original_width: record.original_width,
                original_height: record.original_height,
                scale_mode: record.scale_mode,
                flags: record.flags,
            });
        }
        items.shrink_to_fit();
        Ok(items)
    }

    pub fn active_page_vector_sources(
        &self,
        page_index: usize,
    ) -> Result<Vec<NativeVectorPathSource>, String> {
        let page = self
            .pages
            .get(page_index)
            .ok_or_else(|| format!("page index {page_index} is out of bounds"))?;
        let mut sources = Vec::new();
        let mut resource_index = 0_u32;
        for node_index in &page.node_indices {
            let node = self.nodes[*node_index as usize];
            if !node.is_effectively_visible()
                || node.flags & NODE_VECTOR_ELIGIBLE == 0
                || node.vector_path_count == 0
            {
                continue;
            }
            let rgba8 = multiply_alpha(node.fill_rgba8, node.opacity);
            if rgba8 >> 24 == 0 {
                continue;
            }
            let start = node.vector_path_start as usize;
            let end = start + node.vector_path_count as usize;
            sources.reserve(node.vector_path_count as usize);
            for path in &self.vector_paths[start..end] {
                sources.push(NativeVectorPathSource {
                    resource_index,
                    transform: node.transform,
                    rgba8,
                    fill_rule: path.fill_rule,
                    svg_path: self.strings.get(path.svg_path).to_owned(),
                });
            }
            resource_index = resource_index.saturating_add(1);
        }
        Ok(sources)
    }

    pub fn allocation_bytes(&self) -> usize {
        self.nodes.capacity() * std::mem::size_of::<DocumentNode>()
            + self.text_records.capacity() * std::mem::size_of::<TextRecord>()
            + self.image_records.capacity() * std::mem::size_of::<ImageRecord>()
            + self.vector_paths.capacity() * std::mem::size_of::<VectorPathRecord>()
            + self.pages.capacity() * std::mem::size_of::<DocumentPage>()
            + self
                .pages
                .iter()
                .map(|page| page.node_indices.capacity() * std::mem::size_of::<u32>())
                .sum::<usize>()
            + self.strings.capacity_bytes()
    }
}

fn required_id<'a>(
    value: &'a Option<Cow<'a, str>>,
    kind: &str,
    index: usize,
) -> Result<&'a str, String> {
    value
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .ok_or_else(|| format!("manifest {kind} at index {index} is missing a non-empty id"))
}

fn collision_or_duplicate(kind: &str, left: &str, right: &str) -> String {
    if left == right {
        format!("manifest contains duplicate {kind} id `{right}`")
    } else {
        format!(
            "stable-id collision between {kind} ids `{left}` and `{right}`; refusing unsafe load"
        )
    }
}

struct DocumentArenas<'a> {
    nodes: &'a mut Vec<DocumentNode>,
    text_records: &'a mut Vec<TextRecord>,
    image_records: &'a mut Vec<ImageRecord>,
    vector_paths: &'a mut Vec<VectorPathRecord>,
    strings: &'a mut StringTable,
    id_to_node_index: &'a mut HashMap<u64, u32>,
    image_map: &'a HashMap<Cow<'a, str>, Cow<'a, str>>,
}

fn push_node(
    arenas: &mut DocumentArenas<'_>,
    page_id_to_index: &HashMap<u64, u32>,
    input: &NodeInput<'_>,
    default_page_id: Option<u64>,
    source_index: usize,
) -> Result<(), String> {
    let source_id = required_id(&input.id, "node", source_index)?;
    let id = stable_id(source_id);
    if let Some(existing) = arenas
        .id_to_node_index
        .insert(id, arenas.nodes.len() as u32)
    {
        let prior = arenas
            .strings
            .get(arenas.nodes[existing as usize].source_id);
        return Err(collision_or_duplicate("node", prior, source_id));
    }

    let source_span = arenas.strings.push(source_id)?;
    let name_span = arenas
        .strings
        .push(input.name.as_deref().unwrap_or(source_id))?;
    let order_position = arenas
        .strings
        .push(input.parent_position.as_deref().unwrap_or(""))?;
    let kind = NodeKind::parse(input.node_type.as_deref().unwrap_or_default());
    let explicit_page_id = input
        .page_id
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(stable_id);
    let mut page_id = explicit_page_id.or(default_page_id).unwrap_or(0);
    if page_id == 0 && kind == NodeKind::Canvas && page_id_to_index.contains_key(&id) {
        page_id = id;
    }
    let parent_id = input
        .parent_id
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(stable_id)
        .unwrap_or(0);
    let (bounds, transform, local_width, local_height) = node_geometry(input).unwrap_or_default();
    let fill = summarize_fill(&input.fills);
    let axis_aligned = transform.m01.abs() <= 0.000_01 && transform.m10.abs() <= 0.000_01;
    let render_class = if axis_aligned
        && kind.supports_analytic_fill()
        && fill.is_some()
        && bounds.width() > 0.0
        && bounds.height() > 0.0
    {
        if kind == NodeKind::Ellipse {
            RenderClass::AnalyticEllipse
        } else {
            RenderClass::AnalyticRectangle
        }
    } else {
        RenderClass::None
    };
    let mut flags = 0;
    if input.visible {
        flags |= NODE_LOCAL_VISIBLE;
    }
    if input.locked {
        flags |= NODE_LOCKED;
    }
    if input.clips_content {
        flags |= NODE_CLIPS_CONTENT;
    }
    if input.mask {
        flags |= NODE_MASK;
    }
    let layout_mode = input.layout_mode.as_deref().unwrap_or_default();
    let layout_is_active = matches!(layout_mode, "HORIZONTAL" | "VERTICAL" | "WRAP" | "GRID");
    let first_child_is_on_top = matches!(
        input.layout_canvas_stacking.as_deref(),
        Some("FIRST_ON_TOP") | Some("FIRST")
    ) || input.item_reverse_z_index;
    if layout_is_active && first_child_is_on_top {
        flags |= NODE_REVERSES_CHILD_PAINT;
    }
    let corner_radius = input
        .corner_radius
        .or_else(|| input.corner_radii.as_ref().map(CornerRadiiInput::minimum))
        .unwrap_or(0.0)
        .max(0.0);
    let text_record_index = if kind == NodeKind::Text {
        match (
            input.text.as_deref(),
            fill,
            input
                .font_size
                .filter(|value| value.is_finite() && *value > 0.0),
        ) {
            (Some(text), Some(fill_rgba8), Some(font_size)) => {
                let text_record_index = u32::try_from(arenas.text_records.len())
                    .map_err(|_| "native text record arena exceeds u32 indices".to_owned())?;
                let mut text_flags = 0;
                match input.text_auto_resize.as_deref() {
                    Some("WIDTH_AND_HEIGHT") => {
                        text_flags |= TEXT_AUTO_WIDTH | TEXT_AUTO_HEIGHT;
                    }
                    Some("HEIGHT") => text_flags |= TEXT_AUTO_HEIGHT,
                    _ => {}
                }
                let decoded_baseline_x = finite_metric(input.text_line_baseline_x);
                let decoded_baseline_y = finite_metric(input.text_line_baseline_y);
                let decoded_line_width = finite_metric(input.text_line_width);
                if decoded_baseline_x.is_some() {
                    text_flags |= TEXT_HAS_DECODED_BASELINE_X;
                }
                if decoded_baseline_y.is_some() {
                    text_flags |= TEXT_HAS_DECODED_BASELINE_Y;
                }
                if decoded_line_width.is_some() {
                    text_flags |= TEXT_HAS_DECODED_LINE_WIDTH;
                }
                arenas.text_records.push(TextRecord {
                    text: arenas.strings.push(text)?,
                    font_family: arenas
                        .strings
                        .push(input.font_family.as_deref().unwrap_or(".AppleSystemUIFont"))?,
                    font_style: arenas
                        .strings
                        .push(input.font_style.as_deref().unwrap_or(""))?,
                    fill_rgba8,
                    font_size,
                    line_height: normalized_text_metric(
                        input.line_height,
                        input.line_height_unit.as_deref(),
                        font_size,
                    ),
                    letter_spacing: normalized_text_metric(
                        input.letter_spacing,
                        input.letter_spacing_unit.as_deref(),
                        font_size,
                    ),
                    decoded_baseline_x: decoded_baseline_x.unwrap_or(0.0),
                    decoded_baseline_y: decoded_baseline_y.unwrap_or(0.0),
                    decoded_line_width: decoded_line_width.unwrap_or(0.0),
                    font_weight: input
                        .font_weight
                        .filter(|value| value.is_finite())
                        .unwrap_or(400.0)
                        .round()
                        .clamp(1.0, 1_000.0) as u16,
                    horizontal_alignment: horizontal_text_alignment(
                        input.text_align_horizontal.as_deref(),
                    ),
                    vertical_alignment: vertical_text_alignment(
                        input.text_align_vertical.as_deref(),
                    ),
                    flags: text_flags,
                });
                text_record_index
            }
            _ => NO_INDEX,
        }
    } else {
        NO_INDEX
    };
    let vector_path_start = u32::try_from(arenas.vector_paths.len())
        .map_err(|_| "native vector-path arena exceeds u32 indices".to_owned())?;
    for vector_path in &input.vector_paths {
        let Some(svg_path) = vector_path
            .svg_path
            .as_deref()
            .map(str::trim)
            .filter(|value| !value.is_empty())
        else {
            continue;
        };
        arenas.vector_paths.push(VectorPathRecord {
            svg_path: arenas.strings.push(svg_path)?,
            fill_rule: if vector_path.winding_rule.as_deref() == Some("NONZERO") {
                NativeVectorFillRule::NonZero
            } else {
                NativeVectorFillRule::EvenOdd
            },
        });
    }
    let vector_path_count = u32::try_from(arenas.vector_paths.len())
        .map_err(|_| "native vector-path arena exceeds u32 indices".to_owned())?
        - vector_path_start;
    let has_visible_stroke = input
        .strokes
        .iter()
        .any(|paint| paint.visible && paint.opacity > 0.0);
    let has_visible_effect = input.effects.iter().any(|effect| effect.visible);
    let has_safe_blend_mode = matches!(
        input.blend_mode.as_deref(),
        None | Some("NORMAL") | Some("PASS_THROUGH")
    );
    let mut image_record_index = NO_INDEX;
    if kind.supports_image_fill()
        && !has_visible_stroke
        && !has_visible_effect
        && has_safe_blend_mode
        && !input.mask
    {
        if let Some(paint) = conservative_image_paint(&input.fills) {
            let asset_ref = paint
                .image_ref
                .as_deref()
                .or(paint.image_hash.as_deref())
                .map(str::trim)
                .filter(|value| !value.is_empty());
            if let Some(asset_ref) = asset_ref {
                if let Some(asset_url) = arenas
                    .image_map
                    .get(asset_ref)
                    .map(|value| value.as_ref().trim())
                    .filter(|value| !value.is_empty())
                {
                    let scale_mode = match paint.image_scale_mode.as_deref() {
                        Some("STRETCH") | Some("CROP") => FIGMIG_IMAGE_SCALE_STRETCH,
                        _ => FIGMIG_IMAGE_SCALE_FILL,
                    };
                    let paint_transform = paint
                        .transform
                        .as_ref()
                        .map(TransformInput::ffi_value)
                        .unwrap_or_default();
                    let transform_is_safe = if scale_mode == FIGMIG_IMAGE_SCALE_STRETCH {
                        image_transform_is_simple_crop(paint_transform)
                    } else {
                        affine_is_identity(paint_transform)
                    };
                    if transform_is_safe {
                        image_record_index = u32::try_from(arenas.image_records.len())
                            .map_err(|_| "native image record arena exceeds u32 indices".to_owned())?;
                        arenas.image_records.push(ImageRecord {
                            asset_ref: arenas.strings.push(asset_ref)?,
                            asset_url: arenas.strings.push(asset_url)?,
                            paint_transform,
                            opacity: paint.opacity.clamp(0.0, 1.0),
                            original_width: paint.original_image_width.unwrap_or(0),
                            original_height: paint.original_image_height.unwrap_or(0),
                            scale_mode,
                            flags: 0,
                        });
                        flags |= NODE_IMAGE_ELIGIBLE;
                    }
                }
            }
        }
    }
    if kind == NodeKind::Vector
        && vector_path_count > 0
        && fill.is_some()
        && !has_visible_stroke
        && !has_visible_effect
        && has_safe_blend_mode
        && !input.mask
        && !input.clips_content
    {
        flags |= NODE_VECTOR_ELIGIBLE;
    }

    arenas.nodes.push(DocumentNode {
        id,
        parent_id,
        page_id,
        bounds,
        transform,
        local_width,
        local_height,
        source_id: source_span,
        name: name_span,
        order_position,
        parent_index: NO_INDEX,
        order_index: input.index.unwrap_or(source_index as u32),
        fill_rgba8: fill.unwrap_or(0),
        corner_radius,
        opacity: input.opacity.clamp(0.0, 1.0),
        kind,
        text_record_index,
        image_record_index,
        vector_path_start,
        vector_path_count,
        flags,
        render_class,
        _padding: 0,
    });
    Ok(())
}

fn propagate_page_ids(nodes: &mut [DocumentNode]) -> Result<(), String> {
    let mut states = vec![0_u8; nodes.len()];
    for start in 0..nodes.len() {
        if states[start] == 2 || nodes[start].page_id != 0 {
            states[start] = 2;
            continue;
        }
        let mut chain = Vec::new();
        let mut cursor = start;
        let inherited_page = loop {
            if nodes[cursor].page_id != 0 {
                break nodes[cursor].page_id;
            }
            if states[cursor] == 1 {
                return Err(format!(
                    "manifest parent cycle includes node id {}",
                    nodes[cursor].id
                ));
            }
            if states[cursor] == 2 {
                break nodes[cursor].page_id;
            }
            states[cursor] = 1;
            chain.push(cursor);
            let parent = nodes[cursor].parent_index;
            if parent == NO_INDEX {
                break 0;
            }
            cursor = parent as usize;
        };
        for index in chain.into_iter().rev() {
            nodes[index].page_id = inherited_page;
            states[index] = 2;
        }
    }
    Ok(())
}

fn propagate_visibility_and_opacity(nodes: &mut [DocumentNode]) -> Result<(), String> {
    let mut states = vec![0_u8; nodes.len()];
    for start in 0..nodes.len() {
        if states[start] == 2 {
            continue;
        }
        let mut chain = Vec::new();
        let mut cursor = start;
        let (mut parent_visible, mut parent_opacity) = loop {
            if states[cursor] == 1 {
                return Err(format!(
                    "manifest parent cycle includes node id {}",
                    nodes[cursor].id
                ));
            }
            if states[cursor] == 2 {
                break (
                    nodes[cursor].flags & NODE_EFFECTIVE_VISIBLE != 0,
                    nodes[cursor].opacity,
                );
            }
            states[cursor] = 1;
            chain.push(cursor);
            let parent = nodes[cursor].parent_index;
            if parent == NO_INDEX {
                break (true, 1.0);
            }
            cursor = parent as usize;
        };
        for index in chain.into_iter().rev() {
            let local_visible = nodes[index].flags & NODE_LOCAL_VISIBLE != 0;
            parent_visible &= local_visible;
            parent_opacity *= nodes[index].opacity;
            nodes[index].opacity = parent_opacity;
            if parent_visible {
                nodes[index].flags |= NODE_EFFECTIVE_VISIBLE;
            } else {
                nodes[index].flags &= !NODE_EFFECTIVE_VISIBLE;
            }
            states[index] = 2;
        }
    }
    Ok(())
}

fn compare_node_position(
    left_index: u32,
    right_index: u32,
    nodes: &[DocumentNode],
    strings: &StringTable,
) -> Ordering {
    let left = nodes[left_index as usize];
    let right = nodes[right_index as usize];
    let left_position = strings.get(left.order_position);
    let right_position = strings.get(right.order_position);
    let position_order = match (left_position.is_empty(), right_position.is_empty()) {
        (false, false) if left_position != right_position => left_position.cmp(right_position),
        (false, true) => Ordering::Less,
        (true, false) => Ordering::Greater,
        _ => Ordering::Equal,
    };
    position_order
        .then_with(|| left.order_index.cmp(&right.order_index))
        .then_with(|| left.bounds.min_y.total_cmp(&right.bounds.min_y))
        .then_with(|| left.bounds.min_x.total_cmp(&right.bounds.min_x))
        .then_with(|| left.id.cmp(&right.id))
}

/// Mirrors the web editor's ancestor-first render comparator without storing a
/// variable-length order path on every retained node. Direct children are
/// sorted once, reversed only for active Auto Layout parents that declare
/// FIRST_ON_TOP, then emitted by an iterative preorder traversal.
fn sort_page_nodes_in_paint_order(
    pages: &mut [DocumentPage],
    nodes: &[DocumentNode],
    strings: &StringTable,
) {
    let mut children = vec![Vec::<u32>::new(); nodes.len()];
    for (node_index, node) in nodes.iter().enumerate() {
        if node.parent_index != NO_INDEX
            && nodes[node.parent_index as usize].page_id == node.page_id
        {
            children[node.parent_index as usize].push(node_index as u32);
        }
    }
    for (parent_index, siblings) in children.iter_mut().enumerate() {
        if siblings.len() < 2 {
            continue;
        }
        siblings
            .sort_unstable_by(|left, right| compare_node_position(*left, *right, nodes, strings));
        if nodes[parent_index].flags & NODE_REVERSES_CHILD_PAINT != 0 {
            siblings.reverse();
        }
    }

    let mut stack = Vec::<u32>::new();
    let mut visited = vec![false; nodes.len()];
    for page in pages {
        let mut roots = page
            .node_indices
            .iter()
            .copied()
            .filter(|node_index| {
                let node = nodes[*node_index as usize];
                node.parent_index == NO_INDEX
                    || nodes[node.parent_index as usize].page_id != page.id
            })
            .collect::<Vec<_>>();
        roots.sort_unstable_by(|left, right| compare_node_position(*left, *right, nodes, strings));

        stack.clear();
        stack.extend(roots.iter().rev().copied());
        let mut ordered = Vec::with_capacity(page.node_indices.len());
        while let Some(node_index) = stack.pop() {
            let index = node_index as usize;
            if visited[index] || nodes[index].page_id != page.id {
                continue;
            }
            visited[index] = true;
            ordered.push(node_index);
            stack.extend(children[index].iter().rev().copied());
        }

        if ordered.len() != page.node_indices.len() {
            let mut remaining = page
                .node_indices
                .iter()
                .copied()
                .filter(|node_index| !visited[*node_index as usize])
                .collect::<Vec<_>>();
            remaining.sort_unstable_by(|left, right| {
                compare_node_position(*left, *right, nodes, strings)
            });
            ordered.extend(remaining);
        }
        page.node_indices = ordered;
    }
}

fn node_geometry(input: &NodeInput<'_>) -> Option<(FigmigBounds, FigmigAffineTransform, f32, f32)> {
    let width = input.local_width.or(input.width)?;
    let height = input.local_height.or(input.height)?;
    if !width.is_finite() || !height.is_finite() || width <= 0.0 || height <= 0.0 {
        return None;
    }
    if let Some(transform) = input.absolute_transform.as_ref() {
        return transform
            .bounds(width, height)
            .map(|bounds| (bounds, transform.ffi_value(), width, height));
    }
    let x = input.x.unwrap_or(0.0);
    let y = input.y.unwrap_or(0.0);
    let transform = FigmigAffineTransform {
        m02: x,
        m12: y,
        ..FigmigAffineTransform::default()
    };
    let bounds = FigmigBounds {
        min_x: x,
        min_y: y,
        max_x: x + width,
        max_y: y + height,
    };
    bounds
        .is_finite()
        .then_some((bounds, transform, width, height))
}

fn finite_metric(value: Option<f32>) -> Option<f32> {
    value.filter(|value| value.is_finite())
}

fn normalized_text_metric(value: Option<f32>, unit: Option<&str>, font_size: f32) -> f32 {
    let Some(value) = finite_metric(value) else {
        return 0.0;
    };
    match unit {
        Some("PERCENT") => value * font_size / 100.0,
        _ => value,
    }
}

fn horizontal_text_alignment(value: Option<&str>) -> u8 {
    match value {
        Some("CENTER") => 1,
        Some("RIGHT") | Some("TRAILING") => 2,
        Some("JUSTIFIED") => 3,
        _ => 0,
    }
}

fn vertical_text_alignment(value: Option<&str>) -> u8 {
    match value {
        Some("CENTER") => 1,
        Some("BOTTOM") => 2,
        _ => 0,
    }
}

fn summarize_fill(paints: &[PaintInput<'_>]) -> Option<u32> {
    let mut visible = paints
        .iter()
        .filter(|paint| paint.visible && paint.opacity > 0.0);
    let paint = visible.next()?;
    if visible.next().is_some() || paint.paint_type.as_deref() != Some("SOLID") {
        return None;
    }
    let color = paint.color.as_ref()?.rgba8()?;
    Some(multiply_alpha(color, paint.opacity))
}

fn conservative_image_paint<'a>(paints: &'a [PaintInput<'a>]) -> Option<&'a PaintInput<'a>> {
    let mut visible = paints
        .iter()
        .filter(|paint| paint.visible && paint.opacity > 0.0);
    let paint = visible.next()?;
    if visible.next().is_some()
        || paint.paint_type.as_deref() != Some("IMAGE")
        || !matches!(
            paint.image_scale_mode.as_deref(),
            None | Some("FILL") | Some("STRETCH") | Some("CROP")
        )
        || !matches!(paint.blend_mode.as_deref(), None | Some("NORMAL"))
        || paint
            .rotation
            .or(paint.image_transform_rotation)
            .is_some_and(|value| value.is_finite() && value.abs() > 0.001)
        || image_paint_has_adjustments(paint)
    {
        return None;
    }
    Some(paint)
}

fn image_paint_has_adjustments(paint: &PaintInput<'_>) -> bool {
    let nested = paint.image_adjustments.as_ref().is_some_and(|adjustments| {
        [
            adjustments.exposure,
            adjustments.contrast,
            adjustments.saturation,
            adjustments.temperature,
            adjustments.tint,
            adjustments.highlights,
            adjustments.shadows,
        ]
        .into_iter()
        .any(|value| value.is_finite() && value.abs() > 0.001)
    });
    nested
        || [
            paint.image_exposure,
            paint.image_contrast,
            paint.image_saturation,
            paint.image_temperature,
            paint.image_tint,
            paint.image_highlights,
            paint.image_shadows,
        ]
        .into_iter()
        .flatten()
        .any(|value| value.is_finite() && value.abs() > 0.001)
}

fn affine_is_identity(transform: FigmigAffineTransform) -> bool {
    (transform.m00 - 1.0).abs() <= 0.001
        && transform.m01.abs() <= 0.001
        && transform.m02.abs() <= 0.001
        && transform.m10.abs() <= 0.001
        && (transform.m11 - 1.0).abs() <= 0.001
        && transform.m12.abs() <= 0.001
}

fn image_transform_is_simple_crop(transform: FigmigAffineTransform) -> bool {
    transform.m00.is_finite()
        && transform.m11.is_finite()
        && transform.m02.is_finite()
        && transform.m12.is_finite()
        && transform.m00 > 0.000_001
        && transform.m11 > 0.000_001
        && transform.m01.abs() <= 0.000_001
        && transform.m10.abs() <= 0.000_001
}

fn multiply_alpha(rgba8: u32, opacity: f32) -> u32 {
    let alpha = ((rgba8 >> 24) & 0xff) as f32;
    let next = (alpha * opacity.clamp(0.0, 1.0)).round() as u32;
    (rgba8 & 0x00ff_ffff) | (next.min(255) << 24)
}

fn parse_css_color(value: &str) -> Option<u32> {
    let value = value.trim();
    if let Some(hex) = value.strip_prefix('#') {
        return match hex.len() {
            6 => u32::from_str_radix(hex, 16)
                .ok()
                .map(|rgb| 0xff00_0000 | rgb),
            8 => u32::from_str_radix(hex, 16)
                .ok()
                .map(|rgba| ((rgba & 0xff) << 24) | (rgba >> 8)),
            _ => None,
        };
    }
    let (function, body) = value.split_once('(')?;
    let body = body.strip_suffix(')')?;
    let channels = body.split(',').map(str::trim).collect::<Vec<_>>();
    if !matches!(function.trim(), "rgb" | "rgba") || channels.len() < 3 {
        return None;
    }
    let red = channels[0].parse::<f32>().ok()?.clamp(0.0, 255.0).round() as u32;
    let green = channels[1].parse::<f32>().ok()?.clamp(0.0, 255.0).round() as u32;
    let blue = channels[2].parse::<f32>().ok()?.clamp(0.0, 255.0).round() as u32;
    let alpha = channels
        .get(3)
        .and_then(|value| value.parse::<f32>().ok())
        .unwrap_or(1.0)
        .clamp(0.0, 1.0);
    Some(pack_rgba(red, green, blue, (alpha * 255.0).round() as u32))
}

fn pack_rgba(red: u32, green: u32, blue: u32, alpha: u32) -> u32 {
    (alpha.min(255) << 24) | (red.min(255) << 16) | (green.min(255) << 8) | blue.min(255)
}

fn stable_id(value: &str) -> u64 {
    let mut hash = 0xcbf2_9ce4_8422_2325_u64;
    for byte in value.as_bytes() {
        hash ^= u64::from(*byte);
        hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
    }
    if hash == 0 {
        1
    } else {
        hash
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ManifestInput<'a> {
    #[serde(default)]
    schema_version: Option<u64>,
    #[serde(default)]
    manifest_version: Option<u64>,
    #[serde(default, borrow)]
    pages: Vec<PageInput<'a>>,
    #[serde(default, borrow)]
    nodes: Vec<NodeInput<'a>>,
    #[serde(default, borrow)]
    image_map: HashMap<Cow<'a, str>, Cow<'a, str>>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PageInput<'a> {
    #[serde(default, borrow)]
    id: Option<Cow<'a, str>>,
    #[serde(default, borrow)]
    name: Option<Cow<'a, str>>,
    #[serde(default)]
    node_count: Option<usize>,
    #[serde(default, borrow)]
    background_color: Option<Cow<'a, str>>,
    #[serde(default, borrow)]
    nodes: Vec<NodeInput<'a>>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct NodeInput<'a> {
    #[serde(default, borrow)]
    id: Option<Cow<'a, str>>,
    #[serde(default, borrow)]
    name: Option<Cow<'a, str>>,
    #[serde(default, rename = "type", borrow)]
    node_type: Option<Cow<'a, str>>,
    #[serde(default, borrow)]
    page_id: Option<Cow<'a, str>>,
    #[serde(default, borrow)]
    parent_id: Option<Cow<'a, str>>,
    #[serde(default)]
    index: Option<u32>,
    #[serde(default, borrow)]
    parent_position: Option<Cow<'a, str>>,
    #[serde(default = "default_true")]
    visible: bool,
    #[serde(default)]
    locked: bool,
    #[serde(default = "default_opacity")]
    opacity: f32,
    #[serde(default)]
    mask: bool,
    #[serde(default)]
    clips_content: bool,
    #[serde(default)]
    x: Option<f32>,
    #[serde(default)]
    y: Option<f32>,
    #[serde(default)]
    width: Option<f32>,
    #[serde(default)]
    height: Option<f32>,
    #[serde(default)]
    local_width: Option<f32>,
    #[serde(default)]
    local_height: Option<f32>,
    #[serde(default)]
    absolute_transform: Option<TransformInput>,
    #[serde(default, borrow)]
    fills: Vec<PaintInput<'a>>,
    #[serde(default, borrow)]
    strokes: Vec<PaintInput<'a>>,
    #[serde(default)]
    effects: Vec<EffectInput>,
    #[serde(default, borrow)]
    blend_mode: Option<Cow<'a, str>>,
    #[serde(default, borrow)]
    layout_mode: Option<Cow<'a, str>>,
    #[serde(default, borrow)]
    layout_canvas_stacking: Option<Cow<'a, str>>,
    #[serde(default)]
    item_reverse_z_index: bool,
    #[serde(default, borrow)]
    vector_paths: Vec<VectorPathInput<'a>>,
    #[serde(default)]
    corner_radius: Option<f32>,
    #[serde(default)]
    corner_radii: Option<CornerRadiiInput>,
    #[serde(default, borrow)]
    text: Option<Cow<'a, str>>,
    #[serde(default, borrow)]
    font_family: Option<Cow<'a, str>>,
    #[serde(default, borrow)]
    font_style: Option<Cow<'a, str>>,
    #[serde(default)]
    font_weight: Option<f32>,
    #[serde(default)]
    font_size: Option<f32>,
    #[serde(default)]
    line_height: Option<f32>,
    #[serde(default, borrow)]
    line_height_unit: Option<Cow<'a, str>>,
    #[serde(default)]
    letter_spacing: Option<f32>,
    #[serde(default, borrow)]
    letter_spacing_unit: Option<Cow<'a, str>>,
    #[serde(default, borrow)]
    text_align_horizontal: Option<Cow<'a, str>>,
    #[serde(default, borrow)]
    text_align_vertical: Option<Cow<'a, str>>,
    #[serde(default, borrow)]
    text_auto_resize: Option<Cow<'a, str>>,
    #[serde(default)]
    text_line_baseline_x: Option<f32>,
    #[serde(default)]
    text_line_baseline_y: Option<f32>,
    #[serde(default)]
    text_line_width: Option<f32>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PaintInput<'a> {
    #[serde(default, rename = "type", borrow)]
    paint_type: Option<Cow<'a, str>>,
    #[serde(default = "default_true")]
    visible: bool,
    #[serde(default = "default_opacity")]
    opacity: f32,
    #[serde(default, borrow)]
    color: Option<ColorInput<'a>>,
    #[serde(default, borrow)]
    image_hash: Option<Cow<'a, str>>,
    #[serde(default, borrow)]
    image_ref: Option<Cow<'a, str>>,
    #[serde(default, borrow)]
    image_scale_mode: Option<Cow<'a, str>>,
    #[serde(default)]
    transform: Option<TransformInput>,
    #[serde(default)]
    original_image_width: Option<u32>,
    #[serde(default)]
    original_image_height: Option<u32>,
    #[serde(default)]
    rotation: Option<f32>,
    #[serde(default)]
    image_transform_rotation: Option<f32>,
    #[serde(default, borrow)]
    blend_mode: Option<Cow<'a, str>>,
    #[serde(default)]
    image_adjustments: Option<ImageAdjustmentsInput>,
    #[serde(default)]
    image_exposure: Option<f32>,
    #[serde(default)]
    image_contrast: Option<f32>,
    #[serde(default)]
    image_saturation: Option<f32>,
    #[serde(default)]
    image_temperature: Option<f32>,
    #[serde(default)]
    image_tint: Option<f32>,
    #[serde(default)]
    image_highlights: Option<f32>,
    #[serde(default)]
    image_shadows: Option<f32>,
}

#[derive(Deserialize, Default)]
struct ImageAdjustmentsInput {
    #[serde(default)]
    exposure: f32,
    #[serde(default)]
    contrast: f32,
    #[serde(default)]
    saturation: f32,
    #[serde(default)]
    temperature: f32,
    #[serde(default)]
    tint: f32,
    #[serde(default)]
    highlights: f32,
    #[serde(default)]
    shadows: f32,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct VectorPathInput<'a> {
    #[serde(default, borrow)]
    svg_path: Option<Cow<'a, str>>,
    #[serde(default, borrow)]
    winding_rule: Option<Cow<'a, str>>,
}

#[derive(Deserialize)]
struct EffectInput {
    #[serde(default = "default_true")]
    visible: bool,
}

#[derive(Deserialize)]
#[serde(untagged)]
enum ColorInput<'a> {
    Css(#[serde(borrow)] Cow<'a, str>),
    Channels(ColorChannels),
}

impl ColorInput<'_> {
    fn rgba8(&self) -> Option<u32> {
        match self {
            Self::Css(value) => parse_css_color(value),
            Self::Channels(value) => Some(value.rgba8()),
        }
    }
}

#[derive(Deserialize)]
struct ColorChannels {
    r: f32,
    g: f32,
    b: f32,
    #[serde(default = "default_opacity")]
    a: f32,
}

impl ColorChannels {
    fn rgba8(&self) -> u32 {
        let scale = if self.r.max(self.g).max(self.b) <= 1.0 {
            255.0
        } else {
            1.0
        };
        pack_rgba(
            (self.r * scale).clamp(0.0, 255.0).round() as u32,
            (self.g * scale).clamp(0.0, 255.0).round() as u32,
            (self.b * scale).clamp(0.0, 255.0).round() as u32,
            (self.a.clamp(0.0, 1.0) * 255.0).round() as u32,
        )
    }
}

#[derive(Clone, Copy, Deserialize)]
struct TransformInput {
    m00: f32,
    m01: f32,
    m02: f32,
    m10: f32,
    m11: f32,
    m12: f32,
}

impl TransformInput {
    fn ffi_value(&self) -> FigmigAffineTransform {
        FigmigAffineTransform {
            m00: self.m00,
            m01: self.m01,
            m02: self.m02,
            m10: self.m10,
            m11: self.m11,
            m12: self.m12,
        }
    }

    fn bounds(&self, width: f32, height: f32) -> Option<FigmigBounds> {
        let corners = [(0.0, 0.0), (width, 0.0), (0.0, height), (width, height)];
        let mut bounds = FigmigBounds::empty();
        for (x, y) in corners {
            let world_x = self.m00 * x + self.m01 * y + self.m02;
            let world_y = self.m10 * x + self.m11 * y + self.m12;
            if !world_x.is_finite() || !world_y.is_finite() {
                return None;
            }
            bounds.min_x = bounds.min_x.min(world_x);
            bounds.min_y = bounds.min_y.min(world_y);
            bounds.max_x = bounds.max_x.max(world_x);
            bounds.max_y = bounds.max_y.max(world_y);
        }
        bounds.is_finite().then_some(bounds)
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CornerRadiiInput {
    #[serde(default)]
    top_left: f32,
    #[serde(default)]
    top_right: f32,
    #[serde(default)]
    bottom_right: f32,
    #[serde(default)]
    bottom_left: f32,
}

impl CornerRadiiInput {
    fn minimum(&self) -> f32 {
        self.top_left
            .min(self.top_right)
            .min(self.bottom_right)
            .min(self.bottom_left)
    }
}

const fn default_true() -> bool {
    true
}

const fn default_opacity() -> f32 {
    1.0
}

#[cfg(test)]
mod tests {
    use super::*;

    const MANIFEST: &[u8] = br##"{
      "schemaVersion":1,
      "pages":[{"id":"0:1","name":"Page","topLevelIds":["1:1"]}],
      "nodes":[
        {"id":"0:1","type":"CANVAS","name":"Page"},
        {"id":"1:1","pageId":"0:1","parentId":"0:1","type":"FRAME","name":"Card",
         "width":100,"height":80,"absoluteTransform":{"m00":1,"m01":0,"m02":12,"m10":0,"m11":1,"m12":20},
         "fills":[{"type":"SOLID","color":"rgba(255, 0, 128, 0.5)"}],"cornerRadius":8},
        {"id":"1:2","pageId":"0:1","parentId":"1:1","type":"TEXT","name":"Label",
         "x":20,"y":30,"width":20,"height":10,"text":"Hi","fontFamily":"Inter",
         "fontStyle":"Medium","fontWeight":500,"fontSize":14,"lineHeight":20,
         "lineHeightUnit":"PIXELS","letterSpacing":10,"letterSpacingUnit":"PERCENT",
         "textAlignHorizontal":"CENTER","textAlignVertical":"TOP","textAutoResize":"HEIGHT",
         "textLineBaselineX":0.25,"textLineBaselineY":15.09,"textLineWidth":18.5,
         "fills":[{"type":"SOLID","color":"#ffffff"}]},
        {"id":"1:3","pageId":"0:1","parentId":"0:1","type":"VECTOR","name":"Triangle",
         "localWidth":10,"localHeight":10,"absoluteTransform":{"m00":1,"m01":0,"m02":50,"m10":0,"m11":1,"m12":60},
         "fills":[{"type":"SOLID","color":"#00ff00"}],
         "vectorPaths":[{"windingRule":"NONZERO","svgPath":"M 0 0 L 10 0 L 5 10 Z"}]}
      ],
      "imageMap":{}
    }"##;

    #[test]
    fn typed_ingest_builds_compact_graph_and_analytic_scene() {
        let graph = DocumentGraph::parse(MANIFEST).unwrap();
        assert_eq!(graph.pages.len(), 1);
        assert_eq!(graph.nodes.len(), 4);
        assert_eq!(graph.pages[0].node_indices.len(), 4);
        assert_eq!(graph.strings.get(graph.pages[0].name), "Page");
        let items = graph.active_page_items(0).unwrap();
        assert_eq!(items.len(), 1);
        assert_eq!(items[0].x, 12.0);
        assert_eq!(items[0].y, 20.0);
        assert_eq!(items[0].width, 100.0);
        assert_eq!(items[0].height, 80.0);
        assert_eq!(items[0].corner_radius, 8.0);
        let text_items = graph.active_page_text_layout_items(0).unwrap();
        assert_eq!(text_items.len(), 1);
        let text = text_items[0];
        assert_eq!(
            graph.strings.get(StringSpan {
                offset: text.text_offset,
                length: text.text_length,
            }),
            "Hi"
        );
        assert_eq!(text.transform.m02, 20.0);
        assert_eq!(text.transform.m12, 30.0);
        assert_eq!(text.font_size, 14.0);
        assert_eq!(text.line_height, 20.0);
        assert_eq!(text.letter_spacing, 1.4);
        assert_eq!(text.decoded_baseline_y, 15.09);
        assert_eq!(text.horizontal_alignment, 1);
        assert_eq!(text.flags & TEXT_AUTO_HEIGHT, TEXT_AUTO_HEIGHT);
        let vector_sources = graph.active_page_vector_sources(0).unwrap();
        assert_eq!(vector_sources.len(), 1);
        assert_eq!(vector_sources[0].svg_path, "M 0 0 L 10 0 L 5 10 Z");
        assert_eq!(graph.unsupported_visible_node_count, 2);
    }

    #[test]
    fn rejects_parent_cycles() {
        let input = br#"{"schemaVersion":1,"pages":[{"id":"p"}],"nodes":[{"id":"a","pageId":"p","parentId":"b","type":"FRAME"},{"id":"b","pageId":"p","parentId":"a","type":"FRAME"}],"imageMap":{}}"#;
        assert!(DocumentGraph::parse(input)
            .unwrap_err()
            .contains("parent cycle"));
    }

    #[test]
    fn css_color_contract_matches_metal_packing() {
        assert_eq!(parse_css_color("rgba(255, 0, 128, 0.5)"), Some(0x80ff_0080));
        assert_eq!(parse_css_color("#336699"), Some(0xff33_6699));
        assert_eq!(parse_css_color("#33669980"), Some(0x8033_6699));
    }

    #[test]
    fn paint_order_is_ancestor_first_and_honors_auto_layout_first_on_top() {
        let input = br##"{
          "schemaVersion":1,
          "pages":[{"id":"p","name":"Page"}],
          "nodes":[
            {"id":"p","type":"CANVAS"},
            {"id":"frame","pageId":"p","parentId":"p","index":0,"type":"FRAME",
             "layoutMode":"HORIZONTAL","layoutCanvasStacking":"FIRST_ON_TOP"},
            {"id":"first","pageId":"p","parentId":"frame","index":0,"type":"RECTANGLE",
             "x":0,"y":0,"width":20,"height":20,
             "fills":[{"type":"SOLID","color":"#ff0000"}]},
            {"id":"second","pageId":"p","parentId":"frame","index":1,"type":"VECTOR",
             "localWidth":20,"localHeight":20,
             "absoluteTransform":{"m00":1,"m01":0,"m02":0,"m10":0,"m11":1,"m12":0},
             "fills":[{"type":"SOLID","color":"#0000ff"}],
             "vectorPaths":[{"svgPath":"M0 0L20 0L10 20Z"}]},
            {"id":"after","pageId":"p","parentId":"p","index":1,"type":"TEXT",
             "x":0,"y":0,"width":20,"height":20,"text":"A","fontSize":12,
             "fills":[{"type":"SOLID","color":"#ffffff"}]}
          ],"imageMap":{}
        }"##;
        let graph = DocumentGraph::parse(input).unwrap();
        let ordered_ids = graph.pages[0]
            .node_indices
            .iter()
            .map(|index| graph.strings.get(graph.nodes[*index as usize].source_id))
            .collect::<Vec<_>>();
        assert_eq!(ordered_ids, ["p", "frame", "second", "first", "after"]);
        let paint_kinds = graph
            .active_page_paint_items(0)
            .unwrap()
            .into_iter()
            .map(|item| item.kind)
            .collect::<Vec<_>>();
        assert_eq!(
            paint_kinds,
            [
                FIGMIG_PAINT_KIND_VECTOR,
                FIGMIG_PAINT_KIND_ANALYTIC,
                FIGMIG_PAINT_KIND_TEXT,
            ]
        );
    }

    #[test]
    fn conservative_image_fill_retains_digest_asset_and_uv_contract() {
        let input = br##"{
          "schemaVersion":1,"pages":[{"id":"p","name":"Page"}],
          "nodes":[
            {"id":"p","type":"CANVAS"},
            {"id":"image","pageId":"p","parentId":"p","type":"RECTANGLE",
             "localWidth":120,"localHeight":80,
             "absoluteTransform":{"m00":1,"m01":0,"m02":10,"m10":0,"m11":1,"m12":20},
             "cornerRadius":12,
             "fills":[{"type":"IMAGE","imageRef":"digest","imageScaleMode":"FILL",
               "originalImageWidth":240,"originalImageHeight":240,
               "transform":{"m00":1,"m01":0,"m02":0,"m10":0,"m11":1,"m12":0}}]}
          ],"imageMap":{"digest":"file:///tmp/digest.png"}
        }"##;
        let graph = DocumentGraph::parse(input).unwrap();
        let paint = graph.active_page_paint_items(0).unwrap();
        assert_eq!(paint.len(), 1);
        assert_eq!(paint[0].kind, FIGMIG_PAINT_KIND_IMAGE);
        let images = graph.active_page_image_layout_items(0).unwrap();
        assert_eq!(images.len(), 1);
        assert_eq!(images[0].local_width, 120.0);
        assert_eq!(images[0].corner_radius, 12.0);
        assert_eq!(images[0].original_width, 240);
        assert_eq!(images[0].scale_mode, FIGMIG_IMAGE_SCALE_FILL);
        assert_eq!(
            graph.strings.get(StringSpan {
                offset: images[0].asset_ref_offset,
                length: images[0].asset_ref_length,
            }),
            "digest"
        );
    }
}
