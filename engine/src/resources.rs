// FILE: resources.rs
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};

use crate::snapshot::{PaintedRectFillKind, SceneSnapshot};

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ImageResourceRef {
    pub id: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GradientStop {
    pub offset: f32,
    pub color: [f32; 4],
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LinearGradientResource {
    pub id: u32,
    pub start: [f32; 2],
    pub end: [f32; 2],
    #[serde(default)]
    pub kind: f32,
    #[serde(default = "default_gradient_scale_y")]
    pub scale_y: f32,
    #[serde(default)]
    pub angle: f32,
    #[serde(default)]
    pub transform: Vec<f32>,
    pub stops: Vec<GradientStop>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct SceneResources {
    pub images: Vec<ImageResourceRef>,
    pub textures: Vec<ImageResourceRef>,
    pub gradients: Vec<LinearGradientResource>,
}

pub fn collect_scene_resources(scene: &SceneSnapshot) -> SceneResources {
    let mut image_ids = BTreeSet::new();
    let mut texture_ids = BTreeSet::new();
    let mut gradients = BTreeMap::new();

    for rect in &scene.painted_rects {
        match rect.fill_kind {
            PaintedRectFillKind::Image => {
                if rect.image_id > 0 {
                    image_ids.insert(rect.image_id);
                }
            }
            PaintedRectFillKind::LinearGradient => {
                if rect.gradient_id > 0 {
                    gradients
                        .entry(rect.gradient_id)
                        .or_insert_with(|| LinearGradientResource {
                            id: rect.gradient_id,
                            start: rect.gradient_from,
                            end: rect.gradient_to,
                            kind: rect.gradient_kind,
                            scale_y: rect.gradient_scale_y,
                            angle: rect.gradient_angle,
                            transform: rect.gradient_transform.clone(),
                            stops: gradient_stops_for_rect(rect),
                        });
                }
            }
            _ => {}
        }
    }

    for quad in &scene.text_quads {
        if quad.texture_id > 0 {
            texture_ids.insert(quad.texture_id);
        }
    }
    for glyph in &scene.text_glyphs {
        if glyph.texture_id > 0 {
            texture_ids.insert(glyph.texture_id);
        }
    }

    SceneResources {
        images: image_ids
            .into_iter()
            .map(|id| ImageResourceRef { id })
            .collect(),
        textures: texture_ids
            .into_iter()
            .map(|id| ImageResourceRef { id })
            .collect(),
        gradients: gradients.into_values().collect(),
    }
}

fn default_gradient_scale_y() -> f32 {
    1.0
}

fn gradient_stops_for_rect(rect: &crate::snapshot::PaintedRectSnapshot) -> Vec<GradientStop> {
    let declared_count = (rect.gradient_stop_count as usize).clamp(2, 8);
    let available_count = (rect.gradient_stop_colors.len() / 4)
        .min(rect.gradient_stop_offsets.len())
        .min(8);
    let mut stops = Vec::with_capacity(declared_count);
    if available_count >= 2 {
        for index in 0..available_count.min(declared_count) {
            let color_offset = index * 4;
            stops.push(GradientStop {
                offset: rect.gradient_stop_offsets[index].clamp(0.0, 1.0),
                color: [
                    rect.gradient_stop_colors[color_offset].clamp(0.0, 1.0),
                    rect.gradient_stop_colors[color_offset + 1].clamp(0.0, 1.0),
                    rect.gradient_stop_colors[color_offset + 2].clamp(0.0, 1.0),
                    rect.gradient_stop_colors[color_offset + 3].clamp(0.0, 1.0),
                ],
            });
        }
    }
    if stops.len() < 2 {
        stops.clear();
        stops.push(GradientStop {
            offset: rect.gradient_stops[0],
            color: rect.gradient_color0,
        });
        stops.push(GradientStop {
            offset: rect.gradient_stops[1],
            color: rect.gradient_color1,
        });
    }
    stops.sort_by(|left, right| left.offset.total_cmp(&right.offset));
    stops.truncate(8);
    stops
}
