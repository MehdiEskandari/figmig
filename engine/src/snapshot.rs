// FILE: snapshot.rs
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct DocumentSummary {
    pub source_file: String,
    pub manifest_url: String,
    pub page_count: usize,
    pub node_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct RectSnapshot {
    pub x: f32,
    pub y: f32,
    pub w: f32,
    pub h: f32,
}

impl RectSnapshot {
    pub fn normalized(&self) -> Self {
        Self {
            x: self.x,
            y: self.y,
            w: self.w.max(0.01),
            h: self.h.max(0.01),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub enum PaintedRectFillKind {
    #[default]
    Solid,
    Image,
    LinearGradient,
    DropShadow,
    BackgroundBlur,
    InnerShadow,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum PaintedRectShapeKind {
    #[default]
    Rect,
    Ellipse,
}

#[derive(Debug, Clone, Serialize, Default, PartialEq, Eq)]
pub enum StrokeAlign {
    #[default]
    Center,
    Inside,
    Outside,
}

impl<'de> Deserialize<'de> for StrokeAlign {
    fn deserialize<D>(deserializer: D) -> Result<Self, D::Error>
    where
        D: serde::Deserializer<'de>,
    {
        let value = String::deserialize(deserializer)?;
        Ok(match value.as_str() {
            "INSIDE" | "inside" | "Inside" => Self::Inside,
            "OUTSIDE" | "outside" | "Outside" => Self::Outside,
            _ => Self::Center,
        })
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct PaintedRectSnapshot {
    pub x: f32,
    pub y: f32,
    pub w: f32,
    pub h: f32,
    #[serde(default)]
    pub draw_order: u32,
    #[serde(default)]
    pub shape_kind: PaintedRectShapeKind,
    #[serde(default)]
    pub fill_kind: PaintedRectFillKind,
    #[serde(default = "zero_color")]
    pub fill_color: [f32; 4],
    #[serde(default)]
    pub image_id: u32,
    #[serde(default = "default_image_opacity")]
    pub image_opacity: f32,
    #[serde(default)]
    pub uv_min: [f32; 2],
    #[serde(default = "default_uv_max")]
    pub uv_max: [f32; 2],
    #[serde(default)]
    pub gradient_id: u32,
    #[serde(default = "default_gradient_point_start")]
    pub gradient_from: [f32; 2],
    #[serde(default = "default_gradient_point_end")]
    pub gradient_to: [f32; 2],
    #[serde(default = "zero_color")]
    pub gradient_color0: [f32; 4],
    #[serde(default = "zero_color")]
    pub gradient_color1: [f32; 4],
    #[serde(default = "default_gradient_stops")]
    pub gradient_stops: [f32; 2],
    #[serde(default)]
    pub gradient_stop_count: u8,
    #[serde(default)]
    pub gradient_stop_colors: Vec<f32>,
    #[serde(default)]
    pub gradient_stop_offsets: Vec<f32>,
    #[serde(default)]
    pub gradient_kind: f32,
    #[serde(default = "default_gradient_scale_y")]
    pub gradient_scale_y: f32,
    #[serde(default)]
    pub gradient_angle: f32,
    #[serde(default)]
    pub gradient_transform: Vec<f32>,
    #[serde(default = "zero_color")]
    pub stroke_color: [f32; 4],
    #[serde(default)]
    pub stroke_width: f32,
    #[serde(default)]
    pub stroke_align: StrokeAlign,
    #[serde(default)]
    pub corner_radius: f32,
    #[serde(default)]
    pub rotation: f32,
    #[serde(default)]
    pub shadow_inner: [f32; 4],
    #[serde(default)]
    pub shadow_sigma: f32,
    #[serde(default)]
    pub shadow_corner: f32,
    #[serde(default = "zero_color")]
    pub shadow_color: [f32; 4],
    #[serde(default)]
    pub blend_mode: String,
    #[serde(default)]
    pub clip_rect: Option<RectSnapshot>,
}

impl PaintedRectSnapshot {
    pub fn normalized(&self) -> Self {
        let w = self.w.max(0.01);
        let h = self.h.max(0.01);
        Self {
            x: self.x,
            y: self.y,
            w,
            h,
            draw_order: self.draw_order,
            shape_kind: self.shape_kind.clone(),
            fill_kind: self.fill_kind.clone(),
            fill_color: normalize_color(self.fill_color),
            image_id: self.image_id,
            image_opacity: self.image_opacity.clamp(0.0, 1.0),
            uv_min: [
                self.uv_min[0].clamp(0.0, 1.0),
                self.uv_min[1].clamp(0.0, 1.0),
            ],
            uv_max: [
                self.uv_max[0].clamp(0.0, 1.0),
                self.uv_max[1].clamp(0.0, 1.0),
            ],
            gradient_id: self.gradient_id,
            gradient_from: [
                self.gradient_from[0].clamp(-4.0, 4.0),
                self.gradient_from[1].clamp(-4.0, 4.0),
            ],
            gradient_to: [
                self.gradient_to[0].clamp(-4.0, 4.0),
                self.gradient_to[1].clamp(-4.0, 4.0),
            ],
            gradient_color0: [
                self.gradient_color0[0].clamp(0.0, 1.0),
                self.gradient_color0[1].clamp(0.0, 1.0),
                self.gradient_color0[2].clamp(0.0, 1.0),
                self.gradient_color0[3].clamp(0.0, 1.0),
            ],
            gradient_color1: [
                self.gradient_color1[0].clamp(0.0, 1.0),
                self.gradient_color1[1].clamp(0.0, 1.0),
                self.gradient_color1[2].clamp(0.0, 1.0),
                self.gradient_color1[3].clamp(0.0, 1.0),
            ],
            gradient_stops: normalize_gradient_stops(self.gradient_stops),
            gradient_stop_count: normalize_gradient_stop_count(
                self.gradient_stop_count,
                self.gradient_stop_colors.len(),
                self.gradient_stop_offsets.len(),
            ),
            gradient_stop_colors: normalize_gradient_stop_colors(&self.gradient_stop_colors),
            gradient_stop_offsets: normalize_gradient_stop_offsets(&self.gradient_stop_offsets),
            gradient_kind: self.gradient_kind.round().clamp(0.0, 3.0),
            gradient_scale_y: self.gradient_scale_y.clamp(0.0001, 100.0),
            gradient_angle: normalize_rotation_degrees(self.gradient_angle),
            gradient_transform: normalize_gradient_transform(&self.gradient_transform),
            stroke_color: [
                self.stroke_color[0].clamp(0.0, 1.0),
                self.stroke_color[1].clamp(0.0, 1.0),
                self.stroke_color[2].clamp(0.0, 1.0),
                self.stroke_color[3].clamp(0.0, 1.0),
            ],
            stroke_width: self.stroke_width.max(0.0),
            stroke_align: self.stroke_align.clone(),
            corner_radius: self.corner_radius.max(0.0).min(w.min(h) * 0.5),
            rotation: normalize_rotation_degrees(self.rotation),
            shadow_inner: self.shadow_inner,
            shadow_sigma: self.shadow_sigma.max(0.0),
            shadow_corner: self.shadow_corner.max(0.0),
            shadow_color: [
                self.shadow_color[0].clamp(0.0, 1.0),
                self.shadow_color[1].clamp(0.0, 1.0),
                self.shadow_color[2].clamp(0.0, 1.0),
                self.shadow_color[3].clamp(0.0, 1.0),
            ],
            blend_mode: normalize_blend_mode(&self.blend_mode),
            clip_rect: self.clip_rect.as_ref().map(|rect| rect.normalized()),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct InteractionNodeSnapshot {
    #[serde(default)]
    pub source_id: String,
    #[serde(default)]
    pub rect: RectSnapshot,
    #[serde(default)]
    pub sort_order: i32,
}

impl InteractionNodeSnapshot {
    pub fn normalized(&self) -> Self {
        Self {
            source_id: self.source_id.clone(),
            rect: RectSnapshot {
                x: self.rect.x,
                y: self.rect.y,
                w: self.rect.w.max(0.01),
                h: self.rect.h.max(0.01),
            },
            sort_order: self.sort_order,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct IndexedInteractionNodePatch {
    pub index: usize,
    pub node: InteractionNodeSnapshot,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct QuerySceneSnapshotPatch {
    #[serde(default)]
    pub expected_page_id: String,
    #[serde(default)]
    pub expected_interaction_node_count: usize,
    #[serde(default)]
    pub expected_frame_label_node_count: usize,
    #[serde(default)]
    pub interaction_node_patches: Vec<IndexedInteractionNodePatch>,
    #[serde(default)]
    pub selected_rect: Option<RectSnapshot>,
    #[serde(default)]
    pub hovered_rect: Option<RectSnapshot>,
    #[serde(default)]
    pub selected_stroke_color: Option<[f32; 4]>,
    #[serde(default)]
    pub selected_corner_radius: f32,
    #[serde(default)]
    pub hovered_corner_radius: f32,
    #[serde(default)]
    pub show_selection_handles: bool,
    #[serde(default)]
    pub selection_handle_mode: String,
    #[serde(default)]
    pub viewport_cull_rect: Option<RectSnapshot>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct TextQuadSnapshot {
    pub x: f32,
    pub y: f32,
    pub w: f32,
    pub h: f32,
    #[serde(default)]
    pub draw_order: u32,
    #[serde(default)]
    pub texture_id: u32,
    #[serde(default = "default_image_opacity")]
    pub opacity: f32,
    #[serde(default)]
    pub uv_min: [f32; 2],
    #[serde(default = "default_uv_max")]
    pub uv_max: [f32; 2],
    #[serde(default)]
    pub blend_mode: String,
    #[serde(default)]
    pub clip_rect: Option<RectSnapshot>,
}

impl TextQuadSnapshot {
    pub fn normalized(&self) -> Self {
        Self {
            x: self.x,
            y: self.y,
            w: self.w.max(0.01),
            h: self.h.max(0.01),
            draw_order: self.draw_order,
            texture_id: self.texture_id,
            opacity: self.opacity.clamp(0.0, 1.0),
            uv_min: [
                self.uv_min[0].clamp(0.0, 1.0),
                self.uv_min[1].clamp(0.0, 1.0),
            ],
            uv_max: [
                self.uv_max[0].clamp(0.0, 1.0),
                self.uv_max[1].clamp(0.0, 1.0),
            ],
            blend_mode: normalize_blend_mode(&self.blend_mode),
            clip_rect: self.clip_rect.as_ref().map(|rect| rect.normalized()),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct TextGlyphSnapshot {
    pub x: f32,
    pub y: f32,
    pub w: f32,
    pub h: f32,
    #[serde(default)]
    pub draw_order: u32,
    #[serde(default)]
    pub texture_id: u32,
    #[serde(default = "zero_color")]
    pub color: [f32; 4],
    #[serde(default)]
    pub uv_min: [f32; 2],
    #[serde(default = "default_uv_max")]
    pub uv_max: [f32; 2],
    #[serde(default = "default_text_glyph_sdf_range")]
    pub sdf_range: f32,
    #[serde(default)]
    pub blend_mode: String,
    #[serde(default)]
    pub clip_rect: Option<RectSnapshot>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct VectorTriangleSnapshot {
    pub x0: f32,
    pub y0: f32,
    pub x1: f32,
    pub y1: f32,
    pub x2: f32,
    pub y2: f32,
    #[serde(default)]
    pub draw_order: u32,
    #[serde(default = "zero_color")]
    pub fill_color: [f32; 4],
    #[serde(default = "zero_color")]
    pub fill_color0: [f32; 4],
    #[serde(default = "zero_color")]
    pub fill_color1: [f32; 4],
    #[serde(default = "zero_color")]
    pub fill_color2: [f32; 4],
    #[serde(default)]
    pub blend_mode: String,
    #[serde(default)]
    pub clip_rect: Option<RectSnapshot>,
}

impl VectorTriangleSnapshot {
    pub fn normalized(&self) -> Self {
        Self {
            x0: self.x0,
            y0: self.y0,
            x1: self.x1,
            y1: self.y1,
            x2: self.x2,
            y2: self.y2,
            draw_order: self.draw_order,
            fill_color: normalize_color(self.fill_color),
            fill_color0: normalize_color_or_fallback(self.fill_color0, self.fill_color),
            fill_color1: normalize_color_or_fallback(self.fill_color1, self.fill_color),
            fill_color2: normalize_color_or_fallback(self.fill_color2, self.fill_color),
            blend_mode: normalize_blend_mode(&self.blend_mode),
            clip_rect: self.clip_rect.as_ref().map(|rect| rect.normalized()),
        }
    }
}

impl TextGlyphSnapshot {
    pub fn normalized(&self) -> Self {
        Self {
            x: self.x,
            y: self.y,
            w: self.w.max(0.01),
            h: self.h.max(0.01),
            draw_order: self.draw_order,
            texture_id: self.texture_id,
            color: [
                self.color[0].clamp(0.0, 1.0),
                self.color[1].clamp(0.0, 1.0),
                self.color[2].clamp(0.0, 1.0),
                self.color[3].clamp(0.0, 1.0),
            ],
            uv_min: [
                self.uv_min[0].clamp(0.0, 1.0),
                self.uv_min[1].clamp(0.0, 1.0),
            ],
            uv_max: [
                self.uv_max[0].clamp(0.0, 1.0),
                self.uv_max[1].clamp(0.0, 1.0),
            ],
            sdf_range: self.sdf_range.max(0.001),
            blend_mode: normalize_blend_mode(&self.blend_mode),
            clip_rect: self.clip_rect.as_ref().map(|rect| rect.normalized()),
        }
    }
}

fn zero_color() -> [f32; 4] {
    [0.0, 0.0, 0.0, 0.0]
}

fn default_selected_stroke_color() -> [f32; 4] {
    [0.2471, 0.5412, 0.8863, 1.0]
}

fn normalize_color(color: [f32; 4]) -> [f32; 4] {
    [
        color[0].clamp(0.0, 1.0),
        color[1].clamp(0.0, 1.0),
        color[2].clamp(0.0, 1.0),
        color[3].clamp(0.0, 1.0),
    ]
}

fn normalize_color_or_fallback(color: [f32; 4], fallback: [f32; 4]) -> [f32; 4] {
    let normalized = normalize_color(color);
    if normalized[3] > 0.0 {
        normalized
    } else {
        normalize_color(fallback)
    }
}

fn default_image_opacity() -> f32 {
    1.0
}

fn normalize_rotation_degrees(value: f32) -> f32 {
    if !value.is_finite() {
        return 0.0;
    }
    let normalized = value.rem_euclid(360.0);
    if normalized > 180.0 {
        normalized - 360.0
    } else {
        normalized
    }
}

fn normalize_blend_mode(value: &str) -> String {
    let mode = value.trim().to_ascii_uppercase();
    match mode.as_str() {
        "" | "NORMAL" | "PASS_THROUGH" => String::new(),
        _ => mode,
    }
}

fn default_uv_max() -> [f32; 2] {
    [1.0, 1.0]
}

fn default_text_glyph_sdf_range() -> f32 {
    8.0
}

fn default_gradient_point_start() -> [f32; 2] {
    [0.0, 0.5]
}

fn default_gradient_point_end() -> [f32; 2] {
    [1.0, 0.5]
}

fn default_gradient_stops() -> [f32; 2] {
    [0.0, 1.0]
}

fn default_gradient_scale_y() -> f32 {
    1.0
}

fn default_true() -> bool {
    true
}

fn normalize_gradient_stops(stops: [f32; 2]) -> [f32; 2] {
    let start = stops[0].clamp(0.0, 1.0);
    let end = stops[1].clamp(0.0, 1.0);
    if end < start {
        [end, start]
    } else {
        [start, end]
    }
}

fn normalize_gradient_stop_count(count: u8, color_len: usize, offset_len: usize) -> u8 {
    let available = ((color_len / 4).min(offset_len).min(8)) as u8;
    if available >= 2 && count == 0 {
        return available;
    }
    let declared = if count == 0 { 2 } else { count }.clamp(2, 8);
    if available >= 2 {
        declared.min(available).max(2)
    } else {
        declared
    }
}

fn normalize_gradient_stop_colors(colors: &[f32]) -> Vec<f32> {
    let stop_count = (colors.len() / 4).min(8);
    let mut normalized = Vec::with_capacity(stop_count * 4);
    for index in 0..stop_count {
        let offset = index * 4;
        normalized.push(colors[offset].clamp(0.0, 1.0));
        normalized.push(colors[offset + 1].clamp(0.0, 1.0));
        normalized.push(colors[offset + 2].clamp(0.0, 1.0));
        normalized.push(colors[offset + 3].clamp(0.0, 1.0));
    }
    normalized
}

fn normalize_gradient_stop_offsets(offsets: &[f32]) -> Vec<f32> {
    offsets
        .iter()
        .take(8)
        .map(|offset| offset.clamp(0.0, 1.0))
        .collect()
}

fn normalize_gradient_transform(transform: &[f32]) -> Vec<f32> {
    if transform.len() != 6 || !transform.iter().all(|value| value.is_finite()) {
        return Vec::new();
    }
    transform
        .iter()
        .map(|value| value.clamp(-1000.0, 1000.0))
        .collect()
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct SceneSnapshot {
    pub page_id: String,
    pub page_name: String,
    pub bounds: RectSnapshot,
    #[serde(default = "default_true")]
    pub show_page: bool,
    #[serde(default)]
    pub painted_rects: Vec<PaintedRectSnapshot>,
    #[serde(default)]
    pub text_quads: Vec<TextQuadSnapshot>,
    #[serde(default)]
    pub text_glyphs: Vec<TextGlyphSnapshot>,
    #[serde(default)]
    pub vector_triangles: Vec<VectorTriangleSnapshot>,
    #[serde(default)]
    pub interaction_nodes: Vec<InteractionNodeSnapshot>,
    #[serde(default)]
    pub frame_label_nodes: Vec<InteractionNodeSnapshot>,
    #[serde(default)]
    pub selected_rect: Option<RectSnapshot>,
    #[serde(default)]
    pub hovered_rect: Option<RectSnapshot>,
    #[serde(default = "default_selected_stroke_color")]
    pub selected_stroke_color: [f32; 4],
    #[serde(default)]
    pub selected_corner_radius: f32,
    #[serde(default)]
    pub hovered_corner_radius: f32,
    #[serde(default)]
    pub show_selection_handles: bool,
    #[serde(default)]
    pub selection_handle_mode: String,
    #[serde(default)]
    pub show_grid: bool,
    #[serde(default)]
    pub show_rulers: bool,
    #[serde(default)]
    pub viewport_cull_rect: Option<RectSnapshot>,
}

impl SceneSnapshot {
    pub fn normalized(&self) -> Self {
        let selected_rect = self.selected_rect.as_ref().map(RectSnapshot::normalized);
        let hovered_rect = self.hovered_rect.as_ref().map(RectSnapshot::normalized);
        let selected_corner_radius = selected_rect
            .as_ref()
            .map(|rect| self.selected_corner_radius.max(0.0).min(rect.w.min(rect.h) * 0.5))
            .unwrap_or(0.0);
        let hovered_corner_radius = hovered_rect
            .as_ref()
            .map(|rect| self.hovered_corner_radius.max(0.0).min(rect.w.min(rect.h) * 0.5))
            .unwrap_or(0.0);

        Self {
            page_id: self.page_id.clone(),
            page_name: self.page_name.clone(),
            bounds: self.bounds.normalized(),
            show_page: self.show_page,
            painted_rects: self
                .painted_rects
                .iter()
                .map(PaintedRectSnapshot::normalized)
                .collect(),
            text_quads: self
                .text_quads
                .iter()
                .map(TextQuadSnapshot::normalized)
                .collect(),
            text_glyphs: self
                .text_glyphs
                .iter()
                .map(TextGlyphSnapshot::normalized)
                .collect(),
            vector_triangles: self
                .vector_triangles
                .iter()
                .map(VectorTriangleSnapshot::normalized)
                .collect(),
            interaction_nodes: self
                .interaction_nodes
                .iter()
                .map(InteractionNodeSnapshot::normalized)
                .collect(),
            frame_label_nodes: self
                .frame_label_nodes
                .iter()
                .map(InteractionNodeSnapshot::normalized)
                .collect(),
            selected_rect,
            hovered_rect,
            selected_stroke_color: normalize_color_or_fallback(
                self.selected_stroke_color,
                default_selected_stroke_color(),
            ),
            selected_corner_radius,
            hovered_corner_radius,
            show_selection_handles: self.show_selection_handles,
            selection_handle_mode: self.selection_handle_mode.clone(),
            show_grid: self.show_grid,
            show_rulers: self.show_rulers,
            viewport_cull_rect: self.viewport_cull_rect.as_ref().map(RectSnapshot::normalized),
        }
    }
}
