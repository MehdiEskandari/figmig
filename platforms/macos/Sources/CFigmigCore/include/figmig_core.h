#ifndef FIGMIG_CORE_H
#define FIGMIG_CORE_H

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

typedef struct {
    float min_x;
    float min_y;
    float max_x;
    float max_y;
} FigmigBounds;

typedef struct {
    float m00;
    float m01;
    float m02;
    float m10;
    float m11;
    float m12;
} FigmigAffineTransform;

typedef struct {
    uint64_t id;
    float x;
    float y;
    float width;
    float height;
    uint32_t rgba8;
    float corner_radius;
    uint32_t flags;
    uint32_t reserved;
} FigmigRenderItem;

enum {
    FIGMIG_PAINT_KIND_ANALYTIC = 1,
    FIGMIG_PAINT_KIND_VECTOR = 2,
    FIGMIG_PAINT_KIND_TEXT = 3,
    FIGMIG_PAINT_KIND_IMAGE = 4,
};

typedef struct {
    uint64_t id;
    FigmigBounds bounds;
    uint32_t resource_index;
    uint16_t kind;
    uint16_t flags;
} FigmigPaintItem;

enum {
    FIGMIG_SCENE_UPDATE_GEOMETRY = 1u << 0,
    FIGMIG_SCENE_UPDATE_APPEARANCE = 1u << 1,
};

typedef struct {
    uint64_t id;
    uint32_t field_mask;
    uint32_t rgba8;
    float x;
    float y;
    float width;
    float height;
    float corner_radius;
    uint32_t reserved;
} FigmigSceneItemUpdate;

typedef struct {
    uint32_t first_item;
    uint32_t item_count;
} FigmigDirtyRange;

typedef struct {
    uint32_t first;
    uint32_t count;
} FigmigPrimitiveRange;

typedef struct {
    uint64_t id;
    FigmigAffineTransform transform;
    float local_width;
    float local_height;
    uint32_t text_offset;
    uint32_t text_length;
    uint32_t font_family_offset;
    uint32_t font_family_length;
    uint32_t font_style_offset;
    uint32_t font_style_length;
    uint32_t rgba8;
    float font_size;
    float line_height;
    float letter_spacing;
    float decoded_baseline_x;
    float decoded_baseline_y;
    float decoded_line_width;
    uint16_t font_weight;
    uint8_t horizontal_alignment;
    uint8_t vertical_alignment;
    uint32_t flags;
} FigmigTextLayoutItem;

typedef struct {
    const FigmigTextLayoutItem *items;
    size_t item_count;
    const uint8_t *string_bytes;
    size_t string_byte_count;
    uint64_t revision;
    uint64_t topology_revision;
} FigmigTextLayoutBatch;

enum {
    FIGMIG_IMAGE_SCALE_FILL = 0,
    FIGMIG_IMAGE_SCALE_STRETCH = 1,
};

typedef struct {
    uint64_t id;
    FigmigAffineTransform transform;
    float local_width;
    float local_height;
    uint32_t asset_ref_offset;
    uint32_t asset_ref_length;
    uint32_t asset_url_offset;
    uint32_t asset_url_length;
    FigmigAffineTransform paint_transform;
    float opacity;
    float corner_radius;
    uint32_t original_width;
    uint32_t original_height;
    uint16_t scale_mode;
    uint16_t flags;
} FigmigImageLayoutItem;

typedef struct {
    const FigmigImageLayoutItem *items;
    size_t item_count;
    const uint8_t *string_bytes;
    size_t string_byte_count;
    uint64_t revision;
    uint64_t topology_revision;
} FigmigImageLayoutBatch;

typedef struct {
    float x;
    float y;
    uint32_t rgba8;
    uint32_t reserved;
} FigmigVectorVertex;

typedef struct {
    const FigmigVectorVertex *vertices;
    const FigmigPrimitiveRange *ranges;
    size_t vertex_count;
    size_t range_count;
    size_t source_path_count;
    size_t failed_path_count;
    float tolerance;
    uint32_t _padding;
    uint64_t revision;
    uint64_t topology_revision;
} FigmigVectorMeshBatch;

typedef struct {
    float origin_x;
    float origin_y;
    float viewport_width;
    float viewport_height;
    float scale;
    float overscan_points;
} FigmigCamera;

typedef struct {
    const FigmigRenderItem *all_items;
    const uint32_t *visible_indices;
    const FigmigPaintItem *all_paint_items;
    const uint32_t *visible_paint_indices;
    const FigmigRenderItem *selected_item;
    const FigmigDirtyRange *dirty_ranges;
    size_t visible_count;
    size_t total_node_count;
    size_t visible_paint_count;
    size_t total_paint_item_count;
    size_t dirty_range_count;
    uint64_t revision;
    uint64_t delta_base_revision;
    uint64_t topology_revision;
    FigmigBounds document_bounds;
} FigmigFramePacket;

typedef struct {
    size_t logical_node_count;
    size_t render_item_count;
    size_t text_layout_item_count;
    size_t image_layout_item_count;
    size_t paint_item_count;
    size_t page_count;
    size_t active_page_index;
    size_t unsupported_visible_node_count;
    size_t render_item_bytes;
    size_t text_layout_item_bytes;
    size_t image_layout_item_bytes;
    size_t paint_item_bytes;
    size_t document_graph_bytes;
    size_t spatial_index_bytes;
    size_t scratch_capacity_bytes;
    size_t spatial_refit_leaf_events;
    uint32_t spatial_rebuild_recommended;
    uint32_t _padding;
    uint64_t revision;
    uint64_t topology_revision;
} FigmigCoreStats;

typedef struct {
    uint64_t id;
    const uint8_t *source_id_bytes;
    size_t source_id_length;
    const uint8_t *name_bytes;
    size_t name_length;
    size_t node_count;
    uint32_t background_rgba8;
} FigmigPageInfo;

typedef struct {
    uint64_t id;
    uint32_t parent_index;
    uint16_t kind;
    uint16_t _padding;
    uint32_t presentation_flags;
    const uint8_t *source_id_bytes;
    size_t source_id_length;
    const uint8_t *name_bytes;
    size_t name_length;
    FigmigAffineTransform transform;
    float local_width;
    float local_height;
    FigmigBounds bounds;
} FigmigNodeInfo;

void *figmig_core_create_synthetic(size_t node_count, uint64_t seed);
void *figmig_core_create_from_manifest_json(
    const uint8_t *bytes,
    size_t length,
    char *error_buffer,
    size_t error_capacity
);
void figmig_core_destroy(void *core);
bool figmig_core_prepare_frame(void *core, FigmigCamera camera, FigmigFramePacket *output);
bool figmig_core_get_text_layout_batch(const void *core, FigmigTextLayoutBatch *output);
bool figmig_core_get_image_layout_batch(const void *core, FigmigImageLayoutBatch *output);
void *figmig_core_create_vector_job(const void *core, float tolerance);
bool figmig_vector_job_tessellate(void *job);
bool figmig_vector_job_get_batch(const void *job, FigmigVectorMeshBatch *output);
void figmig_vector_job_destroy(void *job);
uint64_t figmig_core_hit_test(void *core, float x, float y);
bool figmig_core_set_selected(void *core, uint64_t id);
bool figmig_core_apply_scene_updates(
    void *core,
    const FigmigSceneItemUpdate *updates,
    size_t update_count
);
bool figmig_core_run_idle_maintenance(void *core);
bool figmig_core_set_active_page(void *core, size_t page_index);
bool figmig_core_get_page_info(const void *core, size_t page_index, FigmigPageInfo *output);
bool figmig_core_get_node_info(const void *core, size_t node_index, FigmigNodeInfo *output);
bool figmig_core_get_stats(const void *core, FigmigCoreStats *output);
size_t figmig_core_render_item_size(void);
size_t figmig_core_paint_item_size(void);
size_t figmig_core_scene_item_update_size(void);
size_t figmig_core_text_layout_item_size(void);
size_t figmig_core_image_layout_item_size(void);
size_t figmig_core_vector_vertex_size(void);
size_t figmig_core_primitive_range_size(void);

#ifdef __cplusplus
}
#endif

#endif
