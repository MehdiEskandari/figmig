// FILE: lib.rs
mod camera;
mod command;
mod resources;
mod snapshot;

use camera::Camera;
use command::{encode_commands, GpuCommand};
use resources::collect_scene_resources;
use snapshot::{
    DocumentSummary, InteractionNodeSnapshot, PaintedRectFillKind, PaintedRectShapeKind,
    PaintedRectSnapshot, QuerySceneSnapshotPatch, RectSnapshot, SceneSnapshot, StrokeAlign,
    TextGlyphSnapshot, TextQuadSnapshot, VectorTriangleSnapshot,
};
use wasm_bindgen::prelude::*;

const PAGE_FILL_COLOR: [f32; 4] = [0.9529, 0.9529, 0.9529, 1.0];
const PAGE_STROKE_COLOR: [f32; 4] = [0.0, 0.0, 0.0, 0.06];
const GRID_MINOR_COLOR: [f32; 4] = [0.0, 0.0, 0.0, 0.035];
const GRID_MAJOR_COLOR: [f32; 4] = [0.0, 0.0, 0.0, 0.075];
const HOVER_STROKE_COLOR: [f32; 4] = [0.2471, 0.5412, 0.8863, 1.0];
const SELECTION_HANDLE_FILL_COLOR: [f32; 4] = [1.0, 1.0, 1.0, 1.0];
const RULER_BG_COLOR: [f32; 4] = [0.1412, 0.1412, 0.1412, 1.0];
const RULER_CORNER_COLOR: [f32; 4] = [0.1373, 0.1373, 0.1373, 1.0];
const RULER_BORDER_COLOR: [f32; 4] = [1.0, 1.0, 1.0, 0.06];
const RULER_MINOR_MARK_COLOR: [f32; 4] = [1.0, 1.0, 1.0, 0.12];
const RULER_MAJOR_MARK_COLOR: [f32; 4] = [1.0, 1.0, 1.0, 0.22];
const ENGINE_API_VERSION: u32 = 24;
const RULER_GUTTER_PX: f32 = 20.0;
const RULER_STEP_WORLD: f32 = 50.0;
const SELECTION_OUTLINE_WIDTH_PX: f32 = 1.5;
const HOVER_OUTLINE_WIDTH_PX: f32 = 1.0;
const SELECTION_HANDLE_SIZE_PX: f32 = 8.0;
const SELECTION_HANDLE_STROKE_WIDTH_PX: f32 = 1.5;
const HANDLE_CODE_NONE: i32 = 0;
const HANDLE_CODE_NW: i32 = 1;
const HANDLE_CODE_N: i32 = 2;
const HANDLE_CODE_NE: i32 = 3;
const HANDLE_CODE_E: i32 = 4;
const HANDLE_CODE_SE: i32 = 5;
const HANDLE_CODE_S: i32 = 6;
const HANDLE_CODE_SW: i32 = 7;
const HANDLE_CODE_W: i32 = 8;
const PEN_DRAFT_ACTION_APPEND: i32 = 1;
const PEN_DRAFT_ACTION_CLOSE: i32 = 2;
const PEN_DRAFT_ACTION_IGNORE: i32 = 3;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum SceneContentKind {
    PaintedRect,
    TextQuad,
    TextGlyph,
    VectorTriangle,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct SceneContentKey {
    kind: SceneContentKind,
    index: usize,
    draw_order: u32,
    tie_order: u8,
}

#[wasm_bindgen]
pub struct Engine {
    camera: Camera,
    document: DocumentSummary,
    scene: SceneSnapshot,
    commands: Vec<GpuCommand>,
    command_buffer: Vec<f32>,
    content_order: Vec<SceneContentKey>,
}

#[wasm_bindgen]
impl Engine {
    #[wasm_bindgen(constructor)]
    pub fn new() -> Self {
        Self {
            camera: Camera::default(),
            document: DocumentSummary::default(),
            scene: SceneSnapshot::default(),
            commands: Vec::new(),
            command_buffer: Vec::new(),
            content_order: Vec::new(),
        }
    }

    pub fn load_document_json(&mut self, json: &str) -> Result<(), JsValue> {
        self.document = serde_json::from_str(json)
            .map_err(|error| JsValue::from_str(&format!("invalid document payload: {error}")))?;
        Ok(())
    }

    pub fn set_scene_snapshot_json(&mut self, json: &str) -> Result<(), JsValue> {
        self.scene = serde_json::from_str::<SceneSnapshot>(json)
            .map_err(|error| JsValue::from_str(&format!("invalid scene snapshot: {error}")))?;
        self.scene = self.scene.normalized();
        self.scene.painted_rects.sort_by_key(|rect| rect.draw_order);
        self.scene.text_quads.sort_by_key(|quad| quad.draw_order);
        self.scene.text_glyphs.sort_by_key(|glyph| glyph.draw_order);
        self.scene
            .vector_triangles
            .sort_by_key(|triangle| triangle.draw_order);
        self.rebuild_content_order();
        Ok(())
    }

    pub fn patch_query_scene_json(&mut self, json: &str) -> Result<bool, JsValue> {
        let patch = serde_json::from_str::<QuerySceneSnapshotPatch>(json)
            .map_err(|error| JsValue::from_str(&format!("invalid query scene patch: {error}")))?;
        if self.scene.page_id != patch.expected_page_id
            || self.scene.interaction_nodes.len() != patch.expected_interaction_node_count
            || self.scene.frame_label_nodes.len() != patch.expected_frame_label_node_count
            || patch
                .interaction_node_patches
                .iter()
                .any(|entry| entry.index >= self.scene.interaction_nodes.len())
        {
            return Ok(false);
        }
        for entry in patch.interaction_node_patches {
            self.scene.interaction_nodes[entry.index] = entry.node.normalized();
        }
        self.scene.selected_rect = patch.selected_rect.map(|rect| rect.normalized());
        self.scene.hovered_rect = patch.hovered_rect.map(|rect| rect.normalized());
        if let Some(color) = patch.selected_stroke_color {
            self.scene.selected_stroke_color = color.map(|channel| channel.clamp(0.0, 1.0));
        }
        self.scene.selected_corner_radius = self
            .scene
            .selected_rect
            .as_ref()
            .map(|rect| patch.selected_corner_radius.max(0.0).min(rect.w.min(rect.h) * 0.5))
            .unwrap_or(0.0);
        self.scene.hovered_corner_radius = self
            .scene
            .hovered_rect
            .as_ref()
            .map(|rect| patch.hovered_corner_radius.max(0.0).min(rect.w.min(rect.h) * 0.5))
            .unwrap_or(0.0);
        self.scene.show_selection_handles = patch.show_selection_handles;
        self.scene.selection_handle_mode = if patch.selection_handle_mode == "corners" {
            "corners".to_string()
        } else {
            "all".to_string()
        };
        self.scene.viewport_cull_rect = patch.viewport_cull_rect.map(|rect| rect.normalized());
        Ok(true)
    }

    pub fn set_camera(
        &mut self,
        pan_x: f32,
        pan_y: f32,
        zoom: f32,
        viewport_w: f32,
        viewport_h: f32,
        dpr: f32,
    ) {
        self.camera
            .set(pan_x, pan_y, zoom, viewport_w, viewport_h, dpr);
    }

    pub fn frame(&mut self) {
        self.commands.clear();
        self.reserve_command_capacity();
        self.build_page_commands();
        self.build_grid_commands();
        self.build_scene_content_commands();
        self.build_ruler_commands();
        self.build_selection_commands();
        encode_commands(&self.commands, &mut self.command_buffer);
    }

    pub fn command_buffer_ptr(&self) -> *const f32 {
        self.command_buffer.as_ptr()
    }

    pub fn command_buffer_len(&self) -> usize {
        self.command_buffer.len() * core::mem::size_of::<f32>()
    }

    pub fn command_count(&self) -> usize {
        self.commands.len()
    }

    pub fn scene_resources_json(&self) -> Result<String, JsValue> {
        serde_json::to_string(&collect_scene_resources(&self.scene))
            .map_err(|error| JsValue::from_str(&format!("resource encode failed: {error}")))
    }

    pub fn api_version(&self) -> u32 {
        ENGINE_API_VERSION
    }

    pub fn viewport_point_to_scene(
        &self,
        viewport_x: f32,
        viewport_y: f32,
        bounds_x: f32,
        bounds_y: f32,
        bounds_w: f32,
        bounds_h: f32,
    ) -> Vec<f32> {
        let scene_x = self.camera.screen_to_scene_x(viewport_x);
        let scene_y = self.camera.screen_to_scene_y(viewport_y);
        let clamped_scene_x = scene_x.clamp(0.0, bounds_w.max(1.0));
        let clamped_scene_y = scene_y.clamp(0.0, bounds_h.max(1.0));
        // Pointer coordinates feed hit testing. At maximum zoom rounding
        // to 0.01 world units discards whole screen pixels.
        vec![
            scene_x,
            scene_y,
            bounds_x + clamped_scene_x,
            bounds_y + clamped_scene_y,
        ]
    }

    pub fn world_rect_to_viewport(
        &self,
        rect_x: f32,
        rect_y: f32,
        rect_w: f32,
        rect_h: f32,
        bounds_x: f32,
        bounds_y: f32,
    ) -> Vec<f32> {
        let scene_x = rect_x - bounds_x;
        let scene_y = rect_y - bounds_y;
        vec![
            round_metric(self.camera.scene_to_screen_x(scene_x)),
            round_metric(self.camera.scene_to_screen_y(scene_y)),
            round_metric(self.camera.scene_to_screen_length(rect_w.max(1.0))),
            round_metric(self.camera.scene_to_screen_length(rect_h.max(1.0))),
        ]
    }

    pub fn world_viewport_rect(
        &self,
        bounds_x: f32,
        bounds_y: f32,
        _bounds_w: f32,
        _bounds_h: f32,
        inset_left: f32,
        inset_top: f32,
        inset_right: f32,
        inset_bottom: f32,
        padding_px: f32,
    ) -> Vec<f32> {
        let (scene_x, scene_y, width, height) = self.camera.viewport_scene_rect(
            inset_left,
            inset_top,
            inset_right,
            inset_bottom,
            padding_px,
        );
        vec![
            round_metric(bounds_x + scene_x),
            round_metric(bounds_y + scene_y),
            round_metric(width),
            round_metric(height),
        ]
    }

    pub fn fit_camera_to_scene_bounds(
        &self,
        bounds_x: f32,
        bounds_y: f32,
        bounds_w: f32,
        bounds_h: f32,
        inset_left: f32,
        inset_top: f32,
        inset_right: f32,
        inset_bottom: f32,
        padding_x: f32,
        padding_top: f32,
        padding_bottom: f32,
    ) -> Vec<f32> {
        let (fit_scale, pan_x, pan_y) = self.camera.fit_to_scene_bounds(
            bounds_x,
            bounds_y,
            bounds_w,
            bounds_h,
            inset_left,
            inset_top,
            inset_right,
            inset_bottom,
            padding_x,
            padding_top,
            padding_bottom,
        );
        vec![fit_scale, pan_x, pan_y]
    }

    pub fn zoom_camera_about_viewport_point(
        &self,
        next_scale: f32,
        viewport_x: f32,
        viewport_y: f32,
        fit_scale: f32,
        inset_left: f32,
        inset_top: f32,
    ) -> Vec<f32> {
        let (scale, pan_x, pan_y) = self.camera.zoom_about_viewport_point(
            next_scale, viewport_x, viewport_y, fit_scale, inset_left, inset_top,
        );
        vec![scale, pan_x, pan_y]
    }

    pub fn center_camera_on_scene_rect(
        &self,
        rect_x: f32,
        rect_y: f32,
        rect_w: f32,
        rect_h: f32,
        inset_left: f32,
        inset_top: f32,
        inset_right: f32,
        inset_bottom: f32,
    ) -> Vec<f32> {
        let (pan_x, pan_y) = self.camera.center_scene_rect(
            rect_x,
            rect_y,
            rect_w,
            rect_h,
            inset_left,
            inset_top,
            inset_right,
            inset_bottom,
        );
        vec![pan_x, pan_y]
    }

    pub fn normalize_world_rect(
        &self,
        start_x: f32,
        start_y: f32,
        end_x: f32,
        end_y: f32,
    ) -> Vec<f32> {
        let rect = normalize_world_rect_internal(start_x, start_y, end_x, end_y);
        vec![rect.x, rect.y, rect.w, rect.h]
    }

    pub fn draft_rect_with_modifiers(
        &self,
        anchor_x: f32,
        anchor_y: f32,
        current_x: f32,
        current_y: f32,
        keep_square: bool,
        from_center: bool,
    ) -> Vec<f32> {
        let (start_x, start_y, end_x, end_y) = draft_rect_with_modifiers_internal(
            anchor_x,
            anchor_y,
            current_x,
            current_y,
            keep_square,
            from_center,
        );
        vec![start_x, start_y, end_x, end_y]
    }

    pub fn translate_world_rect(
        &self,
        rect_x: f32,
        rect_y: f32,
        rect_w: f32,
        rect_h: f32,
        delta_x: f32,
        delta_y: f32,
    ) -> Vec<f32> {
        let translated = translate_world_rect_internal(
            &RectSnapshot {
                x: rect_x,
                y: rect_y,
                w: rect_w,
                h: rect_h,
            },
            delta_x,
            delta_y,
        );
        vec![translated.x, translated.y, translated.w, translated.h]
    }

    pub fn translate_line_segment(
        &self,
        start_x: f32,
        start_y: f32,
        end_x: f32,
        end_y: f32,
        delta_x: f32,
        delta_y: f32,
    ) -> Vec<f32> {
        let (next_start_x, next_start_y, next_end_x, next_end_y) =
            translate_line_segment_internal(start_x, start_y, end_x, end_y, delta_x, delta_y);
        vec![next_start_x, next_start_y, next_end_x, next_end_y]
    }

    pub fn path_bounds_from_points(&self, flat_points: Vec<f32>) -> Vec<f32> {
        let Some(bounds) = path_bounds_from_flat_points_internal(&flat_points) else {
            return Vec::new();
        };
        vec![bounds.x, bounds.y, bounds.w, bounds.h]
    }

    pub fn translate_points(&self, flat_points: Vec<f32>, delta_x: f32, delta_y: f32) -> Vec<f32> {
        translate_flat_points_internal(&flat_points, delta_x, delta_y)
    }

    pub fn update_point_in_path(
        &self,
        flat_points: Vec<f32>,
        point_index: u32,
        world_x: f32,
        world_y: f32,
    ) -> Vec<f32> {
        update_flat_point_internal(&flat_points, point_index as usize, world_x, world_y)
    }

    pub fn pen_draft_click_action(
        &self,
        flat_points: Vec<f32>,
        next_x: f32,
        next_y: f32,
        zoom: f32,
    ) -> Vec<f32> {
        let (action, x, y) = pen_draft_click_action_internal(&flat_points, next_x, next_y, zoom);
        vec![action as f32, x, y]
    }

    pub fn relative_points_for_path(
        &self,
        flat_points: Vec<f32>,
        origin_x: f32,
        origin_y: f32,
    ) -> Vec<f32> {
        offset_flat_points_internal(&flat_points, -origin_x, -origin_y)
    }

    pub fn line_box_metrics(&self, start_x: f32, start_y: f32, end_x: f32, end_y: f32) -> Vec<f32> {
        let metrics = line_box_metrics_internal(start_x, start_y, end_x, end_y);
        vec![
            metrics.x,
            metrics.y,
            metrics.w,
            metrics.h,
            metrics.local_start_x,
            metrics.local_start_y,
            metrics.local_end_x,
            metrics.local_end_y,
        ]
    }

    pub fn commit_path_points(&self, flat_points: Vec<f32>, min_points: u32) -> Vec<f32> {
        commit_path_points_internal(&flat_points, min_points as usize)
    }

    pub fn triangulate_polygon(&self, flat_points: Vec<f32>) -> Vec<f32> {
        triangulate_polygon_internal(&flat_points)
    }

    pub fn triangulate_compound_polygon(
        &self,
        flat_points: Vec<f32>,
        contour_lengths: Vec<u32>,
        fill_rule: u32,
    ) -> Vec<f32> {
        triangulate_compound_polygon_internal(&flat_points, &contour_lengths, fill_rule)
    }

    pub fn commit_line_segment(
        &self,
        start_x: f32,
        start_y: f32,
        end_x: f32,
        end_y: f32,
        min_length: f32,
    ) -> Vec<f32> {
        let Some((next_start_x, next_start_y, next_end_x, next_end_y)) =
            commit_line_segment_internal(start_x, start_y, end_x, end_y, min_length)
        else {
            return Vec::new();
        };
        vec![next_start_x, next_start_y, next_end_x, next_end_y]
    }

    pub fn commit_rect(
        &self,
        start_x: f32,
        start_y: f32,
        end_x: f32,
        end_y: f32,
        min_width: f32,
        min_height: f32,
    ) -> Vec<f32> {
        let Some(rect) =
            commit_rect_internal(start_x, start_y, end_x, end_y, min_width, min_height)
        else {
            return Vec::new();
        };
        vec![rect.x, rect.y, rect.w, rect.h]
    }

    pub fn scale_uniform_corner_radius(
        &self,
        radius: f32,
        origin_w: f32,
        origin_h: f32,
        next_w: f32,
        next_h: f32,
    ) -> f32 {
        scale_uniform_corner_radius_internal(radius, origin_w, origin_h, next_w, next_h)
    }

    pub fn scale_corner_radii(
        &self,
        top_left: f32,
        top_right: f32,
        bottom_right: f32,
        bottom_left: f32,
        origin_w: f32,
        origin_h: f32,
        next_w: f32,
        next_h: f32,
    ) -> Vec<f32> {
        let [next_top_left, next_top_right, next_bottom_right, next_bottom_left] =
            scale_corner_radii_internal(
                [top_left, top_right, bottom_right, bottom_left],
                origin_w,
                origin_h,
                next_w,
                next_h,
            );
        vec![
            next_top_left,
            next_top_right,
            next_bottom_right,
            next_bottom_left,
        ]
    }

    pub fn hit_test_node_at_world_point(&self, world_x: f32, world_y: f32) -> i32 {
        let test_x = world_x;
        let test_y = world_y;

        for (index, node) in self.scene.interaction_nodes.iter().enumerate().rev() {
            if rect_contains_point(&node.rect, test_x, test_y) {
                return index as i32;
            }
        }

        -1
    }

    pub fn hit_test_at_point(&self, world_x: f32, world_y: f32) -> String {
        let index = self.hit_test_node_at_world_point(world_x, world_y);
        if index < 0 {
            return String::new();
        }
        self.scene
            .interaction_nodes
            .get(index as usize)
            .map(|node| node.source_id.clone())
            .unwrap_or_default()
    }

    pub fn visible_interaction_node_indices(&self, limit: u32) -> Vec<i32> {
        visible_query_node_indices(
            &self.scene.interaction_nodes,
            self.scene.viewport_cull_rect.as_ref(),
            0.0,
            0.0,
            limit as usize,
        )
    }

    pub fn visible_frame_label_indices(
        &self,
        min_width: f32,
        min_height: f32,
        limit: u32,
    ) -> Vec<i32> {
        visible_query_node_indices(
            &self.scene.frame_label_nodes,
            self.scene.viewport_cull_rect.as_ref(),
            min_width.max(0.0),
            min_height.max(0.0),
            limit as usize,
        )
    }

    pub fn selection_handle_at_viewport_point(
        &self,
        viewport_x: f32,
        viewport_y: f32,
        hit_radius_px: f32,
    ) -> i32 {
        if !self.scene.show_selection_handles {
            return HANDLE_CODE_NONE;
        }
        let Some(selected) = &self.scene.selected_rect else {
            return HANDLE_CODE_NONE;
        };
        let hit_radius = hit_radius_px.max(0.0);
        let bounds = self.scene.bounds.normalized();
        let mut nearest_handle_code = HANDLE_CODE_NONE;
        let mut nearest_distance_squared = f32::INFINITY;

        for (index, (world_x, world_y)) in selection_handle_centers(selected).iter().enumerate() {
            if self.selection_handles_are_corners_only() && !selection_handle_index_is_corner(index)
            {
                continue;
            }
            let screen_x = self.camera.scene_to_screen_x(*world_x - bounds.x);
            let screen_y = self.camera.scene_to_screen_y(*world_y - bounds.y);
            let dx = viewport_x - screen_x;
            let dy = viewport_y - screen_y;
            if dx.abs() <= hit_radius && dy.abs() <= hit_radius {
                let distance_squared = dx * dx + dy * dy;
                if distance_squared < nearest_distance_squared {
                    nearest_handle_code = selection_handle_code(index);
                    nearest_distance_squared = distance_squared;
                }
            }
        }

        nearest_handle_code
    }

    pub fn resize_rect_with_modifiers(
        &self,
        rect_x: f32,
        rect_y: f32,
        rect_w: f32,
        rect_h: f32,
        handle_code: i32,
        world_x: f32,
        world_y: f32,
        keep_aspect: bool,
        from_center: bool,
    ) -> Vec<f32> {
        let origin = RectSnapshot {
            x: rect_x,
            y: rect_y,
            w: rect_w.max(1.0),
            h: rect_h.max(1.0),
        };
        let Some(handle) = resize_handle_from_code(handle_code) else {
            return vec![origin.x, origin.y, origin.w, origin.h];
        };
        let resized = resize_rect_with_modifiers_internal(
            &origin,
            handle,
            world_x,
            world_y,
            keep_aspect,
            from_center,
        );
        vec![resized.x, resized.y, resized.w, resized.h]
    }

    pub fn constrain_line_endpoint(
        &self,
        start_x: f32,
        start_y: f32,
        end_x: f32,
        end_y: f32,
    ) -> Vec<f32> {
        let (x, y) = constrain_line_endpoint_internal(start_x, start_y, end_x, end_y);
        vec![x, y]
    }
}

impl Engine {
    fn rebuild_content_order(&mut self) {
        self.content_order.clear();
        let estimate = self.scene.painted_rects.len()
            + self.scene.text_quads.len()
            + self.scene.text_glyphs.len()
            + self.scene.vector_triangles.len();
        if self.content_order.capacity() < estimate {
            self.content_order
                .reserve(estimate - self.content_order.capacity());
        }

        self.content_order.extend(
            self.scene
                .painted_rects
                .iter()
                .enumerate()
                .map(|(index, rect)| SceneContentKey {
                    kind: SceneContentKind::PaintedRect,
                    index,
                    draw_order: rect.draw_order,
                    tie_order: 0,
                }),
        );
        self.content_order.extend(
            self.scene
                .text_quads
                .iter()
                .enumerate()
                .map(|(index, quad)| SceneContentKey {
                    kind: SceneContentKind::TextQuad,
                    index,
                    draw_order: quad.draw_order,
                    tie_order: 1,
                }),
        );
        self.content_order.extend(
            self.scene
                .text_glyphs
                .iter()
                .enumerate()
                .map(|(index, glyph)| SceneContentKey {
                    kind: SceneContentKind::TextGlyph,
                    index,
                    draw_order: glyph.draw_order,
                    tie_order: 2,
                }),
        );
        self.content_order.extend(
            self.scene
                .vector_triangles
                .iter()
                .enumerate()
                .map(|(index, triangle)| SceneContentKey {
                    kind: SceneContentKind::VectorTriangle,
                    index,
                    draw_order: triangle.draw_order,
                    tie_order: 3,
                }),
        );
        self.content_order.sort_by(|left, right| {
            left.draw_order
                .cmp(&right.draw_order)
                .then(left.tie_order.cmp(&right.tie_order))
                .then(left.index.cmp(&right.index))
        });
    }

    fn reserve_command_capacity(&mut self) {
        let estimate = self.scene.painted_rects.len() * 3 + self.content_order.len() + 512;
        if self.commands.capacity() < estimate {
            self.commands.reserve(estimate - self.commands.capacity());
        }
    }

    fn build_page_commands(&mut self) {
        if !self.scene.show_page {
            return;
        }
        let bounds = self.scene.bounds.normalized();
        if !scene_rect_visible_against(self.scene.viewport_cull_rect.as_ref(), &bounds) {
            return;
        }
        self.commands.push(GpuCommand::fill_rect(
            bounds.x,
            bounds.y,
            bounds.w,
            bounds.h,
            PAGE_FILL_COLOR,
        ));
        self.commands.push(GpuCommand::stroke_rect(
            bounds.x,
            bounds.y,
            bounds.w,
            bounds.h,
            PAGE_STROKE_COLOR,
            1.0,
        ));
    }

    fn build_grid_commands(&mut self) {
        if !self.scene.show_grid {
            return;
        }
        let page_bounds = self.scene.bounds.normalized();
        let bounds = match self.scene.viewport_cull_rect.as_ref() {
            Some(viewport) => match intersect_rects(&page_bounds, viewport) {
                Some(visible) => visible,
                None => return,
            },
            None => page_bounds,
        };
        let step = self.camera.grid_step_world();
        let start_x = align_floor(bounds.x, step);
        let end_x = bounds.x + bounds.w;
        let start_y = align_floor(bounds.y, step);
        let end_y = bounds.y + bounds.h;

        // The major line pattern belongs to the page, not the first
        // visible column or row of a changing viewport.
        let first_column = ((start_x - align_floor(self.scene.bounds.x, step)) / step) as usize % 4;
        let first_row = ((start_y - align_floor(self.scene.bounds.y, step)) / step) as usize % 4;
        let mut column_index = 0usize;
        let mut x = start_x;
        while x <= end_x + step {
            let color = if (first_column + column_index).is_multiple_of(4) {
                GRID_MAJOR_COLOR
            } else {
                GRID_MINOR_COLOR
            };
            self.commands
                .push(GpuCommand::line(x, bounds.y, x, end_y, color, 1.0));
            x += step;
            column_index += 1;
            if column_index > 320 {
                break;
            }
        }

        let mut row_index = 0usize;
        let mut y = start_y;
        while y <= end_y + step {
            let color = if (first_row + row_index).is_multiple_of(4) {
                GRID_MAJOR_COLOR
            } else {
                GRID_MINOR_COLOR
            };
            self.commands
                .push(GpuCommand::line(bounds.x, y, end_x, y, color, 1.0));
            y += step;
            row_index += 1;
            if row_index > 320 {
                break;
            }
        }
    }

    fn build_scene_content_commands(&mut self) {
        let viewport = self.scene.viewport_cull_rect.as_ref();
        for key in &self.content_order {
            match key.kind {
                SceneContentKind::PaintedRect => {
                    let Some(rect) = self.scene.painted_rects.get(key.index) else {
                        continue;
                    };
                    if scene_rect_visible_against(viewport, &painted_rect_cull_bounds(rect)) {
                        Self::append_painted_rect_commands(&mut self.commands, rect);
                    }
                }
                SceneContentKind::TextQuad => {
                    let Some(quad) = self.scene.text_quads.get(key.index) else {
                        continue;
                    };
                    if scene_rect_visible_against(
                        viewport,
                        &RectSnapshot {
                            x: quad.x,
                            y: quad.y,
                            w: quad.w,
                            h: quad.h,
                        },
                    ) {
                        Self::append_text_quad_command(&mut self.commands, quad);
                    }
                }
                SceneContentKind::TextGlyph => {
                    let Some(glyph) = self.scene.text_glyphs.get(key.index) else {
                        continue;
                    };
                    if scene_rect_visible_against(
                        viewport,
                        &RectSnapshot {
                            x: glyph.x,
                            y: glyph.y,
                            w: glyph.w,
                            h: glyph.h,
                        },
                    ) {
                        Self::append_text_glyph_command(&mut self.commands, glyph);
                    }
                }
                SceneContentKind::VectorTriangle => {
                    let Some(triangle) = self.scene.vector_triangles.get(key.index) else {
                        continue;
                    };
                    if scene_rect_visible_against(viewport, &triangle_cull_bounds(triangle)) {
                        Self::append_vector_triangle_command(&mut self.commands, triangle);
                    }
                }
            }
        }
    }

    fn append_vector_triangle_command(
        commands: &mut Vec<GpuCommand>,
        triangle: &VectorTriangleSnapshot,
    ) {
        if triangle.fill_color[3] <= 0.0
            && triangle.fill_color0[3] <= 0.0
            && triangle.fill_color1[3] <= 0.0
            && triangle.fill_color2[3] <= 0.0
        {
            return;
        }
        Self::append_render_metadata_command(commands, &triangle.blend_mode, triangle.clip_rect.as_ref());
        commands.push(GpuCommand::fill_triangle_vertex_colors(
            triangle.x0,
            triangle.y0,
            triangle.x1,
            triangle.y1,
            triangle.x2,
            triangle.y2,
            triangle.fill_color0,
            triangle.fill_color1,
            triangle.fill_color2,
        ));
    }

    fn append_painted_rect_commands(commands: &mut Vec<GpuCommand>, rect: &PaintedRectSnapshot) {
        Self::append_painted_rect_metadata_command(commands, rect);
        let is_ellipse = rect.shape_kind == PaintedRectShapeKind::Ellipse;
        let corner_radius = rect.corner_radius.max(0.0);
        if rect.rotation.abs() > 0.01 {
            if matches!(rect.fill_kind, PaintedRectFillKind::Image)
                && rect.image_id > 0
                && rect.image_opacity > 0.0
                && !is_ellipse
            {
                commands.push(GpuCommand::image_rect(
                    rect.x,
                    rect.y,
                    rect.w,
                    rect.h,
                    rect.image_id,
                    rect.image_opacity,
                    corner_radius,
                    rect.uv_min,
                    rect.uv_max,
                    rect.rotation,
                ));
            }
            if matches!(rect.fill_kind, PaintedRectFillKind::Solid)
                && rect.fill_color[3] > 0.0
                && !is_ellipse
                && corner_radius <= 0.01
                && !(rect.stroke_color[3] > 0.0 && rect.stroke_width > 0.0)
            {
                Self::append_rotated_solid_rect_commands(commands, rect);
            }
            return;
        }
        match rect.fill_kind {
            PaintedRectFillKind::Solid => {
                if rect.fill_color[3] > 0.0 {
                    if is_ellipse {
                        commands.push(GpuCommand::fill_ellipse(
                            rect.x,
                            rect.y,
                            rect.w,
                            rect.h,
                            rect.fill_color,
                        ));
                    } else if corner_radius > 0.0 {
                        commands.push(GpuCommand::fill_round_rect(
                            rect.x,
                            rect.y,
                            rect.w,
                            rect.h,
                            rect.fill_color,
                            corner_radius,
                        ));
                    } else {
                        commands.push(GpuCommand::fill_rect(
                            rect.x,
                            rect.y,
                            rect.w,
                            rect.h,
                            rect.fill_color,
                        ));
                    }
                }
            }
            PaintedRectFillKind::Image => {
                if rect.image_id > 0 && rect.image_opacity > 0.0 {
                    commands.push(if is_ellipse {
                        GpuCommand::image_ellipse(
                            rect.x,
                            rect.y,
                            rect.w,
                            rect.h,
                            rect.image_id,
                            rect.image_opacity,
                            rect.uv_min,
                            rect.uv_max,
                        )
                    } else {
                        GpuCommand::image_rect(
                            rect.x,
                            rect.y,
                            rect.w,
                            rect.h,
                            rect.image_id,
                            rect.image_opacity,
                            corner_radius,
                            rect.uv_min,
                            rect.uv_max,
                            0.0,
                        )
                    });
                }
            }
            PaintedRectFillKind::LinearGradient => {
                if rect.gradient_id > 0 {
                    commands.push(if is_ellipse {
                        GpuCommand::linear_gradient_ellipse(
                            rect.x,
                            rect.y,
                            rect.w,
                            rect.h,
                            rect.gradient_id,
                        )
                    } else {
                        GpuCommand::linear_gradient_rect(
                            rect.x,
                            rect.y,
                            rect.w,
                            rect.h,
                            rect.gradient_id,
                            corner_radius,
                        )
                    });
                }
            }
            PaintedRectFillKind::DropShadow => {
                if rect.shadow_color[3] > 0.0 {
                    commands.push(GpuCommand::drop_shadow_rect(
                        rect.x,
                        rect.y,
                        rect.w,
                        rect.h,
                        rect.shadow_color,
                        rect.shadow_sigma,
                        rect.shadow_corner,
                        rect.shadow_inner,
                    ));
                }
            }
            PaintedRectFillKind::BackgroundBlur => {
                if rect.shadow_sigma > 0.0 {
                    commands.push(GpuCommand::background_blur_rect(
                        rect.x,
                        rect.y,
                        rect.w,
                        rect.h,
                        rect.shadow_sigma,
                        rect.corner_radius,
                    ));
                }
            }
            PaintedRectFillKind::InnerShadow => {
                if rect.shadow_color[3] > 0.0 {
                    // shadow_inner[0..2] carries the per-axis offset (we
                    // re-use the existing field instead of growing the
                    // struct since drop shadows use shadow_inner for an
                    // entirely different purpose).
                    commands.push(GpuCommand::inner_shadow_rect(
                        rect.x,
                        rect.y,
                        rect.w,
                        rect.h,
                        rect.shadow_color,
                        rect.shadow_sigma,
                        rect.corner_radius,
                        [rect.shadow_inner[0], rect.shadow_inner[1]],
                    ));
                }
            }
        }
        if rect.stroke_color[3] > 0.0 && rect.stroke_width > 0.0 {
            // The SDF stroke shader draws the band ENTIRELY INSIDE the rect it
            // is given: outer band edge sits on u_rect, inner band edge sits at
            // u_rect shrunk by stroke_width. So for Figma alignment we must
            // pass a u_rect whose outer edge already matches the stroke's outer
            // edge:
            //   INSIDE  → stroke outer = fill outer → u_rect = fill rect.
            //   CENTER  → stroke outer = fill + sw/2 → expand by sw/2 each side.
            //   OUTSIDE → stroke outer = fill + sw   → expand by sw each side.
            // Corner radius grows with the expansion so the stroke's outer arc
            // stays concentric with the fill.
            let half = rect.stroke_width * 0.5;
            let (sx, sy, sw_dim, sh_dim, scorner) = match rect.stroke_align {
                StrokeAlign::Inside => (rect.x, rect.y, rect.w, rect.h, corner_radius),
                StrokeAlign::Outside => (
                    rect.x - rect.stroke_width,
                    rect.y - rect.stroke_width,
                    rect.w + rect.stroke_width * 2.0,
                    rect.h + rect.stroke_width * 2.0,
                    corner_radius + rect.stroke_width,
                ),
                StrokeAlign::Center => (
                    rect.x - half,
                    rect.y - half,
                    rect.w + rect.stroke_width,
                    rect.h + rect.stroke_width,
                    corner_radius + half,
                ),
            };
            commands.push(if is_ellipse {
                GpuCommand::stroke_ellipse(
                    sx,
                    sy,
                    sw_dim,
                    sh_dim,
                    rect.stroke_color,
                    rect.stroke_width,
                )
            } else {
                GpuCommand::stroke_round_rect(
                    sx,
                    sy,
                    sw_dim,
                    sh_dim,
                    rect.stroke_color,
                    rect.stroke_width,
                    scorner,
                )
            });
        }
    }

    fn append_painted_rect_metadata_command(commands: &mut Vec<GpuCommand>, rect: &PaintedRectSnapshot) {
        Self::append_render_metadata_command(commands, &rect.blend_mode, rect.clip_rect.as_ref());
    }

    fn append_render_metadata_command(
        commands: &mut Vec<GpuCommand>,
        blend_mode: &str,
        clip_rect: Option<&RectSnapshot>,
    ) {
        let blend_code = blend_mode_code(blend_mode);
        let clip_rect = clip_rect.map(|clip| [clip.x, clip.y, clip.w, clip.h]);
        if blend_code > 0.0 || clip_rect.is_some() {
            commands.push(GpuCommand::metadata(blend_code, clip_rect));
        }
    }

    fn append_rotated_solid_rect_commands(
        commands: &mut Vec<GpuCommand>,
        rect: &PaintedRectSnapshot,
    ) {
        let radians = rect.rotation.to_radians();
        let cos = radians.cos();
        let sin = radians.sin();
        let rotate_point = |local_x: f32, local_y: f32| -> (f32, f32) {
            (
                rect.x + local_x * cos - local_y * sin,
                rect.y + local_x * sin + local_y * cos,
            )
        };
        let p0 = rotate_point(0.0, 0.0);
        let p1 = rotate_point(rect.w, 0.0);
        let p2 = rotate_point(rect.w, rect.h);
        let p3 = rotate_point(0.0, rect.h);
        commands.push(GpuCommand::fill_triangle(
            p0.0,
            p0.1,
            p1.0,
            p1.1,
            p2.0,
            p2.1,
            rect.fill_color,
        ));
        commands.push(GpuCommand::fill_triangle(
            p0.0,
            p0.1,
            p2.0,
            p2.1,
            p3.0,
            p3.1,
            rect.fill_color,
        ));
    }

    fn append_text_quad_command(commands: &mut Vec<GpuCommand>, quad: &TextQuadSnapshot) {
        if quad.texture_id == 0 || quad.opacity <= 0.0 {
            return;
        }
        Self::append_render_metadata_command(commands, &quad.blend_mode, quad.clip_rect.as_ref());
        commands.push(GpuCommand::image_rect(
            quad.x,
            quad.y,
            quad.w,
            quad.h,
            quad.texture_id,
            quad.opacity,
            0.0,
            quad.uv_min,
            quad.uv_max,
            0.0,
        ));
    }

    fn append_text_glyph_command(commands: &mut Vec<GpuCommand>, glyph: &TextGlyphSnapshot) {
        if glyph.texture_id == 0 || glyph.color[3] <= 0.0 {
            return;
        }
        Self::append_render_metadata_command(commands, &glyph.blend_mode, glyph.clip_rect.as_ref());
        commands.push(GpuCommand::text_glyph(
            glyph.x,
            glyph.y,
            glyph.w,
            glyph.h,
            glyph.texture_id,
            glyph.color,
            glyph.uv_min,
            glyph.uv_max,
            glyph.sdf_range,
        ));
    }

    fn build_selection_commands(&mut self) {
        if let Some(hovered) = self.scene.hovered_rect.clone() {
            self.push_outline(
                &hovered,
                HOVER_STROKE_COLOR,
                self.scene.hovered_corner_radius,
                HOVER_OUTLINE_WIDTH_PX,
            );
        }
        if let Some(selected) = self.scene.selected_rect.clone() {
            let selected_stroke_color = self.scene.selected_stroke_color;
            self.push_outline(
                &selected,
                selected_stroke_color,
                self.scene.selected_corner_radius,
                SELECTION_OUTLINE_WIDTH_PX,
            );
            if self.scene.show_selection_handles {
                self.push_selection_handles(&selected, selected_stroke_color);
            }
        }
    }

    fn build_ruler_commands(&mut self) {
        if !self.scene.show_rulers {
            return;
        }

        let viewport_w = self.camera.viewport_w.max(RULER_GUTTER_PX + 1.0);
        let viewport_h = self.camera.viewport_h.max(RULER_GUTTER_PX + 1.0);
        let gutter_world = self.screen_to_world_length(RULER_GUTTER_PX);
        let viewport_w_world = self.screen_to_world_length(viewport_w);
        self.commands.push(GpuCommand::fill_rect(
            self.screen_to_world_x(0.0),
            self.screen_to_world_y(0.0),
            viewport_w_world,
            gutter_world,
            RULER_BG_COLOR,
        ));
        self.commands.push(GpuCommand::fill_rect(
            self.screen_to_world_x(0.0),
            self.screen_to_world_y(RULER_GUTTER_PX),
            gutter_world,
            self.screen_to_world_length(viewport_h - RULER_GUTTER_PX),
            RULER_BG_COLOR,
        ));
        self.commands.push(GpuCommand::fill_rect(
            self.screen_to_world_x(0.0),
            self.screen_to_world_y(0.0),
            gutter_world,
            gutter_world,
            RULER_CORNER_COLOR,
        ));
        self.commands.push(GpuCommand::line(
            self.screen_to_world_x(RULER_GUTTER_PX),
            self.screen_to_world_y(RULER_GUTTER_PX),
            self.screen_to_world_x(viewport_w),
            self.screen_to_world_y(RULER_GUTTER_PX),
            RULER_BORDER_COLOR,
            1.0,
        ));
        self.commands.push(GpuCommand::line(
            self.screen_to_world_x(RULER_GUTTER_PX),
            self.screen_to_world_y(RULER_GUTTER_PX),
            self.screen_to_world_x(RULER_GUTTER_PX),
            self.screen_to_world_y(viewport_h),
            RULER_BORDER_COLOR,
            1.0,
        ));

        let bounds = self.scene.bounds.normalized();
        let start_world_x = bounds.x + ((RULER_GUTTER_PX - self.camera.pan_x) / self.camera.zoom);
        let end_world_x = bounds.x + ((viewport_w - self.camera.pan_x) / self.camera.zoom);
        let mut value_x = align_floor(start_world_x, RULER_STEP_WORLD);
        let mut mark_count = 0usize;
        while value_x <= end_world_x + RULER_STEP_WORLD {
            let is_major = ((value_x / 100.0).round() - (value_x / 100.0)).abs() < 0.001;
            let tick_start = if is_major { 8.0 } else { 13.0 };
            self.commands.push(GpuCommand::line(
                value_x,
                self.screen_to_world_y(tick_start),
                value_x,
                self.screen_to_world_y(RULER_GUTTER_PX),
                if is_major {
                    RULER_MAJOR_MARK_COLOR
                } else {
                    RULER_MINOR_MARK_COLOR
                },
                1.0,
            ));
            value_x += RULER_STEP_WORLD;
            mark_count += 1;
            if mark_count > 512 {
                break;
            }
        }

        let start_world_y = bounds.y + ((RULER_GUTTER_PX - self.camera.pan_y) / self.camera.zoom);
        let end_world_y = bounds.y + ((viewport_h - self.camera.pan_y) / self.camera.zoom);
        let mut value_y = align_floor(start_world_y, RULER_STEP_WORLD);
        let mut row_count = 0usize;
        while value_y <= end_world_y + RULER_STEP_WORLD {
            let is_major = ((value_y / 100.0).round() - (value_y / 100.0)).abs() < 0.001;
            let tick_start = if is_major { 8.0 } else { 13.0 };
            self.commands.push(GpuCommand::line(
                self.screen_to_world_x(tick_start),
                value_y,
                self.screen_to_world_x(RULER_GUTTER_PX),
                value_y,
                if is_major {
                    RULER_MAJOR_MARK_COLOR
                } else {
                    RULER_MINOR_MARK_COLOR
                },
                1.0,
            ));
            value_y += RULER_STEP_WORLD;
            row_count += 1;
            if row_count > 512 {
                break;
            }
        }
    }

    fn push_outline(
        &mut self,
        rect: &RectSnapshot,
        color: [f32; 4],
        corner_radius: f32,
        line_width_px: f32,
    ) {
        let normalized = rect.normalized();
        if corner_radius <= 0.01 {
            let stroke_width = self
                .screen_to_world_length(line_width_px)
                .min(normalized.w * 0.5)
                .min(normalized.h * 0.5)
                .max(0.0);
            if stroke_width <= 0.0 {
                return;
            }
            self.commands.push(GpuCommand::crisp_fill_rect(
                normalized.x,
                normalized.y,
                normalized.w,
                stroke_width,
                color,
            ));
            self.commands.push(GpuCommand::crisp_fill_rect(
                normalized.x,
                normalized.y + normalized.h - stroke_width,
                normalized.w,
                stroke_width,
                color,
            ));
            self.commands.push(GpuCommand::crisp_fill_rect(
                normalized.x,
                normalized.y + stroke_width,
                stroke_width,
                (normalized.h - stroke_width * 2.0).max(0.0),
                color,
            ));
            self.commands.push(GpuCommand::crisp_fill_rect(
                normalized.x + normalized.w - stroke_width,
                normalized.y + stroke_width,
                stroke_width,
                (normalized.h - stroke_width * 2.0).max(0.0),
                color,
            ));
        } else {
            self.commands.push(GpuCommand::stroke_round_rect(
                normalized.x,
                normalized.y,
                normalized.w,
                normalized.h,
                color,
                self.screen_to_world_length(line_width_px),
                corner_radius,
            ));
        }
    }

    fn push_selection_handles(&mut self, rect: &RectSnapshot, stroke_color: [f32; 4]) {
        let normalized = rect.normalized();
        let handle_size = self.screen_to_world_length(SELECTION_HANDLE_SIZE_PX);
        let half_handle = handle_size * 0.5;
        let handle_stroke = self
            .screen_to_world_length(SELECTION_HANDLE_STROKE_WIDTH_PX)
            .min(handle_size * 0.5)
            .max(0.0);
        let corners_only = self.selection_handles_are_corners_only();
        for (index, (center_x, center_y)) in
            selection_handle_centers(&normalized).iter().enumerate()
        {
            if corners_only && !selection_handle_index_is_corner(index) {
                continue;
            }
            let x = *center_x - half_handle;
            let y = *center_y - half_handle;
            self.commands.push(GpuCommand::crisp_fill_rect(
                x,
                y,
                handle_size,
                handle_size,
                SELECTION_HANDLE_FILL_COLOR,
            ));
            if handle_stroke <= 0.0 {
                continue;
            }
            self.commands.push(GpuCommand::crisp_fill_rect(
                x,
                y,
                handle_size,
                handle_stroke,
                stroke_color,
            ));
            self.commands.push(GpuCommand::crisp_fill_rect(
                x,
                y + handle_size - handle_stroke,
                handle_size,
                handle_stroke,
                stroke_color,
            ));
            self.commands.push(GpuCommand::crisp_fill_rect(
                x,
                y + handle_stroke,
                handle_stroke,
                (handle_size - handle_stroke * 2.0).max(0.0),
                stroke_color,
            ));
            self.commands.push(GpuCommand::crisp_fill_rect(
                x + handle_size - handle_stroke,
                y + handle_stroke,
                handle_stroke,
                (handle_size - handle_stroke * 2.0).max(0.0),
                stroke_color,
            ));
        }
    }

    fn screen_to_world_length(&self, screen_value: f32) -> f32 {
        self.camera.screen_to_scene_length(screen_value)
    }

    fn screen_to_world_x(&self, screen_x: f32) -> f32 {
        self.scene.bounds.x + self.camera.screen_to_scene_x(screen_x)
    }

    fn screen_to_world_y(&self, screen_y: f32) -> f32 {
        self.scene.bounds.y + self.camera.screen_to_scene_y(screen_y)
    }

    fn selection_handles_are_corners_only(&self) -> bool {
        self.scene
            .selection_handle_mode
            .eq_ignore_ascii_case("corners")
    }
}

fn align_floor(value: f32, step: f32) -> f32 {
    (value / step).floor() * step
}

fn rect_visible(rect: &RectSnapshot, cull: &RectSnapshot) -> bool {
    rect.x + rect.w >= cull.x
        && rect.y + rect.h >= cull.y
        && rect.x <= cull.x + cull.w
        && rect.y <= cull.y + cull.h
}

fn scene_rect_visible_against(cull: Option<&RectSnapshot>, rect: &RectSnapshot) -> bool {
    cull.map_or(true, |viewport| rect_visible(rect, viewport))
}

fn intersect_rects(left: &RectSnapshot, right: &RectSnapshot) -> Option<RectSnapshot> {
    let x0 = left.x.max(right.x);
    let y0 = left.y.max(right.y);
    let x1 = (left.x + left.w).min(right.x + right.w);
    let y1 = (left.y + left.h).min(right.y + right.h);
    if x1 <= x0 || y1 <= y0 {
        return None;
    }
    Some(RectSnapshot {
        x: x0,
        y: y0,
        w: (x1 - x0).max(0.01),
        h: (y1 - y0).max(0.01),
    })
}

fn painted_rect_cull_bounds(rect: &PaintedRectSnapshot) -> RectSnapshot {
    let mut x = rect.x;
    let mut y = rect.y;
    let mut w = rect.w;
    let mut h = rect.h;
    if rect.stroke_width > 0.0 && rect.stroke_color[3] > 0.0 {
        let grow = match rect.stroke_align {
            StrokeAlign::Inside => 0.0,
            StrokeAlign::Center => rect.stroke_width * 0.5,
            StrokeAlign::Outside => rect.stroke_width,
        };
        x -= grow;
        y -= grow;
        w += grow * 2.0;
        h += grow * 2.0;
    }
    if rect.rotation.abs() > 0.01 {
        let rotated = rotated_rect_cull_bounds(x, y, w, h, rect.rotation);
        x = rotated.x;
        y = rotated.y;
        w = rotated.w;
        h = rotated.h;
    }
    if matches!(
        rect.fill_kind,
        PaintedRectFillKind::DropShadow | PaintedRectFillKind::InnerShadow
    ) {
        let grow = rect
            .shadow_sigma
            .max(rect.shadow_inner[0].abs())
            .max(rect.shadow_inner[1].abs())
            * 3.0;
        x -= grow;
        y -= grow;
        w += grow * 2.0;
        h += grow * 2.0;
    }
    RectSnapshot { x, y, w, h }.normalized()
}

fn rotated_rect_cull_bounds(x: f32, y: f32, w: f32, h: f32, rotation: f32) -> RectSnapshot {
    let radians = rotation.to_radians();
    let cos = radians.cos();
    let sin = radians.sin();
    let corners = [(0.0, 0.0), (w, 0.0), (0.0, h), (w, h)];
    let mut min_x = f32::INFINITY;
    let mut min_y = f32::INFINITY;
    let mut max_x = f32::NEG_INFINITY;
    let mut max_y = f32::NEG_INFINITY;
    for (local_x, local_y) in corners {
        let world_x = x + local_x * cos - local_y * sin;
        let world_y = y + local_x * sin + local_y * cos;
        min_x = min_x.min(world_x);
        min_y = min_y.min(world_y);
        max_x = max_x.max(world_x);
        max_y = max_y.max(world_y);
    }
    RectSnapshot {
        x: min_x,
        y: min_y,
        w: (max_x - min_x).max(0.01),
        h: (max_y - min_y).max(0.01),
    }
    .normalized()
}

fn triangle_cull_bounds(triangle: &VectorTriangleSnapshot) -> RectSnapshot {
    let min_x = triangle.x0.min(triangle.x1).min(triangle.x2);
    let min_y = triangle.y0.min(triangle.y1).min(triangle.y2);
    let max_x = triangle.x0.max(triangle.x1).max(triangle.x2);
    let max_y = triangle.y0.max(triangle.y1).max(triangle.y2);
    RectSnapshot {
        x: min_x,
        y: min_y,
        w: (max_x - min_x).max(0.01),
        h: (max_y - min_y).max(0.01),
    }
}

fn round_metric(value: f32) -> f32 {
    (value * 100.0).round() / 100.0
}

fn normalize_world_rect_internal(
    start_x: f32,
    start_y: f32,
    end_x: f32,
    end_y: f32,
) -> RectSnapshot {
    RectSnapshot {
        x: round_metric(start_x.min(end_x)),
        y: round_metric(start_y.min(end_y)),
        w: round_metric((end_x - start_x).abs()),
        h: round_metric((end_y - start_y).abs()),
    }
}

fn draft_rect_with_modifiers_internal(
    anchor_x: f32,
    anchor_y: f32,
    current_x: f32,
    current_y: f32,
    keep_square: bool,
    from_center: bool,
) -> (f32, f32, f32, f32) {
    let mut start_x = anchor_x;
    let mut start_y = anchor_y;
    let mut end_x = current_x;
    let mut end_y = current_y;

    if keep_square {
        let dx = end_x - start_x;
        let dy = end_y - start_y;
        let sign_x = if dx < 0.0 { -1.0 } else { 1.0 };
        let sign_y = if dy < 0.0 { -1.0 } else { 1.0 };
        let size = dx.abs().max(dy.abs()).max(1.0);
        end_x = start_x + size * sign_x;
        end_y = start_y + size * sign_y;
    }

    if from_center {
        let dx = end_x - start_x;
        let dy = end_y - start_y;
        start_x = anchor_x - dx;
        start_y = anchor_y - dy;
    }

    (
        round_metric(start_x),
        round_metric(start_y),
        round_metric(end_x),
        round_metric(end_y),
    )
}

fn translate_world_rect_internal(rect: &RectSnapshot, delta_x: f32, delta_y: f32) -> RectSnapshot {
    let normalized = rect.normalized();
    RectSnapshot {
        x: round_metric(normalized.x + delta_x),
        y: round_metric(normalized.y + delta_y),
        w: round_metric(normalized.w),
        h: round_metric(normalized.h),
    }
}

fn translate_line_segment_internal(
    start_x: f32,
    start_y: f32,
    end_x: f32,
    end_y: f32,
    delta_x: f32,
    delta_y: f32,
) -> (f32, f32, f32, f32) {
    (
        round_metric(start_x + delta_x),
        round_metric(start_y + delta_y),
        round_metric(end_x + delta_x),
        round_metric(end_y + delta_y),
    )
}

fn rect_contains_point(rect: &RectSnapshot, x: f32, y: f32) -> bool {
    x >= rect.x && x < rect.x + rect.w && y >= rect.y && y < rect.y + rect.h
}

fn rects_intersect(left: &RectSnapshot, right: &RectSnapshot) -> bool {
    left.x < right.x + right.w
        && left.x + left.w > right.x
        && left.y < right.y + right.h
        && left.y + left.h > right.y
}

fn visible_query_node_indices(
    nodes: &[InteractionNodeSnapshot],
    viewport_cull_rect: Option<&RectSnapshot>,
    min_width: f32,
    min_height: f32,
    limit: usize,
) -> Vec<i32> {
    if limit == 0 {
        return Vec::new();
    }
    let mut visible = nodes
        .iter()
        .enumerate()
        .filter_map(|(index, node)| {
            if node.rect.w < min_width || node.rect.h < min_height {
                return None;
            }
            if let Some(viewport) = viewport_cull_rect {
                if !rects_intersect(&node.rect, viewport) {
                    return None;
                }
            }
            Some((node.sort_order, index as i32))
        })
        .collect::<Vec<_>>();
    visible.sort_by(|left, right| left.0.cmp(&right.0).then(left.1.cmp(&right.1)));
    if visible.len() > limit {
        visible.truncate(limit);
    }
    visible.into_iter().map(|(_, index)| index).collect()
}

fn selection_handle_centers(rect: &RectSnapshot) -> [(f32, f32); 8] {
    let normalized = rect.normalized();
    [
        (normalized.x, normalized.y),
        (normalized.x + normalized.w * 0.5, normalized.y),
        (normalized.x + normalized.w, normalized.y),
        (
            normalized.x + normalized.w,
            normalized.y + normalized.h * 0.5,
        ),
        (normalized.x + normalized.w, normalized.y + normalized.h),
        (
            normalized.x + normalized.w * 0.5,
            normalized.y + normalized.h,
        ),
        (normalized.x, normalized.y + normalized.h),
        (normalized.x, normalized.y + normalized.h * 0.5),
    ]
}

fn selection_handle_index_is_corner(index: usize) -> bool {
    matches!(index, 0 | 2 | 4 | 6)
}

fn selection_handle_code(index: usize) -> i32 {
    match index {
        0 => HANDLE_CODE_NW,
        1 => HANDLE_CODE_N,
        2 => HANDLE_CODE_NE,
        3 => HANDLE_CODE_E,
        4 => HANDLE_CODE_SE,
        5 => HANDLE_CODE_S,
        6 => HANDLE_CODE_SW,
        7 => HANDLE_CODE_W,
        _ => HANDLE_CODE_NONE,
    }
}

#[derive(Clone, Copy)]
struct ResizeHandle {
    west: bool,
    east: bool,
    north: bool,
    south: bool,
}

impl ResizeHandle {
    fn is_corner(self) -> bool {
        (self.west || self.east) && (self.north || self.south)
    }

    fn is_horizontal_only(self) -> bool {
        (self.west || self.east) && !self.north && !self.south
    }

    fn is_vertical_only(self) -> bool {
        (self.north || self.south) && !self.west && !self.east
    }
}

fn resize_handle_from_code(handle_code: i32) -> Option<ResizeHandle> {
    match handle_code {
        HANDLE_CODE_NW => Some(ResizeHandle {
            west: true,
            east: false,
            north: true,
            south: false,
        }),
        HANDLE_CODE_N => Some(ResizeHandle {
            west: false,
            east: false,
            north: true,
            south: false,
        }),
        HANDLE_CODE_NE => Some(ResizeHandle {
            west: false,
            east: true,
            north: true,
            south: false,
        }),
        HANDLE_CODE_E => Some(ResizeHandle {
            west: false,
            east: true,
            north: false,
            south: false,
        }),
        HANDLE_CODE_SE => Some(ResizeHandle {
            west: false,
            east: true,
            north: false,
            south: true,
        }),
        HANDLE_CODE_S => Some(ResizeHandle {
            west: false,
            east: false,
            north: false,
            south: true,
        }),
        HANDLE_CODE_SW => Some(ResizeHandle {
            west: true,
            east: false,
            north: false,
            south: true,
        }),
        HANDLE_CODE_W => Some(ResizeHandle {
            west: true,
            east: false,
            north: false,
            south: false,
        }),
        _ => None,
    }
}

fn resize_rect_with_modifiers_internal(
    origin: &RectSnapshot,
    handle: ResizeHandle,
    world_x: f32,
    world_y: f32,
    keep_aspect: bool,
    from_center: bool,
) -> RectSnapshot {
    // Match DOCUMENT_RESIZE_MIN_SIZE. The drag threshold for creating
    // a shape must not enlarge an already-authored hairline.
    let min_size = 1.0;
    let origin = origin.normalized();
    let center_x = origin.x + origin.w * 0.5;
    let center_y = origin.y + origin.h * 0.5;
    let aspect_ratio = (origin.w / origin.h.max(1.0)).max(0.0001);

    let mut left = origin.x;
    let mut top = origin.y;
    let mut right = origin.x + origin.w;
    let mut bottom = origin.y + origin.h;

    if from_center {
        let half_width = if handle.west || handle.east {
            (world_x - center_x).abs().max(min_size * 0.5)
        } else {
            origin.w * 0.5
        };
        let half_height = if handle.north || handle.south {
            (world_y - center_y).abs().max(min_size * 0.5)
        } else {
            origin.h * 0.5
        };
        left = center_x - half_width;
        right = center_x + half_width;
        top = center_y - half_height;
        bottom = center_y + half_height;
    } else {
        if handle.west {
            left = world_x.min(right - min_size);
        }
        if handle.east {
            right = world_x.max(left + min_size);
        }
        if handle.north {
            top = world_y.min(bottom - min_size);
        }
        if handle.south {
            bottom = world_y.max(top + min_size);
        }
    }

    let mut width = (right - left).max(min_size);
    let mut height = (bottom - top).max(min_size);

    if keep_aspect {
        if handle.is_corner() {
            width = width.max(height * aspect_ratio);
            height = (width / aspect_ratio).max(min_size);
        } else if handle.west || handle.east {
            width = width.max(min_size * aspect_ratio);
            height = width / aspect_ratio;
        } else if handle.north || handle.south {
            height = height.max(min_size / aspect_ratio);
            width = height * aspect_ratio;
        }

        if from_center {
            left = center_x - width * 0.5;
            right = center_x + width * 0.5;
            top = center_y - height * 0.5;
            bottom = center_y + height * 0.5;
        } else {
            if handle.west {
                left = right - width;
            } else {
                right = left + width;
            }
            if handle.north {
                top = bottom - height;
            } else {
                bottom = top + height;
            }
            if handle.is_horizontal_only() {
                let delta = height - origin.h;
                top = origin.y - delta * 0.5;
                bottom = top + height;
            }
            if handle.is_vertical_only() {
                let delta = width - origin.w;
                left = origin.x - delta * 0.5;
                right = left + width;
            }
        }
    }

    RectSnapshot {
        x: round_metric(left),
        y: round_metric(top),
        w: round_metric((right - left).max(min_size)),
        h: round_metric((bottom - top).max(min_size)),
    }
}

fn constrain_line_endpoint_internal(
    start_x: f32,
    start_y: f32,
    end_x: f32,
    end_y: f32,
) -> (f32, f32) {
    let dx = end_x - start_x;
    let dy = end_y - start_y;
    if dx.hypot(dy) <= f32::EPSILON {
        return (round_metric(start_x), round_metric(start_y));
    }
    let angle = dy.atan2(dx);
    let snap = core::f32::consts::FRAC_PI_4;
    let snapped_angle = (angle / snap).round() * snap;
    let unit_x = snapped_angle.cos();
    let unit_y = snapped_angle.sin();
    let projected_length = dx * unit_x + dy * unit_y;
    (
        round_metric(start_x + unit_x * projected_length),
        round_metric(start_y + unit_y * projected_length),
    )
}

fn path_bounds_from_flat_points_internal(flat_points: &[f32]) -> Option<RectSnapshot> {
    let mut pairs = flat_points.chunks_exact(2);
    let first = pairs.next()?;
    let mut min_x = first[0];
    let mut max_x = first[0];
    let mut min_y = first[1];
    let mut max_y = first[1];

    for pair in pairs {
        min_x = min_x.min(pair[0]);
        max_x = max_x.max(pair[0]);
        min_y = min_y.min(pair[1]);
        max_y = max_y.max(pair[1]);
    }

    Some(RectSnapshot {
        x: round_metric(min_x),
        y: round_metric(min_y),
        w: round_metric((max_x - min_x).max(1.0)),
        h: round_metric((max_y - min_y).max(1.0)),
    })
}

fn translate_flat_points_internal(flat_points: &[f32], delta_x: f32, delta_y: f32) -> Vec<f32> {
    let mut translated = Vec::with_capacity(flat_points.len() - (flat_points.len() % 2));
    for pair in flat_points.chunks_exact(2) {
        translated.push(round_metric(pair[0] + delta_x));
        translated.push(round_metric(pair[1] + delta_y));
    }
    translated
}

fn update_flat_point_internal(
    flat_points: &[f32],
    point_index: usize,
    world_x: f32,
    world_y: f32,
) -> Vec<f32> {
    let mut updated = Vec::with_capacity(flat_points.len() - (flat_points.len() % 2));
    for (index, pair) in flat_points.chunks_exact(2).enumerate() {
        if index == point_index {
            updated.push(round_metric(world_x));
            updated.push(round_metric(world_y));
        } else {
            updated.push(round_metric(pair[0]));
            updated.push(round_metric(pair[1]));
        }
    }
    updated
}

fn pen_draft_click_action_internal(
    flat_points: &[f32],
    next_x: f32,
    next_y: f32,
    zoom: f32,
) -> (i32, f32, f32) {
    let pairs = flat_points.chunks_exact(2).collect::<Vec<_>>();
    let next_x = round_metric(next_x);
    let next_y = round_metric(next_y);

    if pairs.len() >= 3 {
        let first = pairs[0];
        let close_threshold = (12.0 / zoom.max(0.001)).max(6.0);
        let closing_distance = (next_x - first[0]).hypot(next_y - first[1]);
        if closing_distance <= close_threshold {
            return (PEN_DRAFT_ACTION_CLOSE, next_x, next_y);
        }
    }

    if let Some(last) = pairs.last() {
        let duplicate_distance = (next_x - last[0]).hypot(next_y - last[1]);
        if duplicate_distance < 0.8 {
            return (PEN_DRAFT_ACTION_IGNORE, next_x, next_y);
        }
    }

    (PEN_DRAFT_ACTION_APPEND, next_x, next_y)
}

#[derive(Clone, Copy)]
struct LineBoxMetrics {
    x: f32,
    y: f32,
    w: f32,
    h: f32,
    local_start_x: f32,
    local_start_y: f32,
    local_end_x: f32,
    local_end_y: f32,
}

fn line_box_metrics_internal(start_x: f32, start_y: f32, end_x: f32, end_y: f32) -> LineBoxMetrics {
    let min_x = start_x.min(end_x);
    let min_y = start_y.min(end_y);
    let width = (end_x - start_x).abs().max(1.0);
    let height = (end_y - start_y).abs().max(1.0);
    LineBoxMetrics {
        x: round_metric(min_x),
        y: round_metric(min_y),
        w: round_metric(width),
        h: round_metric(height),
        local_start_x: round_metric(start_x - min_x),
        local_start_y: round_metric(start_y - min_y),
        local_end_x: round_metric(end_x - min_x),
        local_end_y: round_metric(end_y - min_y),
    }
}

fn blend_mode_code(value: &str) -> f32 {
    match value.trim().to_ascii_uppercase().as_str() {
        "MULTIPLY" => 1.0,
        "SCREEN" => 2.0,
        "LIGHTEN" => 3.0,
        "DARKEN" => 4.0,
        "COLOR_DODGE" => 5.0,
        "COLOR_BURN" => 6.0,
        "DIFFERENCE" => 7.0,
        "EXCLUSION" => 8.0,
        "OVERLAY" => 9.0,
        "SOFT_LIGHT" => 10.0,
        "HARD_LIGHT" => 11.0,
        "HUE" => 12.0,
        "SATURATION" => 13.0,
        "COLOR" => 14.0,
        "LUMINOSITY" => 15.0,
        _ => 0.0,
    }
}

fn offset_flat_points_internal(flat_points: &[f32], offset_x: f32, offset_y: f32) -> Vec<f32> {
    let mut translated = Vec::with_capacity(flat_points.len() - (flat_points.len() % 2));
    for pair in flat_points.chunks_exact(2) {
        translated.push(round_metric(pair[0] + offset_x));
        translated.push(round_metric(pair[1] + offset_y));
    }
    translated
}

fn commit_path_points_internal(flat_points: &[f32], min_points: usize) -> Vec<f32> {
    let point_count = flat_points.chunks_exact(2).len();
    if point_count < min_points {
        return Vec::new();
    }
    flat_points
        .chunks_exact(2)
        .flat_map(|pair| [round_metric(pair[0]), round_metric(pair[1])])
        .collect()
}

fn polygon_signed_area_internal(points: &[[f32; 2]]) -> f32 {
    let mut area = 0.0;
    for index in 0..points.len() {
        let current = points[index];
        let next = points[(index + 1) % points.len()];
        area += (current[0] * next[1]) - (next[0] * current[1]);
    }
    area * 0.5
}

fn point_in_triangle_internal(point: [f32; 2], a: [f32; 2], b: [f32; 2], c: [f32; 2]) -> bool {
    fn area(p1: [f32; 2], p2: [f32; 2], p3: [f32; 2]) -> f32 {
        ((p2[0] - p1[0]) * (p3[1] - p1[1])) - ((p2[1] - p1[1]) * (p3[0] - p1[0]))
    }
    let ab = area(a, b, point);
    let bc = area(b, c, point);
    let ca = area(c, a, point);
    let has_negative = ab < -0.001 || bc < -0.001 || ca < -0.001;
    let has_positive = ab > 0.001 || bc > 0.001 || ca > 0.001;
    !(has_negative && has_positive)
}

fn polygon_is_convex_internal(points: &[[f32; 2]], winding: f32) -> bool {
    for index in 0..points.len() {
        let a = points[index];
        let b = points[(index + 1) % points.len()];
        let c = points[(index + 2) % points.len()];
        let cross = ((b[0] - a[0]) * (c[1] - b[1])) - ((b[1] - a[1]) * (c[0] - b[0]));
        if cross.abs() < 0.001 {
            continue;
        }
        if cross.signum() != winding {
            return false;
        }
    }
    true
}

fn triangulate_polygon_internal(flat_points: &[f32]) -> Vec<f32> {
    let mut cleaned: Vec<[f32; 2]> = Vec::with_capacity(flat_points.len() / 2);
    for pair in flat_points.chunks_exact(2) {
        let point = [round_metric(pair[0]), round_metric(pair[1])];
        if !point[0].is_finite() || !point[1].is_finite() {
            return Vec::new();
        }
        if cleaned
            .last()
            .map(|previous| (previous[0] - point[0]).abs() <= 0.001 && (previous[1] - point[1]).abs() <= 0.001)
            .unwrap_or(false)
        {
            continue;
        }
        cleaned.push(point);
    }
    if cleaned.len() > 1 {
        let first = cleaned[0];
        let last = *cleaned.last().unwrap();
        if (first[0] - last[0]).abs() <= 0.001 && (first[1] - last[1]).abs() <= 0.001 {
            cleaned.pop();
        }
    }
    if cleaned.len() < 3 || cleaned.len() > 512 {
        return Vec::new();
    }
    let area = polygon_signed_area_internal(&cleaned);
    if area.abs() < 0.01 {
        return Vec::new();
    }
    let winding = area.signum();
    let mut out = Vec::with_capacity((cleaned.len() - 2) * 6);
    if polygon_is_convex_internal(&cleaned, winding) {
        for index in 1..(cleaned.len() - 1) {
            let a = cleaned[0];
            let b = cleaned[index];
            let c = cleaned[index + 1];
            out.extend_from_slice(&[a[0], a[1], b[0], b[1], c[0], c[1]]);
        }
        return out;
    }

    let mut vertices: Vec<usize> = (0..cleaned.len()).collect();
    let mut guard = 0usize;
    while vertices.len() > 3 && guard < cleaned.len() * cleaned.len() {
        let mut clipped = false;
        for vertex_index in 0..vertices.len() {
            let previous_index = vertices[(vertex_index + vertices.len() - 1) % vertices.len()];
            let current_index = vertices[vertex_index];
            let next_index = vertices[(vertex_index + 1) % vertices.len()];
            let a = cleaned[previous_index];
            let b = cleaned[current_index];
            let c = cleaned[next_index];
            let cross = ((b[0] - a[0]) * (c[1] - b[1])) - ((b[1] - a[1]) * (c[0] - b[0]));
            if cross.abs() < 0.001 || cross.signum() != winding {
                continue;
            }
            let mut contains_point = false;
            for candidate_index in vertices.iter().copied() {
                if candidate_index == previous_index || candidate_index == current_index || candidate_index == next_index {
                    continue;
                }
                if point_in_triangle_internal(cleaned[candidate_index], a, b, c) {
                    contains_point = true;
                    break;
                }
            }
            if contains_point {
                continue;
            }
            out.extend_from_slice(&[a[0], a[1], b[0], b[1], c[0], c[1]]);
            vertices.remove(vertex_index);
            clipped = true;
            break;
        }
        if !clipped {
            return Vec::new();
        }
        guard += 1;
    }
    if vertices.len() == 3 {
        let a = cleaned[vertices[0]];
        let b = cleaned[vertices[1]];
        let c = cleaned[vertices[2]];
        out.extend_from_slice(&[a[0], a[1], b[0], b[1], c[0], c[1]]);
    }
    out
}

fn sanitize_flat_polygon_points(flat_points: &[f32]) -> Vec<[f32; 2]> {
    let mut cleaned: Vec<[f32; 2]> = Vec::with_capacity(flat_points.len() / 2);
    for pair in flat_points.chunks_exact(2) {
        let point = [round_metric(pair[0]), round_metric(pair[1])];
        if !point[0].is_finite() || !point[1].is_finite() {
            return Vec::new();
        }
        if cleaned
            .last()
            .map(|previous| {
                (previous[0] - point[0]).abs() <= 0.001
                    && (previous[1] - point[1]).abs() <= 0.001
            })
            .unwrap_or(false)
        {
            continue;
        }
        cleaned.push(point);
    }
    if cleaned.len() > 1 {
        let first = cleaned[0];
        let last = *cleaned.last().unwrap();
        if (first[0] - last[0]).abs() <= 0.001 && (first[1] - last[1]).abs() <= 0.001 {
            cleaned.pop();
        }
    }
    cleaned
}

fn point_in_polygon_evenodd(point: [f32; 2], contour: &[[f32; 2]]) -> bool {
    if contour.len() < 3 {
        return false;
    }
    let mut inside = false;
    let mut previous = contour[contour.len() - 1];
    for current in contour.iter().copied() {
        let crosses = (current[1] > point[1]) != (previous[1] > point[1]);
        if crosses {
            let denominator = previous[1] - current[1];
            if denominator.abs() > 0.000001 {
                let x = current[0] + (point[1] - current[1]) * (previous[0] - current[0]) / denominator;
                if point[0] < x {
                    inside = !inside;
                }
            }
        }
        previous = current;
    }
    inside
}

fn point_in_polygon_nonzero(point: [f32; 2], contour: &[[f32; 2]]) -> bool {
    if contour.len() < 3 {
        return false;
    }
    let mut winding_number = 0i32;
    for index in 0..contour.len() {
        let a = contour[index];
        let b = contour[(index + 1) % contour.len()];
        let cross = ((b[0] - a[0]) * (point[1] - a[1])) - ((point[0] - a[0]) * (b[1] - a[1]));
        if a[1] <= point[1] {
            if b[1] > point[1] && cross > 0.0 {
                winding_number += 1;
            }
        } else if b[1] <= point[1] && cross < 0.0 {
            winding_number -= 1;
        }
    }
    winding_number != 0
}

fn triangle_centroid(a: [f32; 2], b: [f32; 2], c: [f32; 2]) -> [f32; 2] {
    [
        (a[0] + b[0] + c[0]) / 3.0,
        (a[1] + b[1] + c[1]) / 3.0,
    ]
}

fn triangulate_compound_polygon_internal(
    flat_points: &[f32],
    contour_lengths: &[u32],
    fill_rule: u32,
) -> Vec<f32> {
    if flat_points.len() < 6 || contour_lengths.is_empty() || contour_lengths.len() > 64 {
        return Vec::new();
    }
    let mut contours: Vec<Vec<[f32; 2]>> = Vec::with_capacity(contour_lengths.len());
    let mut vertices: Vec<f64> = Vec::with_capacity(flat_points.len());
    let mut hole_indices: Vec<usize> = Vec::new();
    let mut cursor = 0usize;
    let mut vertex_cursor = 0usize;
    for length in contour_lengths.iter().copied() {
        let length = length as usize;
        if length < 3 || length > 512 {
            return Vec::new();
        }
        let value_count = length * 2;
        if cursor + value_count > flat_points.len() {
            return Vec::new();
        }
        let contour = sanitize_flat_polygon_points(&flat_points[cursor..cursor + value_count]);
        if contour.len() < 3 || contour.len() > 512 || polygon_signed_area_internal(&contour).abs() < 0.01 {
            return Vec::new();
        }
        if !contours.is_empty() {
            hole_indices.push(vertex_cursor);
        }
        vertex_cursor += contour.len();
        for point in contour.iter() {
            vertices.push(point[0] as f64);
            vertices.push(point[1] as f64);
        }
        contours.push(contour);
        cursor += value_count;
    }
    if cursor != flat_points.len() {
        return Vec::new();
    }

    if contours.len() > 1 || fill_rule == 1 {
        let Ok(indices) = earcutr::earcut(&vertices, &hole_indices, 2) else {
            return Vec::new();
        };
        if indices.len() < 3 || indices.len() % 3 != 0 {
            return Vec::new();
        }
        let mut out = Vec::with_capacity(indices.len() * 2);
        for index in indices {
            let offset = index * 2;
            if offset + 1 >= vertices.len() {
                return Vec::new();
            }
            out.push(round_metric(vertices[offset] as f32));
            out.push(round_metric(vertices[offset + 1] as f32));
        }
        return out;
    }

    let evenodd = false;
    let mut out = Vec::new();
    for contour in contours.iter() {
        let flat_contour: Vec<f32> = contour.iter().flat_map(|point| [point[0], point[1]]).collect();
        let triangles = triangulate_polygon_internal(&flat_contour);
        for triangle in triangles.chunks_exact(6) {
            let a = [triangle[0], triangle[1]];
            let b = [triangle[2], triangle[3]];
            let c = [triangle[4], triangle[5]];
            let centroid = triangle_centroid(a, b, c);
            let filled = if evenodd {
                contours
                    .iter()
                    .filter(|candidate| point_in_polygon_evenodd(centroid, candidate))
                    .count()
                    % 2
                    == 1
            } else {
                contours
                    .iter()
                    .any(|candidate| point_in_polygon_nonzero(centroid, candidate))
            };
            if filled {
                out.extend_from_slice(triangle);
            }
        }
    }
    out
}

fn commit_line_segment_internal(
    start_x: f32,
    start_y: f32,
    end_x: f32,
    end_y: f32,
    min_length: f32,
) -> Option<(f32, f32, f32, f32)> {
    let min_length = min_length.max(0.0);
    if (end_x - start_x).hypot(end_y - start_y) < min_length {
        return None;
    }
    Some((
        round_metric(start_x),
        round_metric(start_y),
        round_metric(end_x),
        round_metric(end_y),
    ))
}

fn commit_rect_internal(
    start_x: f32,
    start_y: f32,
    end_x: f32,
    end_y: f32,
    min_width: f32,
    min_height: f32,
) -> Option<RectSnapshot> {
    let rect = normalize_world_rect_internal(start_x, start_y, end_x, end_y);
    if rect.w < min_width.max(0.0) || rect.h < min_height.max(0.0) {
        return None;
    }
    Some(rect)
}

fn scale_uniform_corner_radius_internal(
    radius: f32,
    origin_w: f32,
    origin_h: f32,
    next_w: f32,
    next_h: f32,
) -> f32 {
    let origin_w = origin_w.max(1.0);
    let origin_h = origin_h.max(1.0);
    let next_w = next_w.max(1.0);
    let next_h = next_h.max(1.0);
    let scale = (next_w / origin_w).min(next_h / origin_h);
    round_metric((radius * scale).max(0.0).min(next_w.min(next_h) * 0.5))
}

fn scale_corner_radii_internal(
    radii: [f32; 4],
    origin_w: f32,
    origin_h: f32,
    next_w: f32,
    next_h: f32,
) -> [f32; 4] {
    let origin_w = origin_w.max(1.0);
    let origin_h = origin_h.max(1.0);
    let next_w = next_w.max(1.0);
    let next_h = next_h.max(1.0);
    let scale = (next_w / origin_w).min(next_h / origin_h);
    [
        round_metric(
            (radii[0] * scale)
                .max(0.0)
                .min(next_w * 0.5)
                .min(next_h * 0.5),
        ),
        round_metric(
            (radii[1] * scale)
                .max(0.0)
                .min(next_w * 0.5)
                .min(next_h * 0.5),
        ),
        round_metric(
            (radii[2] * scale)
                .max(0.0)
                .min(next_w * 0.5)
                .min(next_h * 0.5),
        ),
        round_metric(
            (radii[3] * scale)
                .max(0.0)
                .min(next_w * 0.5)
                .min(next_h * 0.5),
        ),
    ]
}

#[cfg(test)]
mod tests {
    use super::*;

    fn interaction_node(
        x: f32,
        y: f32,
        w: f32,
        h: f32,
        sort_order: i32,
    ) -> InteractionNodeSnapshot {
        InteractionNodeSnapshot {
            source_id: format!("node-{sort_order}"),
            rect: RectSnapshot { x, y, w, h },
            sort_order,
        }
    }

    #[test]
    fn hit_test_uses_reverse_visual_stack_not_sort_order() {
        let mut engine = Engine::new();
        engine.scene.interaction_nodes = vec![
            interaction_node(0.0, 0.0, 100.0, 100.0, 99),
            interaction_node(10.0, 10.0, 80.0, 80.0, 1),
            interaction_node(20.0, 20.0, 60.0, 60.0, 0),
        ];

        assert_eq!(engine.hit_test_node_at_world_point(30.0, 30.0), 2);
        assert_eq!(engine.hit_test_at_point(30.0, 30.0), "node-0");
    }

    #[test]
    fn world_rect_projection_uses_css_pixels_not_dpr_pixels() {
        let mut engine = Engine::new();
        engine.set_camera(100.0, 50.0, 2.0, 800.0, 600.0, 2.0);

        let projected = engine.world_rect_to_viewport(30.0, 40.0, 20.0, 10.0, 10.0, 20.0);

        assert_eq!(projected, vec![140.0, 90.0, 40.0, 20.0]);
    }

    #[test]
    fn camera_fit_returns_stage_relative_pan_for_js_viewport_state() {
        let mut engine = Engine::new();
        engine.set_camera(0.0, 0.0, 1.0, 1000.0, 800.0, 2.0);

        let projected = engine.fit_camera_to_scene_bounds(
            100.0, 50.0, 400.0, 200.0, 20.0, 20.0, 0.0, 0.0, 20.0, 30.0, 40.0,
        );

        assert!((projected[0] - 2.35).abs() < 1e-4);
        assert!((projected[1] + 215.0).abs() < 1e-4);
        assert!((projected[2] - 32.5).abs() < 1e-4);
    }

    #[test]
    fn zoom_about_point_returns_stage_relative_pan_for_js_viewport_state() {
        let mut engine = Engine::new();
        engine.set_camera(120.0, 210.0, 2.0, 1000.0, 800.0, 2.0);

        let projected =
            engine.zoom_camera_about_viewport_point(4.0, 300.0, 250.0, 1.0, 20.0, 10.0);

        assert_eq!(projected, vec![4.0, -80.0, 160.0]);
    }

    #[test]
    fn center_camera_returns_stage_relative_pan_for_js_viewport_state() {
        let mut engine = Engine::new();
        engine.set_camera(0.0, 0.0, 2.0, 1000.0, 800.0, 2.0);

        let projected =
            engine.center_camera_on_scene_rect(100.0, 50.0, 400.0, 200.0, 20.0, 20.0, 0.0, 0.0);

        assert_eq!(projected, vec![-110.0, 90.0]);
    }

    #[test]
    fn visible_query_nodes_respect_viewport_and_sort_order() {
        let nodes = vec![
            interaction_node(160.0, 10.0, 40.0, 40.0, 3),
            interaction_node(10.0, 10.0, 40.0, 40.0, 2),
            interaction_node(20.0, 20.0, 40.0, 40.0, 1),
        ];
        let viewport = RectSnapshot {
            x: 0.0,
            y: 0.0,
            w: 120.0,
            h: 120.0,
        };

        let visible = visible_query_node_indices(&nodes, Some(&viewport), 0.0, 0.0, 8);

        assert_eq!(visible, vec![2, 1]);
    }

    #[test]
    fn visible_query_nodes_apply_size_thresholds() {
        let nodes = vec![
            interaction_node(10.0, 10.0, 40.0, 18.0, 0),
            interaction_node(20.0, 20.0, 80.0, 32.0, 1),
        ];
        let viewport = RectSnapshot {
            x: 0.0,
            y: 0.0,
            w: 160.0,
            h: 160.0,
        };

        let visible = visible_query_node_indices(&nodes, Some(&viewport), 72.0, 20.0, 8);

        assert_eq!(visible, vec![1]);
    }

    #[test]
    fn normalize_world_rect_handles_reverse_corners() {
        let rect = normalize_world_rect_internal(40.0, 30.0, 10.0, 5.0);

        assert_eq!(rect.x, 10.0);
        assert_eq!(rect.y, 5.0);
        assert_eq!(rect.w, 30.0);
        assert_eq!(rect.h, 25.0);
    }

    #[test]
    fn draft_rect_with_modifiers_supports_centered_square() {
        let draft = draft_rect_with_modifiers_internal(50.0, 60.0, 80.0, 72.0, true, true);

        assert_eq!(draft, (20.0, 30.0, 80.0, 90.0));
    }

    #[test]
    fn path_bounds_from_flat_points_tracks_bounds() {
        let bounds =
            path_bounds_from_flat_points_internal(&[30.0, 20.0, 10.0, 40.0, 18.0, 5.0]).unwrap();

        assert_eq!(bounds.x, 10.0);
        assert_eq!(bounds.y, 5.0);
        assert_eq!(bounds.w, 20.0);
        assert_eq!(bounds.h, 35.0);
    }

    #[test]
    fn compound_polygon_triangulation_preserves_holes() {
        let triangles = triangulate_compound_polygon_internal(
            &[
                0.0, 0.0, 10.0, 0.0, 10.0, 10.0, 0.0, 10.0, 3.0, 3.0, 7.0, 3.0, 7.0,
                7.0, 3.0, 7.0,
            ],
            &[4, 4],
            1,
        );

        assert!(triangles.len() >= 24);
        for chunk in triangles.chunks_exact(6) {
            let cx = (chunk[0] + chunk[2] + chunk[4]) / 3.0;
            let cy = (chunk[1] + chunk[3] + chunk[5]) / 3.0;
            assert!(cx < 3.0 || cx > 7.0 || cy < 3.0 || cy > 7.0);
        }
    }

    #[test]
    fn update_flat_point_rewrites_only_target_index() {
        let updated = update_flat_point_internal(&[10.0, 20.0, 30.0, 40.0], 1, 7.5, 9.25);

        assert_eq!(updated, vec![10.0, 20.0, 7.5, 9.25]);
    }

    #[test]
    fn pen_draft_click_action_handles_close_and_ignore_thresholds() {
        let close_action =
            pen_draft_click_action_internal(&[0.0, 0.0, 30.0, 0.0, 30.0, 30.0], 1.0, 1.0, 2.0);
        let ignore_action =
            pen_draft_click_action_internal(&[0.0, 0.0, 10.0, 10.0], 10.2, 10.2, 1.0);

        assert_eq!(close_action.0, PEN_DRAFT_ACTION_CLOSE);
        assert_eq!(ignore_action.0, PEN_DRAFT_ACTION_IGNORE);
    }

    #[test]
    fn line_box_metrics_tracks_local_coordinates() {
        let metrics = line_box_metrics_internal(30.0, 20.0, 10.0, 40.0);

        assert_eq!(metrics.x, 10.0);
        assert_eq!(metrics.y, 20.0);
        assert_eq!(metrics.w, 20.0);
        assert_eq!(metrics.h, 20.0);
        assert_eq!(metrics.local_start_x, 20.0);
        assert_eq!(metrics.local_start_y, 0.0);
        assert_eq!(metrics.local_end_x, 0.0);
        assert_eq!(metrics.local_end_y, 20.0);
    }

    #[test]
    fn commit_rect_and_line_enforce_thresholds() {
        let rect = commit_rect_internal(0.0, 0.0, 10.0, 9.0, 8.0, 8.0);
        let short_line = commit_line_segment_internal(0.0, 0.0, 2.0, 2.0, 8.0);

        assert!(rect.is_some());
        assert!(short_line.is_none());
    }

    #[test]
    fn scale_corner_radius_helpers_match_expected_scale() {
        let uniform = scale_uniform_corner_radius_internal(12.0, 100.0, 80.0, 50.0, 40.0);
        let radii = scale_corner_radii_internal([12.0, 6.0, 4.0, 2.0], 100.0, 80.0, 50.0, 40.0);

        assert_eq!(uniform, 6.0);
        assert_eq!(radii, [6.0, 3.0, 2.0, 1.0]);
    }

    #[test]
    fn translate_line_segment_offsets_all_points() {
        let segment = translate_line_segment_internal(10.0, 20.0, 30.0, 40.0, 5.5, -3.25);

        assert_eq!(segment, (15.5, 16.75, 35.5, 36.75));
    }

    #[test]
    fn constrain_line_endpoint_snaps_to_eight_way_angles() {
        let snapped = constrain_line_endpoint_internal(0.0, 0.0, 10.0, 2.0);

        assert_eq!(snapped, (10.0, 0.0));
    }

    #[test]
    fn query_scene_patch_updates_one_interaction_node_and_selection_chrome() {
        let mut engine = Engine::new();
        engine
            .set_scene_snapshot_json(
                r#"{
                    "pageId":"page",
                    "pageName":"Page",
                    "bounds":{"x":0,"y":0,"w":500,"h":500},
                    "interactionNodes":[
                        {"sourceId":"node","rect":{"x":10,"y":10,"w":20,"h":20},"sortOrder":0}
                    ],
                    "frameLabelNodes":[],
                    "selectedRect":{"x":10,"y":10,"w":20,"h":20},
                    "viewportCullRect":{"x":0,"y":0,"w":500,"h":500}
                }"#,
            )
            .unwrap();

        assert_eq!(engine.hit_test_node_at_world_point(15.0, 15.0), 0);
        assert!(engine
            .patch_query_scene_json(
                r#"{
                    "expectedPageId":"page",
                    "expectedInteractionNodeCount":1,
                    "expectedFrameLabelNodeCount":0,
                    "interactionNodePatches":[
                        {"index":0,"node":{"sourceId":"node","rect":{"x":100,"y":110,"w":20,"h":20},"sortOrder":0}}
                    ],
                    "selectedRect":{"x":100,"y":110,"w":20,"h":20},
                    "hoveredRect":null,
                    "selectedStrokeColor":[0.2,0.4,0.8,1],
                    "selectedCornerRadius":3,
                    "hoveredCornerRadius":0,
                    "showSelectionHandles":true,
                    "selectionHandleMode":"all",
                    "viewportCullRect":{"x":0,"y":0,"w":500,"h":500}
                }"#,
            )
            .unwrap());

        assert_eq!(engine.hit_test_node_at_world_point(15.0, 15.0), -1);
        assert_eq!(engine.hit_test_node_at_world_point(105.0, 115.0), 0);
        assert_eq!(engine.scene.selected_rect.as_ref().unwrap().x, 100.0);
        assert!(engine.scene.show_selection_handles);
    }

    #[test]
    fn text_quads_sort_and_encode_as_image_commands() {
        let mut engine = Engine::new();
        engine
            .set_scene_snapshot_json(
                r#"{
                    "pageId":"page",
                    "pageName":"Page",
                    "bounds":{"x":0,"y":0,"w":100,"h":100},
                    "showPage":false,
                    "paintedRects":[],
                    "textQuads":[
                        {"x":20,"y":10,"w":30,"h":12,"drawOrder":2,"textureId":9,"opacity":0.6},
                        {"x":5,"y":6,"w":14,"h":8,"drawOrder":1,"textureId":7,"opacity":1,"uvMin":[0.1,0.2],"uvMax":[0.3,0.4]}
                    ],
                    "interactionNodes":[],
                    "frameLabelNodes":[],
                    "selectedRect":null,
                    "hoveredRect":null,
                    "selectedCornerRadius":0,
                    "hoveredCornerRadius":0,
                    "showSelectionHandles":false,
                    "showGrid":false,
                    "showRulers":false,
                    "viewportCullRect":null
                }"#,
            )
            .unwrap();

        engine.frame();

        assert_eq!(engine.scene.text_quads[0].texture_id, 7);
        assert_eq!(engine.commands.len(), 2);
        assert_eq!(engine.commands[0].kind, command::KIND_IMAGE_RECT);
        assert_eq!(engine.commands[0].r, 7.0);
        assert_eq!(engine.commands[0].g, 1.0);
        assert_eq!(engine.commands[0].reserved0, 0.1);
        assert_eq!(engine.commands[0].reserved1, 0.2);
        assert_eq!(engine.commands[0].reserved2, 0.3);
        assert_eq!(engine.commands[0].reserved3, 0.4);
        assert_eq!(engine.commands[1].r, 9.0);
        assert_eq!(engine.commands[1].g, 0.6);
    }

    #[test]
    fn scene_content_interleaves_rects_text_quads_and_text_glyphs() {
        let mut engine = Engine::new();
        engine
            .set_scene_snapshot_json(
                r#"{
                    "pageId":"page",
                    "pageName":"Page",
                    "bounds":{"x":0,"y":0,"w":100,"h":100},
                    "showPage":false,
                    "paintedRects":[
                        {
                            "x":20,
                            "y":20,
                            "w":12,
                            "h":12,
                            "drawOrder":2,
                            "fillColor":[1,0,0,1]
                        }
                    ],
                    "textQuads":[
                        {"x":40,"y":10,"w":14,"h":8,"drawOrder":3,"textureId":17,"opacity":0.8}
                    ],
                    "textGlyphs":[
                        {
                            "x":4,
                            "y":6,
                            "w":9,
                            "h":11,
                            "drawOrder":1,
                            "textureId":11,
                            "color":[0.1,0.2,0.3,1],
                            "uvMin":[0.2,0.3],
                            "uvMax":[0.4,0.5],
                            "sdfRange":6
                        }
                    ],
                    "interactionNodes":[],
                    "frameLabelNodes":[],
                    "selectedRect":null,
                    "hoveredRect":null,
                    "selectedCornerRadius":0,
                    "hoveredCornerRadius":0,
                    "showSelectionHandles":false,
                    "showGrid":false,
                    "showRulers":false,
                    "viewportCullRect":null
                }"#,
            )
            .unwrap();

        engine.frame();

        assert_eq!(engine.commands.len(), 3);
        assert_eq!(engine.commands[0].kind, command::KIND_TEXT_GLYPH);
        assert_eq!(engine.commands[0].line_width, 11.0);
        assert_eq!(engine.commands[0].reserved4, 6.0);
        assert_eq!(engine.commands[1].kind, command::KIND_FILL_RECT);
        assert_eq!(engine.commands[2].kind, command::KIND_IMAGE_RECT);
        assert_eq!(engine.commands[2].r, 17.0);
    }

    #[test]
    fn scene_content_culls_offscreen_commands_before_encoding() {
        let mut engine = Engine::new();
        engine
            .set_scene_snapshot_json(
                r#"{
                    "pageId":"page",
                    "pageName":"Page",
                    "bounds":{"x":0,"y":0,"w":1000,"h":1000},
                    "showPage":false,
                    "paintedRects":[
                        {"x":10,"y":10,"w":20,"h":20,"drawOrder":1,"fillColor":[1,0,0,1]},
                        {"x":500,"y":500,"w":20,"h":20,"drawOrder":2,"fillColor":[0,1,0,1]}
                    ],
                    "textQuads":[
                        {"x":40,"y":40,"w":12,"h":12,"drawOrder":3,"textureId":5},
                        {"x":640,"y":640,"w":12,"h":12,"drawOrder":4,"textureId":6}
                    ],
                    "interactionNodes":[],
                    "frameLabelNodes":[],
                    "selectedRect":null,
                    "hoveredRect":null,
                    "showSelectionHandles":false,
                    "showGrid":false,
                    "showRulers":false,
                    "viewportCullRect":{"x":0,"y":0,"w":100,"h":100}
                }"#,
            )
            .unwrap();

        engine.frame();

        assert_eq!(engine.commands.len(), 2);
        assert_eq!(engine.commands[0].kind, command::KIND_FILL_RECT);
        assert_eq!(engine.commands[1].kind, command::KIND_IMAGE_RECT);
        assert_eq!(engine.command_buffer.len(), engine.commands.len() * command::COMMAND_STRIDE);
    }

    #[test]
    fn scene_resources_json_exports_image_texture_and_gradient_ids() {
        let mut engine = Engine::new();
        engine
            .set_scene_snapshot_json(
                r#"{
                    "pageId":"page",
                    "pageName":"Page",
                    "bounds":{"x":0,"y":0,"w":1000,"h":1000},
                    "showPage":false,
                    "paintedRects":[
                        {
                            "x":10,
                            "y":10,
                            "w":20,
                            "h":20,
                            "drawOrder":1,
                            "fillKind":"image",
                            "imageId":44,
                            "imageOpacity":1
                        },
                        {
                            "x":40,
                            "y":10,
                            "w":20,
                            "h":20,
                            "drawOrder":2,
                            "fillKind":"linearGradient",
                            "gradientId":9,
                            "gradientFrom":[0,0],
                            "gradientTo":[1,1],
                            "gradientColor0":[1,0,0,1],
                            "gradientColor1":[0,0,1,1],
                            "gradientStops":[0.25,0.75],
                            "gradientKind":1,
                            "gradientScaleY":0.4,
                            "gradientAngle":30,
                            "gradientTransform":[0.247726,0.125804,0.494029,-0.130555,0.116881,0.497697],
                            "gradientStopCount":3,
                            "gradientStopColors":[1,0,0,1,0,1,0,0.5,0,0,1,1],
                            "gradientStopOffsets":[0,0.5,1]
                        }
                    ],
                    "textQuads":[
                        {"x":1,"y":1,"w":8,"h":8,"drawOrder":3,"textureId":77}
                    ],
                    "textGlyphs":[
                        {"x":2,"y":2,"w":8,"h":8,"drawOrder":4,"textureId":78,"color":[1,1,1,1]}
                    ],
                    "interactionNodes":[],
                    "frameLabelNodes":[],
                    "showGrid":false,
                    "showRulers":false
                }"#,
            )
            .unwrap();

        let resources: serde_json::Value =
            serde_json::from_str(&engine.scene_resources_json().unwrap()).unwrap();

        assert_eq!(resources["images"][0]["id"], 44);
        assert_eq!(resources["textures"][0]["id"], 77);
        assert_eq!(resources["textures"][1]["id"], 78);
        assert_eq!(resources["gradients"][0]["id"], 9);
        assert_eq!(resources["gradients"][0]["kind"], 1.0);
        assert_eq!(resources["gradients"][0]["scaleY"], 0.4);
        assert_eq!(resources["gradients"][0]["angle"], 30.0);
        assert_eq!(resources["gradients"][0]["transform"][0], 0.247726);
        assert_eq!(resources["gradients"][0]["transform"][5], 0.497697);
        assert_eq!(resources["gradients"][0]["stops"][0]["offset"], 0.0);
        assert_eq!(resources["gradients"][0]["stops"][1]["color"][1], 1.0);
        assert_eq!(resources["gradients"][0]["stops"][1]["color"][3], 0.5);
        assert_eq!(resources["gradients"][0]["stops"][2]["color"][2], 1.0);
    }

    #[test]
    fn rotated_solid_painted_rect_emits_triangle_commands() {
        let mut engine = Engine::new();
        engine
            .set_scene_snapshot_json(
                r#"{
                    "pageId":"page",
                    "pageName":"Page",
                    "bounds":{"x":0,"y":0,"w":200,"h":200},
                    "showPage":false,
                    "paintedRects":[
                        {
                            "x":10,
                            "y":20,
                            "w":30,
                            "h":10,
                            "drawOrder":1,
                            "fillColor":[1,0,0,1],
                            "rotation":90
                        }
                    ],
                    "interactionNodes":[],
                    "frameLabelNodes":[],
                    "selectedRect":null,
                    "hoveredRect":null,
                    "showSelectionHandles":false,
                    "showGrid":false,
                    "showRulers":false,
                    "viewportCullRect":{"x":0,"y":0,"w":200,"h":200}
                }"#,
            )
            .unwrap();

        engine.frame();

        assert_eq!(engine.commands.len(), 2);
        assert_eq!(engine.commands[0].kind, command::KIND_FILL_TRIANGLE);
        assert_eq!(engine.commands[1].kind, command::KIND_FILL_TRIANGLE);
        assert!((engine.commands[0].x0 - 10.0).abs() < 1e-4);
        assert!((engine.commands[0].y0 - 20.0).abs() < 1e-4);
        assert!((engine.commands[0].x1 - 10.0).abs() < 1e-4);
        assert!((engine.commands[0].y1 - 50.0).abs() < 1e-4);
        assert!((engine.commands[0].line_width - 0.0).abs() < 1e-4);
        assert!((engine.commands[0].reserved0 - 50.0).abs() < 1e-4);
    }

    fn stroke_command_for_align(align: &str) -> GpuCommand {
        let mut engine = Engine::new();
        let json = format!(
            r#"{{
                "pageId":"page",
                "pageName":"Page",
                "bounds":{{"x":0,"y":0,"w":200,"h":200}},
                "showPage":false,
                "paintedRects":[
                    {{
                        "x":10,
                        "y":20,
                        "w":80,
                        "h":40,
                        "cornerRadius":6,
                        "drawOrder":1,
                        "fillColor":[1,1,1,1],
                        "strokeColor":[0,0,0,1],
                        "strokeWidth":4,
                        "strokeAlign":"{align}"
                    }}
                ],
                "interactionNodes":[],
                "frameLabelNodes":[],
                "selectedRect":null,
                "hoveredRect":null,
                "showSelectionHandles":false,
                "showGrid":false,
                "showRulers":false,
                "viewportCullRect":null
            }}"#
        );
        engine.set_scene_snapshot_json(&json).unwrap();
        engine.frame();
        // [0] fill, [1] stroke
        engine.commands[1]
    }

    #[test]
    fn stroke_alignment_center_expands_rect_by_half_stroke_each_side() {
        let stroke = stroke_command_for_align("");

        assert_eq!(stroke.kind, command::KIND_STROKE_ROUND_RECT);
        // CENTER: fill (10, 20, 80, 40) with sw=4 → outer u_rect (8, 18, 84, 44).
        assert!((stroke.x0 - 8.0).abs() < 1e-4);
        assert!((stroke.y0 - 18.0).abs() < 1e-4);
        assert!((stroke.x1 - 84.0).abs() < 1e-4);
        assert!((stroke.y1 - 44.0).abs() < 1e-4);
        // Corner grows by sw/2.
        assert!((stroke.reserved0 - 8.0).abs() < 1e-4);
        // Stroke width preserved.
        assert!((stroke.line_width - 4.0).abs() < 1e-4);
    }

    #[test]
    fn stroke_alignment_inside_keeps_fill_rect() {
        let stroke = stroke_command_for_align("INSIDE");

        // INSIDE: u_rect = fill rect, corner unchanged.
        assert!((stroke.x0 - 10.0).abs() < 1e-4);
        assert!((stroke.y0 - 20.0).abs() < 1e-4);
        assert!((stroke.x1 - 80.0).abs() < 1e-4);
        assert!((stroke.y1 - 40.0).abs() < 1e-4);
        assert!((stroke.reserved0 - 6.0).abs() < 1e-4);
        assert!((stroke.line_width - 4.0).abs() < 1e-4);
    }

    #[test]
    fn stroke_alignment_outside_expands_rect_by_full_stroke_each_side() {
        let stroke = stroke_command_for_align("OUTSIDE");

        // OUTSIDE: fill (10, 20, 80, 40) with sw=4 → outer u_rect (6, 16, 88, 48).
        assert!((stroke.x0 - 6.0).abs() < 1e-4);
        assert!((stroke.y0 - 16.0).abs() < 1e-4);
        assert!((stroke.x1 - 88.0).abs() < 1e-4);
        assert!((stroke.y1 - 48.0).abs() < 1e-4);
        // Corner grows by full sw.
        assert!((stroke.reserved0 - 10.0).abs() < 1e-4);
        assert!((stroke.line_width - 4.0).abs() < 1e-4);
    }

    #[test]
    fn selection_outline_and_handles_use_snapshot_stroke_color() {
        let mut engine = Engine::new();
        engine
            .set_scene_snapshot_json(
                r#"{
                    "pageId":"page",
                    "pageName":"Page",
                    "bounds":{"x":0,"y":0,"w":200,"h":200},
                    "showPage":false,
                    "paintedRects":[],
                    "interactionNodes":[],
                    "frameLabelNodes":[],
                    "selectedRect":{"x":10,"y":20,"w":80,"h":40},
                    "selectedStrokeColor":[0.5922,0.2784,1,1],
                    "showSelectionHandles":true,
                    "selectionHandleMode":"corners",
                    "showGrid":false,
                    "showRulers":false
                }"#,
            )
            .unwrap();

        engine.frame();

        let purple_commands: Vec<&GpuCommand> = engine
            .commands
            .iter()
            .filter(|command| {
                (command.r - 0.5922).abs() < 1e-4
                    && (command.g - 0.2784).abs() < 1e-4
                    && (command.b - 1.0).abs() < 1e-4
                    && (command.a - 1.0).abs() < 1e-4
            })
            .collect();
        assert!(!purple_commands.is_empty());
        assert!(purple_commands.len() > 4, "outline and handle borders must both use the custom color");
    }

    #[test]
    fn aspect_locked_resize_uses_the_larger_requested_scale() {
        let engine = Engine::new();
        for (width, height, requested_width, requested_height, expected_width, expected_height) in [
            (300.0, 52.0, 151.0, 11.0, 151.0, 26.17),
            (300.0, 52.0, 151.0, 88.0, 507.69, 88.0),
            (52.0, 300.0, 11.0, 151.0, 26.17, 151.0),
            (52.0, 300.0, 88.0, 151.0, 88.0, 507.69),
        ] {
            for (handle, west, north) in [(1, true, true), (3, false, true), (5, false, false), (7, true, false)] {
                let x = -225.0 + if west { width - requested_width } else { requested_width };
                let y = -355.0 + if north { height - requested_height } else { requested_height };
                let result = engine.resize_rect_with_modifiers(-225.0, -355.0, width, height, handle, x, y, true, false);
                assert!((result[2] - expected_width).abs() < 0.011, "handle {handle} width");
                assert!((result[3] - expected_height).abs() < 0.011, "handle {handle} height");
                assert!((result[0] + if west { result[2] } else { 0.0 } - (-225.0 + if west { width } else { 0.0 })).abs() < 0.011);
                assert!((result[1] + if north { result[3] } else { 0.0 } - (-355.0 + if north { height } else { 0.0 })).abs() < 0.011);
            }
        }
    }

    #[test]
    fn compressed_far_zoom_selection_chrome_resolves_nearest_handle() {
        let mut engine = Engine::new();
        engine
            .set_scene_snapshot_json(
                r#"{
                    "pageId":"0:1",
                    "pageName":"Page 1",
                    "bounds":{"x":-3517,"y":-1616,"w":6994,"h":2845.88},
                    "showPage":false,
                    "paintedRects":[],
                    "interactionNodes":[],
                    "frameLabelNodes":[],
                    "selectedRect":{"x":1532,"y":-1616,"w":1945,"h":168},
                    "showSelectionHandles":true,
                    "selectionHandleMode":"all",
                    "showGrid":false,
                    "showRulers":false
                }"#,
            )
            .unwrap();
        engine.set_camera(540.0, 360.0, 0.02, 1200.0, 800.0, 2.0);

        let selected = engine.scene.selected_rect.as_ref().unwrap();
        let bounds = engine.scene.bounds.normalized();
        for (index, (world_x, world_y)) in selection_handle_centers(selected).iter().enumerate() {
            let viewport_x = engine.camera.scene_to_screen_x(*world_x - bounds.x);
            let viewport_y = engine.camera.scene_to_screen_y(*world_y - bounds.y);
            assert_eq!(
                engine.selection_handle_at_viewport_point(viewport_x, viewport_y, 6.0),
                selection_handle_code(index),
                "exact handle center at index {index} must keep its identity"
            );
        }
    }
}
