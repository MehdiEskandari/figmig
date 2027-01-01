use std::cmp::Ordering;
use std::ffi::c_void;
use std::ptr;

mod manifest;
mod vector;

use manifest::DocumentGraph;
pub use vector::{FigmigVectorJob, FigmigVectorMeshBatch, FigmigVectorVertex};

const LEAF_CAPACITY: usize = 16;
const SELECTED_FLAG: u32 = 1;
const NO_INDEX: u32 = u32::MAX;

pub const FIGMIG_SCENE_UPDATE_GEOMETRY: u32 = 1 << 0;
pub const FIGMIG_SCENE_UPDATE_APPEARANCE: u32 = 1 << 1;
const FIGMIG_SCENE_UPDATE_MASK: u32 = FIGMIG_SCENE_UPDATE_GEOMETRY | FIGMIG_SCENE_UPDATE_APPEARANCE;

pub const FIGMIG_PAINT_KIND_ANALYTIC: u16 = 1;
pub const FIGMIG_PAINT_KIND_VECTOR: u16 = 2;
pub const FIGMIG_PAINT_KIND_TEXT: u16 = 3;
pub const FIGMIG_PAINT_KIND_IMAGE: u16 = 4;

pub const FIGMIG_IMAGE_SCALE_FILL: u16 = 0;
pub const FIGMIG_IMAGE_SCALE_STRETCH: u16 = 1;

#[repr(C)]
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct FigmigBounds {
    pub min_x: f32,
    pub min_y: f32,
    pub max_x: f32,
    pub max_y: f32,
}

#[repr(C)]
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct FigmigAffineTransform {
    pub m00: f32,
    pub m01: f32,
    pub m02: f32,
    pub m10: f32,
    pub m11: f32,
    pub m12: f32,
}

impl Default for FigmigAffineTransform {
    fn default() -> Self {
        Self {
            m00: 1.0,
            m01: 0.0,
            m02: 0.0,
            m10: 0.0,
            m11: 1.0,
            m12: 0.0,
        }
    }
}

impl FigmigBounds {
    fn empty() -> Self {
        Self {
            min_x: f32::INFINITY,
            min_y: f32::INFINITY,
            max_x: f32::NEG_INFINITY,
            max_y: f32::NEG_INFINITY,
        }
    }

    fn from_item(item: &FigmigRenderItem) -> Self {
        Self {
            min_x: item.x,
            min_y: item.y,
            max_x: item.x + item.width,
            max_y: item.y + item.height,
        }
    }

    fn from_paint_item(item: &FigmigPaintItem) -> Self {
        item.bounds
    }

    fn include(&mut self, other: Self) {
        self.min_x = self.min_x.min(other.min_x);
        self.min_y = self.min_y.min(other.min_y);
        self.max_x = self.max_x.max(other.max_x);
        self.max_y = self.max_y.max(other.max_y);
    }

    fn intersects(&self, other: &Self) -> bool {
        self.max_x >= other.min_x
            && self.min_x <= other.max_x
            && self.max_y >= other.min_y
            && self.min_y <= other.max_y
    }

    fn contains(&self, x: f32, y: f32) -> bool {
        x >= self.min_x && x <= self.max_x && y >= self.min_y && y <= self.max_y
    }

    fn width(&self) -> f32 {
        (self.max_x - self.min_x).max(0.0)
    }

    fn height(&self) -> f32 {
        (self.max_y - self.min_y).max(0.0)
    }

    fn area(&self) -> f32 {
        self.width() * self.height()
    }

    fn is_finite(&self) -> bool {
        self.min_x.is_finite()
            && self.min_y.is_finite()
            && self.max_x.is_finite()
            && self.max_y.is_finite()
    }
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct FigmigRenderItem {
    pub id: u64,
    pub x: f32,
    pub y: f32,
    pub width: f32,
    pub height: f32,
    pub rgba8: u32,
    pub corner_radius: f32,
    pub flags: u32,
    pub reserved: u32,
}

/// One node-level entry in the globally ordered, spatially queried paint list.
///
/// `resource_index` addresses the type-specific retained array. Paint items are
/// deliberately node-granular: text glyphs and vector triangles keep their own
/// contiguous ranges while culling and hit testing stay independent of payload
/// expansion.
#[repr(C)]
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct FigmigPaintItem {
    pub id: u64,
    pub bounds: FigmigBounds,
    pub resource_index: u32,
    pub kind: u16,
    pub flags: u16,
}

/// One renderer-ready update produced by the semantic/computed-scene lane.
///
/// This is intentionally not the public document editing model. It is the
/// compact downstream contract used after document rules and layout have
/// resolved a stable render item.
#[repr(C)]
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct FigmigSceneItemUpdate {
    pub id: u64,
    pub field_mask: u32,
    pub rgba8: u32,
    pub x: f32,
    pub y: f32,
    pub width: f32,
    pub height: f32,
    pub corner_radius: f32,
    pub reserved: u32,
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct FigmigDirtyRange {
    pub first_item: u32,
    pub item_count: u32,
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct FigmigPrimitiveRange {
    pub first: u32,
    pub count: u32,
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct FigmigTextLayoutItem {
    pub id: u64,
    pub transform: FigmigAffineTransform,
    pub local_width: f32,
    pub local_height: f32,
    pub text_offset: u32,
    pub text_length: u32,
    pub font_family_offset: u32,
    pub font_family_length: u32,
    pub font_style_offset: u32,
    pub font_style_length: u32,
    pub rgba8: u32,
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

#[repr(C)]
#[derive(Clone, Copy, Debug)]
pub struct FigmigTextLayoutBatch {
    pub items: *const FigmigTextLayoutItem,
    pub item_count: usize,
    pub string_bytes: *const u8,
    pub string_byte_count: usize,
    pub revision: u64,
    pub topology_revision: u64,
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct FigmigImageLayoutItem {
    pub id: u64,
    pub transform: FigmigAffineTransform,
    pub local_width: f32,
    pub local_height: f32,
    pub asset_ref_offset: u32,
    pub asset_ref_length: u32,
    pub asset_url_offset: u32,
    pub asset_url_length: u32,
    pub paint_transform: FigmigAffineTransform,
    pub opacity: f32,
    pub corner_radius: f32,
    pub original_width: u32,
    pub original_height: u32,
    pub scale_mode: u16,
    pub flags: u16,
}

#[repr(C)]
#[derive(Clone, Copy, Debug)]
pub struct FigmigImageLayoutBatch {
    pub items: *const FigmigImageLayoutItem,
    pub item_count: usize,
    pub string_bytes: *const u8,
    pub string_byte_count: usize,
    pub revision: u64,
    pub topology_revision: u64,
}

impl Default for FigmigImageLayoutBatch {
    fn default() -> Self {
        Self {
            items: ptr::null(),
            item_count: 0,
            string_bytes: ptr::null(),
            string_byte_count: 0,
            revision: 0,
            topology_revision: 0,
        }
    }
}

impl Default for FigmigTextLayoutBatch {
    fn default() -> Self {
        Self {
            items: ptr::null(),
            item_count: 0,
            string_bytes: ptr::null(),
            string_byte_count: 0,
            revision: 0,
            topology_revision: 0,
        }
    }
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Default)]
pub struct FigmigCamera {
    pub origin_x: f32,
    pub origin_y: f32,
    pub viewport_width: f32,
    pub viewport_height: f32,
    pub scale: f32,
    pub overscan_points: f32,
}

#[repr(C)]
#[derive(Clone, Copy, Debug)]
pub struct FigmigFramePacket {
    pub all_items: *const FigmigRenderItem,
    pub visible_indices: *const u32,
    pub all_paint_items: *const FigmigPaintItem,
    pub visible_paint_indices: *const u32,
    pub selected_item: *const FigmigRenderItem,
    pub dirty_ranges: *const FigmigDirtyRange,
    pub visible_count: usize,
    pub total_node_count: usize,
    pub visible_paint_count: usize,
    pub total_paint_item_count: usize,
    pub dirty_range_count: usize,
    pub revision: u64,
    pub delta_base_revision: u64,
    pub topology_revision: u64,
    pub document_bounds: FigmigBounds,
}

impl Default for FigmigFramePacket {
    fn default() -> Self {
        Self {
            all_items: ptr::null(),
            visible_indices: ptr::null(),
            all_paint_items: ptr::null(),
            visible_paint_indices: ptr::null(),
            selected_item: ptr::null(),
            dirty_ranges: ptr::null(),
            visible_count: 0,
            total_node_count: 0,
            visible_paint_count: 0,
            total_paint_item_count: 0,
            dirty_range_count: 0,
            revision: 0,
            delta_base_revision: 0,
            topology_revision: 0,
            document_bounds: FigmigBounds::default(),
        }
    }
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Default)]
pub struct FigmigCoreStats {
    pub logical_node_count: usize,
    pub render_item_count: usize,
    pub text_layout_item_count: usize,
    pub image_layout_item_count: usize,
    pub paint_item_count: usize,
    pub page_count: usize,
    pub active_page_index: usize,
    pub unsupported_visible_node_count: usize,
    pub render_item_bytes: usize,
    pub text_layout_item_bytes: usize,
    pub image_layout_item_bytes: usize,
    pub paint_item_bytes: usize,
    pub document_graph_bytes: usize,
    pub spatial_index_bytes: usize,
    pub scratch_capacity_bytes: usize,
    pub spatial_refit_leaf_events: usize,
    pub spatial_rebuild_recommended: u32,
    pub _padding: u32,
    pub revision: u64,
    pub topology_revision: u64,
}

#[repr(C)]
#[derive(Clone, Copy, Debug)]
pub struct FigmigPageInfo {
    pub id: u64,
    pub source_id_bytes: *const u8,
    pub source_id_length: usize,
    pub name_bytes: *const u8,
    pub name_length: usize,
    pub node_count: usize,
    pub background_rgba8: u32,
}

impl Default for FigmigPageInfo {
    fn default() -> Self {
        Self {
            id: 0,
            source_id_bytes: ptr::null(),
            source_id_length: 0,
            name_bytes: ptr::null(),
            name_length: 0,
            node_count: 0,
            background_rgba8: 0,
        }
    }
}

#[repr(C)]
#[derive(Clone, Copy, Debug)]
pub struct FigmigNodeInfo {
    pub id: u64,
    pub parent_index: u32,
    pub kind: u16,
    pub _padding: u16,
    pub presentation_flags: u32,
    pub source_id_bytes: *const u8,
    pub source_id_length: usize,
    pub name_bytes: *const u8,
    pub name_length: usize,
    pub transform: FigmigAffineTransform,
    pub local_width: f32,
    pub local_height: f32,
    pub bounds: FigmigBounds,
}

impl Default for FigmigNodeInfo {
    fn default() -> Self {
        Self {
            id: 0,
            parent_index: u32::MAX,
            kind: 0,
            _padding: 0,
            presentation_flags: 0,
            source_id_bytes: ptr::null(),
            source_id_length: 0,
            name_bytes: ptr::null(),
            name_length: 0,
            transform: FigmigAffineTransform::default(),
            local_width: 0.0,
            local_height: 0.0,
            bounds: FigmigBounds::default(),
        }
    }
}

#[derive(Clone, Copy, Debug)]
struct BvhNode {
    bounds: FigmigBounds,
    first: u32,
    count: u32,
    right: u32,
    parent: u32,
    is_leaf: bool,
}

impl BvhNode {
    fn leaf(bounds: FigmigBounds, first: usize, count: usize) -> Self {
        Self {
            bounds,
            first: first as u32,
            count: count as u32,
            right: 0,
            parent: NO_INDEX,
            is_leaf: true,
        }
    }

    fn branch(bounds: FigmigBounds, left: usize, right: usize) -> Self {
        Self {
            bounds,
            first: left as u32,
            count: 0,
            right: right as u32,
            parent: NO_INDEX,
            is_leaf: false,
        }
    }
}

pub struct FigmigCore {
    document: Option<DocumentGraph>,
    active_page_index: usize,
    items: Vec<FigmigRenderItem>,
    text_layout_items: Vec<FigmigTextLayoutItem>,
    image_layout_items: Vec<FigmigImageLayoutItem>,
    paint_items: Vec<FigmigPaintItem>,
    analytic_paint_indices: Vec<u32>,
    stable_item_indices: Vec<(u64, u32)>,
    stable_paint_indices: Vec<(u64, u32)>,
    morton_order: Vec<u32>,
    item_leaf_indices: Vec<u32>,
    bvh: Vec<BvhNode>,
    bvh_root: Option<u32>,
    document_bounds: FigmigBounds,
    visible_indices: Vec<u32>,
    visible_paint_indices: Vec<u32>,
    visibility_marks: Vec<u32>,
    visibility_epoch: u32,
    traversal_stack: Vec<u32>,
    dirty_item_indices: Vec<u32>,
    dirty_leaf_indices: Vec<u32>,
    dirty_ranges: Vec<FigmigDirtyRange>,
    spatial_refit_leaf_events: usize,
    spatial_rebuild_recommended: bool,
    selected_index: Option<usize>,
    selected_paint_index: Option<usize>,
    selected_item: Option<FigmigRenderItem>,
    revision: u64,
    delta_base_revision: u64,
    topology_revision: u64,
}

impl FigmigCore {
    fn synthetic(node_count: usize, seed: u64) -> Self {
        let node_count = node_count.min(u32::MAX as usize);
        let columns = (node_count as f64).sqrt().ceil().max(1.0) as usize;
        let mut random = SplitMix64::new(seed);
        let mut items = Vec::with_capacity(node_count);
        let mut document_bounds = FigmigBounds::empty();

        for index in 0..node_count {
            let column = index % columns;
            let row = index / columns;
            let jitter_x = random.next_unit_f32() * 5.0;
            let jitter_y = random.next_unit_f32() * 5.0;
            let width = 24.0 + random.next_unit_f32() * 24.0;
            let height = 18.0 + random.next_unit_f32() * 30.0;
            let x = column as f32 * 56.0 + jitter_x;
            let y = row as f32 * 56.0 + jitter_y;
            let color_index = random.next_u64() as usize % SYNTHETIC_COLORS.len();
            let item = FigmigRenderItem {
                id: index as u64 + 1,
                x,
                y,
                width,
                height,
                rgba8: SYNTHETIC_COLORS[color_index],
                corner_radius: 2.0 + random.next_unit_f32() * 9.0,
                flags: 0,
                reserved: 0,
            };
            document_bounds.include(FigmigBounds::from_item(&item));
            items.push(item);
        }

        if node_count == 0 {
            document_bounds = FigmigBounds::default();
        }

        let paint_items = items
            .iter()
            .enumerate()
            .map(|(index, item)| FigmigPaintItem {
                id: item.id,
                bounds: FigmigBounds::from_item(item),
                resource_index: index as u32,
                kind: FIGMIG_PAINT_KIND_ANALYTIC,
                flags: 0,
            })
            .collect::<Vec<_>>();

        let mut core = Self {
            document: None,
            active_page_index: 0,
            items,
            text_layout_items: Vec::new(),
            image_layout_items: Vec::new(),
            paint_items,
            analytic_paint_indices: Vec::new(),
            stable_item_indices: Vec::new(),
            stable_paint_indices: Vec::new(),
            morton_order: Vec::new(),
            item_leaf_indices: Vec::new(),
            bvh: Vec::new(),
            bvh_root: None,
            document_bounds,
            visible_indices: Vec::new(),
            visible_paint_indices: Vec::new(),
            visibility_marks: vec![0; node_count],
            visibility_epoch: 0,
            traversal_stack: Vec::with_capacity(128),
            dirty_item_indices: Vec::with_capacity(16),
            dirty_leaf_indices: Vec::with_capacity(16),
            dirty_ranges: Vec::with_capacity(8),
            spatial_refit_leaf_events: 0,
            spatial_rebuild_recommended: false,
            selected_index: None,
            selected_paint_index: None,
            selected_item: None,
            revision: 1,
            delta_base_revision: 0,
            topology_revision: 1,
        };
        core.rebuild_spatial_index();
        core.set_full_dirty_range();
        core
    }

    fn from_manifest(input: &[u8]) -> Result<Self, String> {
        let document = DocumentGraph::parse(input)?;
        let items = document.active_page_items(0)?;
        let text_layout_items = document.active_page_text_layout_items(0)?;
        let image_layout_items = document.active_page_image_layout_items(0)?;
        let paint_items = document.active_page_paint_items(0)?;
        let mut core = Self {
            document: Some(document),
            active_page_index: 0,
            items,
            text_layout_items,
            image_layout_items,
            paint_items,
            analytic_paint_indices: Vec::new(),
            stable_item_indices: Vec::new(),
            stable_paint_indices: Vec::new(),
            morton_order: Vec::new(),
            item_leaf_indices: Vec::new(),
            bvh: Vec::new(),
            bvh_root: None,
            document_bounds: FigmigBounds::default(),
            visible_indices: Vec::new(),
            visible_paint_indices: Vec::new(),
            visibility_marks: Vec::new(),
            visibility_epoch: 0,
            traversal_stack: Vec::with_capacity(128),
            dirty_item_indices: Vec::with_capacity(16),
            dirty_leaf_indices: Vec::with_capacity(16),
            dirty_ranges: Vec::with_capacity(8),
            spatial_refit_leaf_events: 0,
            spatial_rebuild_recommended: false,
            selected_index: None,
            selected_paint_index: None,
            selected_item: None,
            revision: 1,
            delta_base_revision: 0,
            topology_revision: 1,
        };
        core.rebuild_spatial_index();
        core.set_full_dirty_range();
        Ok(core)
    }

    fn set_active_page(&mut self, page_index: usize) -> bool {
        let Some(document) = self.document.as_ref() else {
            return page_index == 0;
        };
        if page_index >= document.pages.len() {
            return false;
        }
        if page_index == self.active_page_index {
            return true;
        }
        let Ok(items) = document.active_page_items(page_index) else {
            return false;
        };
        let Ok(text_layout_items) = document.active_page_text_layout_items(page_index) else {
            return false;
        };
        let Ok(image_layout_items) = document.active_page_image_layout_items(page_index) else {
            return false;
        };
        let Ok(paint_items) = document.active_page_paint_items(page_index) else {
            return false;
        };
        self.delta_base_revision = self.revision;
        self.items = items;
        self.text_layout_items = text_layout_items;
        self.image_layout_items = image_layout_items;
        self.paint_items = paint_items;
        self.active_page_index = page_index;
        self.selected_index = None;
        self.selected_paint_index = None;
        self.selected_item = None;
        self.revision = self.revision.wrapping_add(1).max(1);
        self.topology_revision = self.topology_revision.wrapping_add(1).max(1);
        self.rebuild_spatial_index();
        self.set_full_dirty_range();
        true
    }

    fn rebuild_spatial_index(&mut self) {
        self.spatial_refit_leaf_events = 0;
        self.spatial_rebuild_recommended = false;
        self.document_bounds = FigmigBounds::empty();
        for item in &self.paint_items {
            self.document_bounds
                .include(FigmigBounds::from_paint_item(item));
        }
        if self.paint_items.is_empty() {
            self.document_bounds = FigmigBounds::default();
        }
        self.stable_item_indices.clear();
        self.stable_item_indices.extend(
            self.items
                .iter()
                .enumerate()
                .map(|(index, item)| (item.id, index as u32)),
        );
        self.stable_item_indices
            .sort_unstable_by_key(|entry| entry.0);
        self.stable_paint_indices.clear();
        self.stable_paint_indices.extend(
            self.paint_items
                .iter()
                .enumerate()
                .map(|(index, item)| (item.id, index as u32)),
        );
        self.stable_paint_indices
            .sort_unstable_by_key(|entry| entry.0);
        self.analytic_paint_indices.clear();
        self.analytic_paint_indices
            .resize(self.items.len(), NO_INDEX);
        for (paint_index, paint_item) in self.paint_items.iter().enumerate() {
            if paint_item.kind == FIGMIG_PAINT_KIND_ANALYTIC {
                let resource_index = paint_item.resource_index as usize;
                if resource_index < self.analytic_paint_indices.len() {
                    self.analytic_paint_indices[resource_index] = paint_index as u32;
                }
            }
        }
        self.visibility_marks.clear();
        self.visibility_marks.resize(self.paint_items.len(), 0);
        self.visible_indices.clear();
        self.visible_paint_indices.clear();
        self.morton_order.clear();
        self.item_leaf_indices.clear();
        self.item_leaf_indices
            .resize(self.paint_items.len(), NO_INDEX);
        self.bvh.clear();
        self.bvh_root = None;
        if self.paint_items.is_empty() {
            return;
        }

        let document_bounds = self.document_bounds;
        let inverse_width = 1.0 / document_bounds.width().max(1.0);
        let inverse_height = 1.0 / document_bounds.height().max(1.0);
        let mut keyed_indices: Vec<(u32, u32)> = self
            .paint_items
            .iter()
            .enumerate()
            .map(|(index, item)| {
                let center_x = (item.bounds.min_x + item.bounds.max_x) * 0.5;
                let center_y = (item.bounds.min_y + item.bounds.max_y) * 0.5;
                let normalized_x =
                    ((center_x - document_bounds.min_x) * inverse_width).clamp(0.0, 1.0);
                let normalized_y =
                    ((center_y - document_bounds.min_y) * inverse_height).clamp(0.0, 1.0);
                let x = (normalized_x * 65535.0) as u16;
                let y = (normalized_y * 65535.0) as u16;
                (morton_2d(x, y), index as u32)
            })
            .collect();
        keyed_indices.sort_unstable_by(|left, right| match left.0.cmp(&right.0) {
            Ordering::Equal => left.1.cmp(&right.1),
            order => order,
        });
        self.morton_order
            .extend(keyed_indices.into_iter().map(|(_, index)| index));

        let mut level = Vec::with_capacity(self.morton_order.len().div_ceil(LEAF_CAPACITY));
        for first in (0..self.morton_order.len()).step_by(LEAF_CAPACITY) {
            let end = (first + LEAF_CAPACITY).min(self.morton_order.len());
            let mut bounds = FigmigBounds::empty();
            for item_index in &self.morton_order[first..end] {
                bounds.include(FigmigBounds::from_paint_item(
                    &self.paint_items[*item_index as usize],
                ));
            }
            let node_index = self.bvh.len();
            self.bvh.push(BvhNode::leaf(bounds, first, end - first));
            for item_index in &self.morton_order[first..end] {
                self.item_leaf_indices[*item_index as usize] = node_index as u32;
            }
            level.push(node_index);
        }

        while level.len() > 1 {
            let mut next = Vec::with_capacity(level.len().div_ceil(2));
            for pair in level.chunks(2) {
                if pair.len() == 1 {
                    next.push(pair[0]);
                    continue;
                }
                let left = pair[0];
                let right = pair[1];
                let mut bounds = self.bvh[left].bounds;
                bounds.include(self.bvh[right].bounds);
                let node_index = self.bvh.len();
                self.bvh.push(BvhNode::branch(bounds, left, right));
                self.bvh[left].parent = node_index as u32;
                self.bvh[right].parent = node_index as u32;
                next.push(node_index);
            }
            level = next;
        }
        self.bvh_root = level.first().copied().map(|value| value as u32);
        if let Some(root) = self.bvh_root {
            self.bvh[root as usize].parent = NO_INDEX;
        }
    }

    fn item_index(&self, id: u64) -> Option<usize> {
        self.stable_item_indices
            .binary_search_by_key(&id, |entry| entry.0)
            .ok()
            .map(|index| self.stable_item_indices[index].1 as usize)
    }

    fn paint_index(&self, id: u64) -> Option<usize> {
        self.stable_paint_indices
            .binary_search_by_key(&id, |entry| entry.0)
            .ok()
            .map(|index| self.stable_paint_indices[index].1 as usize)
    }

    fn resolved_scene_update(
        item: FigmigRenderItem,
        update: FigmigSceneItemUpdate,
    ) -> Option<FigmigRenderItem> {
        if update.id == 0
            || update.field_mask == 0
            || update.field_mask & !FIGMIG_SCENE_UPDATE_MASK != 0
        {
            return None;
        }
        let mut next = item;
        if update.field_mask & FIGMIG_SCENE_UPDATE_GEOMETRY != 0 {
            if !update.x.is_finite()
                || !update.y.is_finite()
                || !update.width.is_finite()
                || !update.height.is_finite()
                || update.width <= 0.0
                || update.height <= 0.0
            {
                return None;
            }
            next.x = update.x;
            next.y = update.y;
            next.width = update.width;
            next.height = update.height;
        }
        if update.field_mask & FIGMIG_SCENE_UPDATE_APPEARANCE != 0 {
            if !update.corner_radius.is_finite() || update.corner_radius < 0.0 {
                return None;
            }
            next.rgba8 = update.rgba8;
            next.corner_radius = update.corner_radius;
        }
        next.corner_radius = next
            .corner_radius
            .clamp(0.0, next.width.min(next.height) * 0.5);
        Some(next)
    }

    fn apply_scene_updates(&mut self, updates: &[FigmigSceneItemUpdate]) -> bool {
        if updates.is_empty() {
            return true;
        }

        let mut has_changes = false;
        for update in updates {
            let Some(index) = self.item_index(update.id) else {
                return false;
            };
            let Some(next) = Self::resolved_scene_update(self.items[index], *update) else {
                return false;
            };
            has_changes |= next != self.items[index];
        }
        if !has_changes {
            return true;
        }

        self.delta_base_revision = self.revision;
        self.dirty_item_indices.clear();
        self.dirty_leaf_indices.clear();
        self.dirty_ranges.clear();
        for update in updates {
            let index = self
                .item_index(update.id)
                .expect("scene update was prevalidated");
            let previous = self.items[index];
            let next = Self::resolved_scene_update(previous, *update)
                .expect("scene update was prevalidated");
            if next == previous {
                continue;
            }
            self.items[index] = next;
            self.dirty_item_indices.push(index as u32);
            if FigmigBounds::from_item(&previous) != FigmigBounds::from_item(&next) {
                let paint_index = self.analytic_paint_indices[index] as usize;
                if paint_index >= self.paint_items.len() {
                    return false;
                }
                self.paint_items[paint_index].bounds = FigmigBounds::from_item(&next);
                if self.selected_paint_index == Some(paint_index) {
                    self.selected_item = Some(FigmigRenderItem {
                        id: next.id,
                        x: next.x,
                        y: next.y,
                        width: next.width,
                        height: next.height,
                        rgba8: 0,
                        corner_radius: 0.0,
                        flags: SELECTED_FLAG,
                        reserved: 0,
                    });
                }
                self.dirty_leaf_indices
                    .push(self.item_leaf_indices[paint_index]);
            }
        }

        if !self.dirty_leaf_indices.is_empty() {
            self.refit_or_rebuild_spatial_index();
        }
        self.revision = self.revision.wrapping_add(1).max(1);
        self.coalesce_dirty_items();
        true
    }

    fn refit_or_rebuild_spatial_index(&mut self) {
        self.dirty_leaf_indices.sort_unstable();
        self.dirty_leaf_indices.dedup();
        self.spatial_refit_leaf_events = self
            .spatial_refit_leaf_events
            .saturating_add(self.dirty_leaf_indices.len());
        self.refit_dirty_leaves();
        let leaf_count = self.paint_items.len().div_ceil(LEAF_CAPACITY).max(1);
        if self.spatial_refit_leaf_events >= leaf_count.saturating_mul(4) {
            self.spatial_rebuild_recommended = true;
        }
    }

    fn refit_dirty_leaves(&mut self) {
        for dirty_index in 0..self.dirty_leaf_indices.len() {
            let leaf_index = self.dirty_leaf_indices[dirty_index] as usize;
            let leaf = self.bvh[leaf_index];
            debug_assert!(leaf.is_leaf);
            let first = leaf.first as usize;
            let end = first + leaf.count as usize;
            let mut bounds = FigmigBounds::empty();
            for item_index in &self.morton_order[first..end] {
                bounds.include(FigmigBounds::from_paint_item(
                    &self.paint_items[*item_index as usize],
                ));
            }
            let previous_leaf_area = leaf.bounds.area();
            let next_leaf_area = bounds.area();
            if next_leaf_area > previous_leaf_area.mul_add(8.0, 1_000_000.0) {
                self.spatial_rebuild_recommended = true;
            }
            self.bvh[leaf_index].bounds = bounds;

            let mut parent = self.bvh[leaf_index].parent;
            while parent != NO_INDEX {
                let branch = self.bvh[parent as usize];
                let mut parent_bounds = self.bvh[branch.first as usize].bounds;
                parent_bounds.include(self.bvh[branch.right as usize].bounds);
                let previous_parent_area = branch.bounds.area();
                let next_parent_area = parent_bounds.area();
                if next_parent_area > previous_parent_area.mul_add(8.0, 1_000_000.0) {
                    self.spatial_rebuild_recommended = true;
                }
                self.bvh[parent as usize].bounds = parent_bounds;
                parent = branch.parent;
            }
        }
        self.document_bounds = self
            .bvh_root
            .map(|root| self.bvh[root as usize].bounds)
            .unwrap_or_default();
    }

    fn run_idle_maintenance(&mut self) -> bool {
        if !self.spatial_rebuild_recommended {
            return false;
        }
        self.rebuild_spatial_index();
        true
    }

    fn coalesce_dirty_items(&mut self) {
        self.dirty_item_indices.sort_unstable();
        self.dirty_item_indices.dedup();
        self.dirty_ranges.clear();
        let Some(first) = self.dirty_item_indices.first().copied() else {
            return;
        };
        let mut range_first = first;
        let mut previous = first;
        for index in self.dirty_item_indices.iter().copied().skip(1) {
            if index == previous.saturating_add(1) {
                previous = index;
                continue;
            }
            self.dirty_ranges.push(FigmigDirtyRange {
                first_item: range_first,
                item_count: previous - range_first + 1,
            });
            range_first = index;
            previous = index;
        }
        self.dirty_ranges.push(FigmigDirtyRange {
            first_item: range_first,
            item_count: previous - range_first + 1,
        });
    }

    fn set_full_dirty_range(&mut self) {
        self.dirty_item_indices.clear();
        self.dirty_leaf_indices.clear();
        self.dirty_ranges.clear();
        if !self.items.is_empty() {
            self.dirty_ranges.push(FigmigDirtyRange {
                first_item: 0,
                item_count: self.items.len() as u32,
            });
        }
    }

    fn prepare_frame(&mut self, camera: FigmigCamera) -> FigmigFramePacket {
        self.visible_indices.clear();
        self.visible_paint_indices.clear();
        self.traversal_stack.clear();
        self.visibility_epoch = self.visibility_epoch.wrapping_add(1);
        if self.visibility_epoch == 0 {
            self.visibility_marks.fill(0);
            self.visibility_epoch = 1;
        }
        let visibility_epoch = self.visibility_epoch;

        let scale = camera.scale.max(0.000_001);
        let overscan_world = camera.overscan_points.max(0.0) / scale;
        let query = FigmigBounds {
            min_x: camera.origin_x - overscan_world,
            min_y: camera.origin_y - overscan_world,
            max_x: camera.origin_x + camera.viewport_width.max(0.0) / scale + overscan_world,
            max_y: camera.origin_y + camera.viewport_height.max(0.0) / scale + overscan_world,
        };

        if let Some(root) = self.bvh_root {
            self.traversal_stack.push(root);
        }

        while let Some(node_index) = self.traversal_stack.pop() {
            let node = self.bvh[node_index as usize];
            if !node.bounds.intersects(&query) {
                continue;
            }
            if node.is_leaf {
                let first = node.first as usize;
                let end = first + node.count as usize;
                for item_index in &self.morton_order[first..end] {
                    let item = &self.paint_items[*item_index as usize];
                    if FigmigBounds::from_paint_item(item).intersects(&query) {
                        self.visibility_marks[*item_index as usize] = visibility_epoch;
                        self.visible_paint_indices.push(*item_index);
                    }
                }
            } else {
                self.traversal_stack.push(node.first);
                self.traversal_stack.push(node.right);
            }
        }

        if self.visible_paint_indices.len().saturating_mul(8) >= self.paint_items.len() {
            self.visible_paint_indices.clear();
            self.visible_paint_indices.extend(
                self.visibility_marks
                    .iter()
                    .enumerate()
                    .filter_map(|(index, mark)| {
                        (*mark == visibility_epoch).then_some(index as u32)
                    }),
            );
        } else {
            self.visible_paint_indices.sort_unstable();
        }
        self.visible_indices
            .extend(self.visible_paint_indices.iter().filter_map(|paint_index| {
                let item = self.paint_items[*paint_index as usize];
                (item.kind == FIGMIG_PAINT_KIND_ANALYTIC).then_some(item.resource_index)
            }));

        let selected_item = self
            .selected_item
            .as_ref()
            .map_or(ptr::null(), |item| item as *const FigmigRenderItem);

        FigmigFramePacket {
            all_items: self.items.as_ptr(),
            visible_indices: self.visible_indices.as_ptr(),
            all_paint_items: self.paint_items.as_ptr(),
            visible_paint_indices: self.visible_paint_indices.as_ptr(),
            selected_item,
            dirty_ranges: self.dirty_ranges.as_ptr(),
            visible_count: self.visible_indices.len(),
            total_node_count: self.items.len(),
            visible_paint_count: self.visible_paint_indices.len(),
            total_paint_item_count: self.paint_items.len(),
            dirty_range_count: self.dirty_ranges.len(),
            revision: self.revision,
            delta_base_revision: self.delta_base_revision,
            topology_revision: self.topology_revision,
            document_bounds: self.document_bounds,
        }
    }

    fn text_layout_batch(&self) -> FigmigTextLayoutBatch {
        let (string_bytes, string_byte_count) =
            self.document.as_ref().map_or((ptr::null(), 0), |document| {
                let bytes = document.strings.all_bytes();
                (bytes.as_ptr(), bytes.len())
            });
        FigmigTextLayoutBatch {
            items: self.text_layout_items.as_ptr(),
            item_count: self.text_layout_items.len(),
            string_bytes,
            string_byte_count,
            revision: self.revision,
            topology_revision: self.topology_revision,
        }
    }

    fn image_layout_batch(&self) -> FigmigImageLayoutBatch {
        let (string_bytes, string_byte_count) =
            self.document.as_ref().map_or((ptr::null(), 0), |document| {
                let bytes = document.strings.all_bytes();
                (bytes.as_ptr(), bytes.len())
            });
        FigmigImageLayoutBatch {
            items: self.image_layout_items.as_ptr(),
            item_count: self.image_layout_items.len(),
            string_bytes,
            string_byte_count,
            revision: self.revision,
            topology_revision: self.topology_revision,
        }
    }

    fn create_vector_job(&self, tolerance: f32) -> Option<FigmigVectorJob> {
        let sources = self
            .document
            .as_ref()
            .map(|document| document.active_page_vector_sources(self.active_page_index))
            .transpose()
            .ok()?
            .unwrap_or_default();
        FigmigVectorJob::new(sources, tolerance, self.revision, self.topology_revision)
    }

    fn hit_test(&mut self, x: f32, y: f32) -> u64 {
        self.traversal_stack.clear();
        if let Some(root) = self.bvh_root {
            self.traversal_stack.push(root);
        }
        let mut best_index: Option<usize> = None;

        while let Some(node_index) = self.traversal_stack.pop() {
            let node = self.bvh[node_index as usize];
            if !node.bounds.contains(x, y) {
                continue;
            }
            if node.is_leaf {
                let first = node.first as usize;
                let end = first + node.count as usize;
                for item_index in &self.morton_order[first..end] {
                    let index = *item_index as usize;
                    if best_index.is_some_and(|best| best >= index) {
                        continue;
                    }
                    if FigmigBounds::from_paint_item(&self.paint_items[index]).contains(x, y) {
                        best_index = Some(index);
                    }
                }
            } else {
                self.traversal_stack.push(node.first);
                self.traversal_stack.push(node.right);
            }
        }

        best_index
            .map(|index| self.paint_items[index].id)
            .unwrap_or(0)
    }

    fn set_selected(&mut self, id: u64) -> bool {
        let next_paint_index = if id == 0 { None } else { self.paint_index(id) };
        if id != 0 && next_paint_index.is_none() {
            return false;
        }
        if next_paint_index == self.selected_paint_index {
            return true;
        }
        self.delta_base_revision = self.revision;
        self.dirty_item_indices.clear();
        self.dirty_leaf_indices.clear();
        self.dirty_ranges.clear();
        if let Some(previous) = self.selected_index {
            self.items[previous].flags &= !SELECTED_FLAG;
            self.dirty_item_indices.push(previous as u32);
        }
        let next_index = next_paint_index.and_then(|paint_index| {
            let paint_item = self.paint_items[paint_index];
            (paint_item.kind == FIGMIG_PAINT_KIND_ANALYTIC)
                .then_some(paint_item.resource_index as usize)
        });
        if let Some(next) = next_index {
            self.items[next].flags |= SELECTED_FLAG;
            self.dirty_item_indices.push(next as u32);
        }
        self.selected_index = next_index;
        self.selected_paint_index = next_paint_index;
        self.selected_item = next_paint_index.map(|paint_index| {
            let paint_item = self.paint_items[paint_index];
            FigmigRenderItem {
                id: paint_item.id,
                x: paint_item.bounds.min_x,
                y: paint_item.bounds.min_y,
                width: paint_item.bounds.width(),
                height: paint_item.bounds.height(),
                rgba8: 0,
                corner_radius: 0.0,
                flags: SELECTED_FLAG,
                reserved: 0,
            }
        });
        self.revision = self.revision.wrapping_add(1).max(1);
        self.coalesce_dirty_items();
        true
    }

    fn stats(&self) -> FigmigCoreStats {
        FigmigCoreStats {
            logical_node_count: self
                .document
                .as_ref()
                .map_or(self.items.len(), |document| document.nodes.len()),
            render_item_count: self.items.len(),
            text_layout_item_count: self.text_layout_items.len(),
            image_layout_item_count: self.image_layout_items.len(),
            paint_item_count: self.paint_items.len(),
            page_count: self
                .document
                .as_ref()
                .map_or(1, |document| document.pages.len()),
            active_page_index: self.active_page_index,
            unsupported_visible_node_count: self
                .document
                .as_ref()
                .map_or(0, |document| document.unsupported_visible_node_count),
            render_item_bytes: self.items.capacity() * std::mem::size_of::<FigmigRenderItem>(),
            text_layout_item_bytes: self.text_layout_items.capacity()
                * std::mem::size_of::<FigmigTextLayoutItem>(),
            image_layout_item_bytes: self.image_layout_items.capacity()
                * std::mem::size_of::<FigmigImageLayoutItem>(),
            paint_item_bytes: self.paint_items.capacity() * std::mem::size_of::<FigmigPaintItem>(),
            document_graph_bytes: self
                .document
                .as_ref()
                .map_or(0, DocumentGraph::allocation_bytes),
            spatial_index_bytes: self.morton_order.capacity() * std::mem::size_of::<u32>()
                + self.item_leaf_indices.capacity() * std::mem::size_of::<u32>()
                + self.bvh.capacity() * std::mem::size_of::<BvhNode>()
                + self.visibility_marks.capacity() * std::mem::size_of::<u32>()
                + self.stable_item_indices.capacity() * std::mem::size_of::<(u64, u32)>()
                + self.stable_paint_indices.capacity() * std::mem::size_of::<(u64, u32)>()
                + self.analytic_paint_indices.capacity() * std::mem::size_of::<u32>(),
            scratch_capacity_bytes: self.visible_indices.capacity() * std::mem::size_of::<u32>()
                + self.visible_paint_indices.capacity() * std::mem::size_of::<u32>()
                + self.traversal_stack.capacity() * std::mem::size_of::<u32>()
                + self.dirty_item_indices.capacity() * std::mem::size_of::<u32>()
                + self.dirty_leaf_indices.capacity() * std::mem::size_of::<u32>()
                + self.dirty_ranges.capacity() * std::mem::size_of::<FigmigDirtyRange>(),
            spatial_refit_leaf_events: self.spatial_refit_leaf_events,
            spatial_rebuild_recommended: u32::from(self.spatial_rebuild_recommended),
            _padding: 0,
            revision: self.revision,
            topology_revision: self.topology_revision,
        }
    }
}

struct SplitMix64 {
    state: u64,
}

impl SplitMix64 {
    fn new(seed: u64) -> Self {
        Self { state: seed }
    }

    fn next_u64(&mut self) -> u64 {
        self.state = self.state.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let mut z = self.state;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        z ^ (z >> 31)
    }

    fn next_unit_f32(&mut self) -> f32 {
        let value = (self.next_u64() >> 40) as u32;
        value as f32 / 16_777_215.0
    }
}

const SYNTHETIC_COLORS: [u32; 8] = [
    0xFFF2_496C,
    0xFFFF_7548,
    0xFFFF_CD56,
    0xFF2D_D4A8,
    0xFF43_AAFB,
    0xFF7C_6FF7,
    0xFFE8_79F9,
    0xFF9B_A3B4,
];

fn spread_bits_16(mut value: u32) -> u32 {
    value &= 0x0000_FFFF;
    value = (value | (value << 8)) & 0x00FF_00FF;
    value = (value | (value << 4)) & 0x0F0F_0F0F;
    value = (value | (value << 2)) & 0x3333_3333;
    value = (value | (value << 1)) & 0x5555_5555;
    value
}

fn morton_2d(x: u16, y: u16) -> u32 {
    spread_bits_16(x as u32) | (spread_bits_16(y as u32) << 1)
}

#[no_mangle]
pub extern "C" fn figmig_core_create_synthetic(node_count: usize, seed: u64) -> *mut c_void {
    Box::into_raw(Box::new(FigmigCore::synthetic(node_count, seed))) as *mut c_void
}

#[no_mangle]
/// Parses the canonical Figmig converter manifest into the retained native
/// document graph and activates its first page.
///
/// # Safety
///
/// `bytes` must point to `length` readable bytes. `error_buffer`, when non-null,
/// must point to `error_capacity` writable bytes. The returned core is owned by
/// the caller and must be released with `figmig_core_destroy` exactly once.
pub unsafe extern "C" fn figmig_core_create_from_manifest_json(
    bytes: *const u8,
    length: usize,
    error_buffer: *mut u8,
    error_capacity: usize,
) -> *mut c_void {
    if bytes.is_null() && length != 0 {
        write_error(
            error_buffer,
            error_capacity,
            "manifest byte pointer is null",
        );
        return ptr::null_mut();
    }
    let input = if length == 0 {
        &[]
    } else {
        std::slice::from_raw_parts(bytes, length)
    };
    match FigmigCore::from_manifest(input) {
        Ok(core) => Box::into_raw(Box::new(core)) as *mut c_void,
        Err(error) => {
            write_error(error_buffer, error_capacity, &error);
            ptr::null_mut()
        }
    }
}

unsafe fn write_error(buffer: *mut u8, capacity: usize, message: &str) {
    if buffer.is_null() || capacity == 0 {
        return;
    }
    let length = message.len().min(capacity - 1);
    ptr::copy_nonoverlapping(message.as_ptr(), buffer, length);
    *buffer.add(length) = 0;
}

#[no_mangle]
/// Releases a core previously returned by `figmig_core_create_synthetic`.
///
/// # Safety
///
/// `core` must be null or a live pointer returned by this library. A non-null
/// pointer must be destroyed exactly once and must not be used concurrently.
pub unsafe extern "C" fn figmig_core_destroy(core: *mut c_void) {
    if !core.is_null() {
        drop(Box::from_raw(core as *mut FigmigCore));
    }
}

#[no_mangle]
/// Prepares borrowed retained-item and visible-index slices for one camera.
///
/// # Safety
///
/// `core` must point to a live core with exclusive access for this call and
/// `output` must be writable. Returned slice pointers remain valid only until
/// the next mutable call on that core or until the core is destroyed.
pub unsafe extern "C" fn figmig_core_prepare_frame(
    core: *mut c_void,
    camera: FigmigCamera,
    output: *mut FigmigFramePacket,
) -> bool {
    let Some(core) = (core as *mut FigmigCore).as_mut() else {
        return false;
    };
    let Some(output) = output.as_mut() else {
        return false;
    };
    *output = core.prepare_frame(camera);
    true
}

#[no_mangle]
/// Borrows the active page's compact text-layout inputs and shared UTF-8
/// string table for batch CoreText shaping outside the frame path.
///
/// # Safety
///
/// `core` must point to a live core and `output` must be writable. Returned
/// pointers remain valid until the next mutable core call or destruction.
pub unsafe extern "C" fn figmig_core_get_text_layout_batch(
    core: *const c_void,
    output: *mut FigmigTextLayoutBatch,
) -> bool {
    let Some(core) = (core as *const FigmigCore).as_ref() else {
        return false;
    };
    let Some(output) = output.as_mut() else {
        return false;
    };
    *output = core.text_layout_batch();
    true
}

#[no_mangle]
/// Borrows the active page's conservative image-fill inputs and shared UTF-8
/// string table. Returned pointers remain valid until the next mutable core call.
///
/// # Safety
///
/// `core` must point to a live core and `output` must be writable.
pub unsafe extern "C" fn figmig_core_get_image_layout_batch(
    core: *const c_void,
    output: *mut FigmigImageLayoutBatch,
) -> bool {
    let Some(core) = (core as *const FigmigCore).as_ref() else {
        return false;
    };
    let Some(output) = output.as_mut() else {
        return false;
    };
    *output = core.image_layout_batch();
    true
}

#[no_mangle]
/// Creates an independent, revision-tagged vector tessellation job for the
/// active page. The job owns its source strings and may be processed on a
/// worker without accessing the document core again.
///
/// # Safety
///
/// `core` must point to a live core that is not being mutated concurrently.
pub unsafe extern "C" fn figmig_core_create_vector_job(
    core: *const c_void,
    tolerance: f32,
) -> *mut c_void {
    let Some(core) = (core as *const FigmigCore).as_ref() else {
        return ptr::null_mut();
    };
    core.create_vector_job(tolerance)
        .map(|job| Box::into_raw(Box::new(job)) as *mut c_void)
        .unwrap_or(ptr::null_mut())
}

#[no_mangle]
/// Tessellates an independent vector job into world-space triangle vertices.
///
/// # Safety
///
/// `job` must be a live pointer returned by `figmig_core_create_vector_job` and
/// must have exclusive access for the duration of this call.
pub unsafe extern "C" fn figmig_vector_job_tessellate(job: *mut c_void) -> bool {
    let Some(job) = (job as *mut FigmigVectorJob).as_mut() else {
        return false;
    };
    job.tessellate();
    true
}

#[no_mangle]
/// Borrows the completed vector mesh until the next mutable job call or job
/// destruction.
///
/// # Safety
///
/// `job` must be live and `output` must point to writable batch storage.
pub unsafe extern "C" fn figmig_vector_job_get_batch(
    job: *const c_void,
    output: *mut FigmigVectorMeshBatch,
) -> bool {
    let Some(job) = (job as *const FigmigVectorJob).as_ref() else {
        return false;
    };
    let Some(output) = output.as_mut() else {
        return false;
    };
    *output = job.batch();
    true
}

#[no_mangle]
/// Releases an independent vector job.
///
/// # Safety
///
/// A non-null `job` must be destroyed exactly once and no borrowed mesh pointer
/// may remain in use.
pub unsafe extern "C" fn figmig_vector_job_destroy(job: *mut c_void) {
    if !job.is_null() {
        drop(Box::from_raw(job as *mut FigmigVectorJob));
    }
}

#[no_mangle]
/// Returns the topmost stable node ID at a world-space point, or zero.
///
/// # Safety
///
/// `core` must be null or point to a live core. A live core must have exclusive
/// access for the duration of the call because query scratch storage is reused.
pub unsafe extern "C" fn figmig_core_hit_test(core: *mut c_void, x: f32, y: f32) -> u64 {
    (core as *mut FigmigCore)
        .as_mut()
        .map(|core| core.hit_test(x, y))
        .unwrap_or(0)
}

#[no_mangle]
/// Replaces the selected node; ID zero clears selection.
///
/// # Safety
///
/// `core` must be null or point to a live core with exclusive access for the
/// duration of the call.
pub unsafe extern "C" fn figmig_core_set_selected(core: *mut c_void, id: u64) -> bool {
    (core as *mut FigmigCore)
        .as_mut()
        .map(|core| core.set_selected(id))
        .unwrap_or(false)
}

#[no_mangle]
/// Applies one atomic renderer-ready computed-scene transaction.
///
/// This API sits downstream of document rules and layout. Every update is
/// validated before any item is mutated. Geometry changes refit the affected
/// spatial-index leaves; sufficiently broad transactions rebuild the index.
///
/// # Safety
///
/// `core` must point to a live core with exclusive access. `updates` must point
/// to `update_count` readable values, unless `update_count` is zero. Borrowed
/// frame-packet pointers from earlier mutable calls must no longer be in use.
pub unsafe extern "C" fn figmig_core_apply_scene_updates(
    core: *mut c_void,
    updates: *const FigmigSceneItemUpdate,
    update_count: usize,
) -> bool {
    let Some(core) = (core as *mut FigmigCore).as_mut() else {
        return false;
    };
    if updates.is_null() && update_count != 0 {
        return false;
    }
    let updates = if update_count == 0 {
        &[]
    } else {
        std::slice::from_raw_parts(updates, update_count)
    };
    core.apply_scene_updates(updates)
}

#[no_mangle]
/// Rebuilds a spatial index only when accumulated refits or measured bound
/// expansion indicate that query quality may have degraded. This is an idle
/// maintenance operation and never changes document or scene revisions.
///
/// # Safety
///
/// `core` must be null or point to a live core with exclusive access. A true
/// return means maintenance ran; false means no rebuild was recommended.
pub unsafe extern "C" fn figmig_core_run_idle_maintenance(core: *mut c_void) -> bool {
    (core as *mut FigmigCore)
        .as_mut()
        .map(FigmigCore::run_idle_maintenance)
        .unwrap_or(false)
}

#[no_mangle]
/// Activates one zero-based page and rebuilds the page-local retained scene.
///
/// # Safety
///
/// `core` must be null or point to a live core with exclusive access for the
/// duration of the call.
pub unsafe extern "C" fn figmig_core_set_active_page(core: *mut c_void, page_index: usize) -> bool {
    (core as *mut FigmigCore)
        .as_mut()
        .map(|core| core.set_active_page(page_index))
        .unwrap_or(false)
}

#[no_mangle]
/// Borrows immutable metadata for one page from the retained document.
///
/// # Safety
///
/// `core` must point to a live core and `output` must be writable. Borrowed
/// string pointers remain valid until the core is destroyed.
pub unsafe extern "C" fn figmig_core_get_page_info(
    core: *const c_void,
    page_index: usize,
    output: *mut FigmigPageInfo,
) -> bool {
    let Some(core) = (core as *const FigmigCore).as_ref() else {
        return false;
    };
    let Some(output) = output.as_mut() else {
        return false;
    };
    let Some(document) = core.document.as_ref() else {
        return false;
    };
    let Some(page) = document.pages.get(page_index) else {
        return false;
    };
    let source_id = document.strings.bytes(page.source_id);
    let name = document.strings.bytes(page.name);
    *output = FigmigPageInfo {
        id: page.id,
        source_id_bytes: source_id.as_ptr(),
        source_id_length: source_id.len(),
        name_bytes: name.as_ptr(),
        name_length: name.len(),
        node_count: page.node_indices.len(),
        background_rgba8: page.background_rgba8,
    };
    true
}

#[no_mangle]
/// Borrows immutable metadata for one global document node.
///
/// # Safety
///
/// `core` must point to a live core and `output` must be writable. Borrowed
/// string pointers remain valid until the core is destroyed.
pub unsafe extern "C" fn figmig_core_get_node_info(
    core: *const c_void,
    node_index: usize,
    output: *mut FigmigNodeInfo,
) -> bool {
    let Some(core) = (core as *const FigmigCore).as_ref() else {
        return false;
    };
    let Some(output) = output.as_mut() else {
        return false;
    };
    let Some(document) = core.document.as_ref() else {
        return false;
    };
    let Some(node) = document.nodes.get(node_index).copied() else {
        return false;
    };
    let source_id = document.strings.bytes(node.source_id);
    let name = document.strings.bytes(node.name);
    *output = FigmigNodeInfo {
        id: node.id,
        parent_index: node.parent_index,
        kind: node.kind as u16,
        _padding: 0,
        presentation_flags: node.presentation_flags(),
        source_id_bytes: source_id.as_ptr(),
        source_id_length: source_id.len(),
        name_bytes: name.as_ptr(),
        name_length: name.len(),
        transform: node.transform,
        local_width: node.local_width,
        local_height: node.local_height,
        bounds: node.bounds,
    };
    true
}

#[no_mangle]
/// Copies current allocation and revision statistics into `output`.
///
/// # Safety
///
/// `core` must point to a live core that is not being mutated concurrently and
/// `output` must point to writable storage for one `FigmigCoreStats` value.
pub unsafe extern "C" fn figmig_core_get_stats(
    core: *const c_void,
    output: *mut FigmigCoreStats,
) -> bool {
    let Some(core) = (core as *const FigmigCore).as_ref() else {
        return false;
    };
    let Some(output) = output.as_mut() else {
        return false;
    };
    *output = core.stats();
    true
}

#[no_mangle]
pub extern "C" fn figmig_core_render_item_size() -> usize {
    std::mem::size_of::<FigmigRenderItem>()
}

#[no_mangle]
pub extern "C" fn figmig_core_paint_item_size() -> usize {
    std::mem::size_of::<FigmigPaintItem>()
}

#[no_mangle]
pub extern "C" fn figmig_core_scene_item_update_size() -> usize {
    std::mem::size_of::<FigmigSceneItemUpdate>()
}

#[no_mangle]
pub extern "C" fn figmig_core_text_layout_item_size() -> usize {
    std::mem::size_of::<FigmigTextLayoutItem>()
}

#[no_mangle]
pub extern "C" fn figmig_core_image_layout_item_size() -> usize {
    std::mem::size_of::<FigmigImageLayoutItem>()
}

#[no_mangle]
pub extern "C" fn figmig_core_vector_vertex_size() -> usize {
    std::mem::size_of::<FigmigVectorVertex>()
}

#[no_mangle]
pub extern "C" fn figmig_core_primitive_range_size() -> usize {
    std::mem::size_of::<FigmigPrimitiveRange>()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::hint::black_box;
    use std::time::Instant;

    fn full_camera(core: &FigmigCore) -> FigmigCamera {
        FigmigCamera {
            origin_x: core.document_bounds.min_x,
            origin_y: core.document_bounds.min_y,
            viewport_width: core.document_bounds.width(),
            viewport_height: core.document_bounds.height(),
            scale: 1.0,
            overscan_points: 1.0,
        }
    }

    #[test]
    fn abi_layout_is_stable() {
        assert_eq!(std::mem::size_of::<FigmigRenderItem>(), 40);
        assert_eq!(std::mem::align_of::<FigmigRenderItem>(), 8);
        assert_eq!(std::mem::size_of::<FigmigPaintItem>(), 32);
        assert_eq!(std::mem::align_of::<FigmigPaintItem>(), 8);
        assert_eq!(std::mem::size_of::<FigmigAffineTransform>(), 24);
        assert_eq!(std::mem::size_of::<FigmigSceneItemUpdate>(), 40);
        assert_eq!(std::mem::size_of::<FigmigDirtyRange>(), 8);
        assert_eq!(std::mem::size_of::<FigmigTextLayoutItem>(), 104);
        assert_eq!(std::mem::size_of::<FigmigTextLayoutBatch>(), 48);
        assert_eq!(std::mem::size_of::<FigmigImageLayoutItem>(), 104);
        assert_eq!(std::mem::size_of::<FigmigImageLayoutBatch>(), 48);
        assert_eq!(std::mem::size_of::<FigmigVectorVertex>(), 16);
        assert_eq!(std::mem::size_of::<FigmigPrimitiveRange>(), 8);
        assert_eq!(std::mem::size_of::<FigmigVectorMeshBatch>(), 72);
        assert_eq!(std::mem::size_of::<FigmigCamera>(), 24);
    }

    #[test]
    fn synthetic_generation_is_deterministic() {
        let left = FigmigCore::synthetic(1_000, 42);
        let right = FigmigCore::synthetic(1_000, 42);
        assert_eq!(left.items, right.items);
        assert_eq!(left.document_bounds, right.document_bounds);
        assert_eq!(left.morton_order, right.morton_order);
    }

    #[test]
    fn full_view_returns_paint_order() {
        let mut core = FigmigCore::synthetic(10_000, 7);
        let packet = core.prepare_frame(full_camera(&core));
        assert_eq!(packet.visible_count, 10_000);
        assert!(core
            .visible_indices
            .windows(2)
            .all(|pair| pair[0] < pair[1]));
    }

    #[test]
    fn viewport_culls_and_hit_test_returns_topmost() {
        let mut core = FigmigCore::synthetic(100_000, 11);
        let first = core.items[0];
        let packet = core.prepare_frame(FigmigCamera {
            origin_x: 0.0,
            origin_y: 0.0,
            viewport_width: 300.0,
            viewport_height: 200.0,
            scale: 1.0,
            overscan_points: 0.0,
        });
        assert!(packet.visible_count > 0);
        assert!(packet.visible_count < packet.total_node_count);
        assert_eq!(
            core.hit_test(first.x + first.width * 0.5, first.y + first.height * 0.5),
            first.id
        );
        assert_eq!(core.hit_test(-10_000.0, -10_000.0), 0);
    }

    #[test]
    fn selection_is_revisioned_and_visible_in_packets() {
        let mut core = FigmigCore::synthetic(100, 9);
        assert_eq!(core.revision, 1);
        assert!(core.set_selected(50));
        assert_eq!(core.revision, 2);
        let packet = core.prepare_frame(full_camera(&core));
        let selected = unsafe { packet.selected_item.as_ref() }.unwrap();
        assert_eq!(selected.flags & SELECTED_FLAG, SELECTED_FLAG);
        assert!(core.set_selected(50));
        assert_eq!(core.revision, 2);
    }

    #[test]
    fn scene_update_is_atomic_revisioned_and_refits_spatial_index() {
        let mut core = FigmigCore::synthetic(10_000, 17);
        let before = core.items[49];
        let update = FigmigSceneItemUpdate {
            id: before.id,
            field_mask: FIGMIG_SCENE_UPDATE_GEOMETRY | FIGMIG_SCENE_UPDATE_APPEARANCE,
            rgba8: 0xff12_3456,
            x: -1_000.0,
            y: -2_000.0,
            width: 200.0,
            height: 100.0,
            corner_radius: 80.0,
            reserved: 0,
        };
        assert!(core.apply_scene_updates(&[update]));
        assert_eq!(core.revision, 2);
        assert_eq!(core.delta_base_revision, 1);
        assert_eq!(core.topology_revision, 1);
        assert_eq!(core.dirty_ranges.len(), 1);
        assert_eq!(
            core.dirty_ranges[0],
            FigmigDirtyRange {
                first_item: 49,
                item_count: 1,
            }
        );
        assert_eq!(core.items[49].rgba8, update.rgba8);
        assert_eq!(core.items[49].corner_radius, 50.0);
        assert_eq!(core.hit_test(-900.0, -1_950.0), before.id);
        assert!(core.document_bounds.min_x <= -1_000.0);
        assert!(core.document_bounds.min_y <= -2_000.0);
        assert!(core.spatial_rebuild_recommended);
        let semantic_revision = core.revision;
        assert!(core.run_idle_maintenance());
        assert!(!core.spatial_rebuild_recommended);
        assert_eq!(core.revision, semantic_revision);
        assert_eq!(core.hit_test(-900.0, -1_950.0), before.id);

        let packet = core.prepare_frame(FigmigCamera {
            origin_x: -1_100.0,
            origin_y: -2_100.0,
            viewport_width: 400.0,
            viewport_height: 400.0,
            scale: 1.0,
            overscan_points: 0.0,
        });
        assert_eq!(packet.visible_count, 1);
        assert_eq!(packet.dirty_range_count, 1);
        assert_eq!(packet.delta_base_revision, 1);
        assert_eq!(packet.topology_revision, 1);

        let snapshot = core.items.clone();
        let invalid = FigmigSceneItemUpdate {
            id: u64::MAX,
            ..update
        };
        assert!(!core.apply_scene_updates(&[update, invalid]));
        assert_eq!(core.items, snapshot);
        assert_eq!(core.revision, 2);
    }

    #[test]
    fn scene_update_coalesces_adjacent_gpu_upload_ranges() {
        let mut core = FigmigCore::synthetic(100, 23);
        let updates = [10_u64, 11, 13].map(|id| {
            let item = core.items[(id - 1) as usize];
            FigmigSceneItemUpdate {
                id,
                field_mask: FIGMIG_SCENE_UPDATE_APPEARANCE,
                rgba8: item.rgba8 ^ 0x0000_00ff,
                x: 0.0,
                y: 0.0,
                width: 0.0,
                height: 0.0,
                corner_radius: item.corner_radius,
                reserved: 0,
            }
        });
        assert!(core.apply_scene_updates(&updates));
        assert_eq!(
            core.dirty_ranges,
            [
                FigmigDirtyRange {
                    first_item: 9,
                    item_count: 2,
                },
                FigmigDirtyRange {
                    first_item: 12,
                    item_count: 1,
                },
            ]
        );
    }

    #[test]
    #[ignore = "manual release-mode architecture benchmark"]
    fn benchmark_spatial_refit_against_full_rebuild() {
        const NODE_COUNT: usize = 100_000;
        const SAMPLE_COUNT: usize = 11;
        const BATCHES: [usize; 10] = [1, 8, 32, 128, 512, 2_048, 8_192, 32_768, 65_536, 100_000];

        fn perturb(core: &mut FigmigCore, batch_size: usize) {
            core.dirty_leaf_indices.clear();
            for ordinal in 0..batch_size {
                let index = ordinal * core.items.len() / batch_size;
                core.items[index].x += 17.0 + (ordinal % 7) as f32;
                core.items[index].y -= 11.0 + (ordinal % 5) as f32;
                core.dirty_leaf_indices.push(core.item_leaf_indices[index]);
            }
            core.dirty_leaf_indices.sort_unstable();
            core.dirty_leaf_indices.dedup();
        }

        fn percentile(samples: &mut [u128], numerator: usize, denominator: usize) -> u128 {
            samples.sort_unstable();
            let rank = samples
                .len()
                .saturating_mul(numerator)
                .div_ceil(denominator)
                .saturating_sub(1);
            samples[rank.min(samples.len() - 1)]
        }

        for batch_size in BATCHES {
            let mut refit_samples = Vec::with_capacity(SAMPLE_COUNT);
            let mut rebuild_samples = Vec::with_capacity(SAMPLE_COUNT);
            let mut unique_leaf_count = 0;
            for sample in 0..SAMPLE_COUNT {
                let seed = 0x5eed_u64.wrapping_add(sample as u64);
                let mut refit = FigmigCore::synthetic(NODE_COUNT, seed);
                perturb(&mut refit, batch_size);
                unique_leaf_count = refit.dirty_leaf_indices.len();
                let started = Instant::now();
                refit.refit_dirty_leaves();
                black_box(refit.document_bounds);
                refit_samples.push(started.elapsed().as_nanos());

                let mut rebuild = FigmigCore::synthetic(NODE_COUNT, seed);
                perturb(&mut rebuild, batch_size);
                let started = Instant::now();
                rebuild.rebuild_spatial_index();
                black_box(rebuild.document_bounds);
                rebuild_samples.push(started.elapsed().as_nanos());
            }
            let refit_median = percentile(&mut refit_samples, 50, 100);
            let refit_p95 = percentile(&mut refit_samples, 95, 100);
            let rebuild_median = percentile(&mut rebuild_samples, 50, 100);
            let rebuild_p95 = percentile(&mut rebuild_samples, 95, 100);
            println!(
                "{{\"nodes\":{NODE_COUNT},\"batchItems\":{batch_size},\"uniqueLeaves\":{unique_leaf_count},\"samples\":{SAMPLE_COUNT},\"refitMedianNs\":{refit_median},\"refitP95Ns\":{refit_p95},\"rebuildMedianNs\":{rebuild_median},\"rebuildP95Ns\":{rebuild_p95}}}"
            );
        }
    }
}
