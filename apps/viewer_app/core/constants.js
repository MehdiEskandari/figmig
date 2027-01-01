/**
 * Core constants for the Figma viewer
 * Extracted from viewer-app.js for better organization
 */

// =============================================================================
// UI Layout Constants
// =============================================================================

export const SIDEBAR_RAIL_WIDTH = 57;
export const SIDEBAR_BORDER_WIDTH = 1;
export const SIDEBAR_CHROME_WIDTH = SIDEBAR_RAIL_WIDTH + SIDEBAR_BORDER_WIDTH;
export const SIDEBAR_DEFAULT_WIDTH = 298;
export const INSPECTOR_DEFAULT_WIDTH = 241;
export const SIDEBAR_MIN_WIDTH = 298;
export const SIDEBAR_MAX_WIDTH = 501;
export const INSPECTOR_MIN_WIDTH = 241;
export const ASIDE_MAX_WIDTH = 500;
export const WORKSPACE_MIN_WIDTH = 240;
export const SIDEBAR_PAGES_DEFAULT_HEIGHT = 180;
// Hide Pages with its disclosure button. An expanded split always leaves
// room for a 32px page row plus the border, and for the Layers header,
// divider, top inset and one layer row at the other extreme.
export const SIDEBAR_PAGES_MIN_HEIGHT = 33;
export const SIDEBAR_LAYERS_MIN_HEIGHT = 40 + 1 + 4 + 32;
export const SIDEBAR_UI_PREFS_KEY = 'figma-viewer:ui-prefs:v1';

// =============================================================================
// Rendering Constants
// =============================================================================

export const FULL_PAGE_PAINT_NODE_LIMIT = 1200;
export const CANVAS_SCENE_OVERSCAN_PX = 1024;
export const INSTANCE_EXPANSION_DEPTH_LIMIT = 5;
export const INSTANCE_EXPANSION_NODE_LIMIT = 2800;
export const MAX_VISIBLE_FRAME_LABELS = 60;
export const SCENE_CHROME_GPU_ENABLED = false;

// =============================================================================
// Component Chrome Constants
// =============================================================================

export const FIGMA_COMPONENT_CHROME_COLOR = '#9747ff';
export const FIGMA_COMPONENT_CHROME_LABEL_DARK_CANVAS_COLOR = '#d9b8ff';
export const FIGMA_COMPONENT_CHROME_LABEL_LIGHT_CANVAS_COLOR = '#8638e5';
export const FIGMA_CANVAS_CHROME_FONT_FAMILY = '"Figmig Inter", Inter, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
export const FIGMA_FRAME_CHROME_FONT_SIZE = 11;
export const FIGMA_SELECTION_BADGE_COLOR = '#0c8ce9';
export const FIGMA_SELECTION_BADGE_FONT_SIZE = 10;
export const FIGMA_SELECTION_BADGE_FONT_WEIGHT = 600;
export const FIGMA_SELECTION_BADGE_HEIGHT = 18;
export const FIGMA_SELECTION_BADGE_PADDING_X = 6;
export const FIGMA_SELECTION_BADGE_GAP = 8;
export const FIGMA_SELECTION_BADGE_RADIUS = 2;
export const FIGMA_FRAME_CHROME_LABEL_COLOR = '#b3b3b3';
export const FIGMA_COMPONENT_CHROME_FONT_SIZE = 11;
export const FIGMA_COMPONENT_CHROME_LABEL_HEIGHT = 16;
export const FIGMA_COMPONENT_CHROME_ICON_WIDTH = 16;
export const FIGMA_COMPONENT_CHROME_ICON_MIN_LABEL_WIDTH = 32;
export const FIGMA_COMPONENT_CHROME_ICON_PATH = 'M8 2l2 2-2 2-2-2zm0 8 2 2-2 2-2-2zM2 8l2-2 2 2-2 2zm8 0 2-2 2 2-2 2z';
export const FIGMA_SECTION_CHROME_FONT_SIZE = 11;
export const FIGMA_SECTION_CHROME_LABEL_BACKGROUND = '#292929';
export const FIGMA_SECTION_CHROME_CODE_ICON_PATH = 'M13.631 6.018a.5.5 0 0 1 .35.614l-3 10.999a.5.5 0 0 1-.964-.263l3-11a.5.5 0 0 1 .614-.35M8.146 8.646a.5.5 0 0 1 .707.708L6.207 12l2.646 2.646a.5.5 0 0 1-.707.707l-3-3a.5.5 0 0 1 0-.707zm7 0a.5.5 0 0 1 .707 0l3 3a.5.5 0 0 1 0 .707l-3 3a.5.5 0 0 1-.707-.707L17.792 12l-2.646-2.646a.5.5 0 0 1 0-.708';

// =============================================================================
// Type Sets
// =============================================================================

export const FRAME_LABEL_TYPES = new Set([
  'FRAME',
  'INSTANCE',
  'SYMBOL',
  'COMPONENT',
  'COMPONENT_SET',
  'SECTION',
  'BOOLEAN_OPERATION'
]);

export const GENERIC_FONT_FAMILIES = new Set([
  'serif',
  'sans-serif',
  'monospace',
  'system-ui',
  'ui-sans-serif',
  'ui-serif',
  'ui-monospace',
  'cursive',
  'fantasy'
]);

export const INCREMENTAL_DERIVE_SAFE_TYPES = new Set([
  'FRAME',
  'GROUP',
  'VECTOR',
  'BOOLEAN_OPERATION',
  'STAR',
  'LINE',
  'ELLIPSE',
  'REGULAR_POLYGON',
  'RECTANGLE',
  'TEXT',
  'SECTION'
]);

export const INCREMENTAL_DERIVE_CONTAINER_TYPES = new Set([
  'FRAME',
  'GROUP',
  'SECTION'
]);

export const INCREMENTAL_DERIVE_SYMBOL_ANCESTORS = new Set([
  'SYMBOL',
  'COMPONENT',
  'COMPONENT_SET'
]);

export const DRAG_DROP_CONTAINER_TYPES = new Set([
  'FRAME',
  'GROUP',
  'SECTION',
  'SYMBOL',
  'COMPONENT',
  'COMPONENT_SET',
  'INSTANCE'
]);

// =============================================================================
// Cache Limits
// =============================================================================

export const SCENE_DOCUMENT_VECTOR_TRIANGLE_CACHE_LIMIT = 4000;
export const SCENE_DOCUMENT_WORLD_VECTOR_TRIANGLE_CACHE_LIMIT = 2500;
export const SCENE_DOCUMENT_VECTOR_CULL_CACHE_LIMIT = 32;
export const SCENE_DOCUMENT_PARTIAL_GPU_CACHE_LIMIT = 6;

export const SCENE_DOCUMENT_NODE_IMAGE_REQUEST_BUDGET = 10;
export const SCENE_DOCUMENT_NODE_IMAGE_FRAME_BUDGET_MS = 18;
export const SCENE_DOCUMENT_NODE_IMAGE_IDLE_REQUEST_BUDGET = 28;
export const SCENE_DOCUMENT_NODE_IMAGE_IDLE_FRAME_BUDGET_MS = 44;

export const SCENE_DOC_TILE_IMAGE_CACHE_LIMIT = 160;

// =============================================================================
// Scene Document Tile Constants
// =============================================================================

export const SCENE_DOC_TILE_EMPTY_IMAGE = { empty: true };

// Backfill timing
export const SCENE_DOC_TILE_DEFERRED_BACKFILL_DELAY_MS = 24;
export const SCENE_DOC_TILE_DEFERRED_BACKFILL_BUDGET_MS = 5;
export const SCENE_DOC_TILE_DEFERRED_BACKFILL_MAX_PER_TICK = 1;
export const SCENE_DOC_TILE_VISIBLE_BACKFILL_BUDGET_MS = 12;
export const SCENE_DOC_TILE_COLD_VISIBLE_BACKFILL_BUDGET_MS = 18;
export const SCENE_DOC_TILE_NAVIGATION_VISIBLE_BACKFILL_BUDGET_MS = 10;
export const SCENE_DOC_TILE_VISIBLE_BACKFILL_MAX_PER_TICK = 3;
export const SCENE_DOC_TILE_COLD_VISIBLE_BACKFILL_MAX_PER_TICK = 4;
export const SCENE_DOC_TILE_NAVIGATION_VISIBLE_BACKFILL_MAX_PER_TICK = 2;
export const SCENE_DOC_TILE_NAVIGATION_VISIBLE_BACKFILL_DELAY_MS = 72;

// Raster budgets
export const SCENE_DOC_TILE_MAX_CONCURRENT_RASTERS = 4;
export const SCENE_DOC_TILE_RASTER_START_BUDGET_MS = 12;
export const SCENE_DOC_TILE_NAVIGATION_RASTER_START_BUDGET_MS = 4;

// Node count limits
export const SCENE_DOC_TILE_MAX_DEFERRED_NODE_COUNT = 80;
export const SCENE_DOC_TILE_MAX_VISIBLE_DEFERRED_NODE_COUNT = 96;
export const SCENE_DOC_TILE_MAX_VISIBLE_RETRY_NODE_COUNT = 192;
export const SCENE_DOC_TILE_GPU_PROMOTED_MAX_VISIBLE_DEFERRED_NODE_COUNT = 32;

// Markup character limits
export const SCENE_DOC_TILE_MAX_DEFERRED_MARKUP_CHARS = 70000;
export const SCENE_DOC_TILE_MAX_VISIBLE_DEFERRED_MARKUP_CHARS = 220000;
export const SCENE_DOC_TILE_MAX_RASTER_MARKUP_CHARS = 70000;
export const SCENE_DOC_TILE_MAX_VISIBLE_RASTER_MARKUP_CHARS = 90000;
export const SCENE_DOC_TILE_MAX_NAVIGATION_RASTER_MARKUP_CHARS = 45000;

// Grace periods
export const SCENE_DOC_TILE_INTERACTION_BACKFILL_GRACE_MS = 120;
export const SCENE_DOC_TILE_NAVIGATION_ACTIVE_GRACE_MS = 320;
export const SCENE_DOC_TILE_GPU_PROMOTED_BACKFILL_IDLE_DELAY_MS = 1600;

// Chunk and placeholder budgets
export const SCENE_DOC_TILE_MAX_MARKUP_CHUNK_MS = 5;
export const SCENE_DOC_TILE_PLACEHOLDER_NODE_BUDGET = 72;
export const SCENE_DOC_TILE_PLACEHOLDER_TEXT_LINE_BUDGET = 8;
export const SCENE_DOC_TILE_GPU_PLACEHOLDER_NODE_BUDGET = 32;
export const SCENE_DOC_TILE_GPU_PLACEHOLDER_TEXT_LINE_BUDGET = 4;
export const SCENE_DOC_TILE_PLACEHOLDER_BUDGET_MS = 10;
export const SCENE_DOC_TILE_GPU_PLACEHOLDER_BUDGET_MS = 3;
export const SCENE_DOC_TILE_GPU_PROMOTED_COLLECT_VISIT_BUDGET = 320;
export const SCENE_DOC_TILE_UNCOVERED_COUNT_VISIT_BUDGET = 240;
export const SCENE_DOC_TILE_MARKUP_CHUNK_NODE_BUDGET = 8;
export const SCENE_DOC_TILE_VISIBLE_MARKUP_CHUNK_NODE_BUDGET = 48;
export const SCENE_DOC_TILE_EXPENSIVE_NODE_MARKUP_MS = 5;

// Fallback and composite
export const SCENE_DOC_TILE_FALLBACK_MIN_OVERLAP = 0.04;
export const SCENE_DOC_TILE_FALLBACK_SKIP_PLACEHOLDER_COVERAGE = 0.72;
export const SCENE_DOC_TILE_FALLBACK_MAX_RECORDS = 8;
export const SCENE_DOC_TILE_COMPOSITE_BUDGET_MS = 6;
export const SCENE_DOC_TILE_NAVIGATION_COMPOSITE_BUDGET_MS = 2.5;

// Spatial
export const SCENE_DOC_SPATIAL_CELL = 1024;

// =============================================================================
// Canvas and Viewport Constants
// =============================================================================

export const INITIAL_RENDER_SETTLE_TIMEOUT_MS = 5000;
export const INITIAL_RENDER_SETTLE_STABLE_FRAMES = 2;
export const DOCUMENT_REVEAL_STABLE_FRAMES = 8;
export const DOCUMENT_REVEAL_STABLE_MS = 260;

export const CANVAS_RULER_GUTTER_PX = 20;
export const RULER_GUIDE_MAGNET_THRESHOLD_PX = 6;
export const CANVAS_PIXEL_GRID_MIN_SCALE = 8;

export const CANVAS_ZOOM_MIN_SCALE = 0.02;
export const CANVAS_ZOOM_MAX_SCALE = 256;
export const CANVAS_ZOOM_MIN_PERCENT = 1;
export const CANVAS_ZOOM_MAX_PERCENT = 25600;

// =============================================================================
// Interaction Constants
// =============================================================================

export const SELECTION_HANDLE_HIT_RADIUS_PX = 8;
export const SELECTION_ROTATION_HIT_RADIUS_PX = 18;
export const SELECTION_ROTATION_MIN_DISTANCE_PX = 10;
export const DOCUMENT_ROTATION_SNAP_DEGREES = 15;
export const SMART_GUIDE_SNAP_THRESHOLD_PX = 6;
export const MOVE_MARQUEE_DRAG_THRESHOLD_PX = 4;
export const DOCUMENT_RESIZE_MIN_SIZE = 1;
export const INTERACTION_EDGE_AUTOPAN_MARGIN_PX = 56;

// =============================================================================
// History and Storage
// =============================================================================

export const LOCAL_HISTORY_LIMIT = 80;
export const DOCUMENT_RENDER_MODE_STORAGE_KEY = 'figma.viewer.documentRenderMode';
