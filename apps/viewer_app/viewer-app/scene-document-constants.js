export const INTERACTION_EDGE_AUTOPAN_FRAME_MS = 1000 / 60;
export const INTERACTION_EDGE_AUTOPAN_MAX_SPEED_PX_PER_SECOND = 960;
export const SCENE_DOCUMENT_MAX_PIXELS = 64000000;
export const SCENE_DOCUMENT_RASTER_CACHE_LIMIT = 8;
export const SCENE_DOCUMENT_RASTER_CACHE_MAX_PIXELS = 96 * 1024 * 1024;
export const SCENE_DOCUMENT_RASTER_SCALE_STEP = 0.5;
export const SCENE_DOCUMENT_RASTER_SCALE_HYSTERESIS = 0.18;
export const INTERACTIVE_SCENE_REFRESH_DELAY_MS = 120;
export const CANVAS_VIEWPORT_CULL_PADDING_PX = 320;
export const GPU_DOCUMENT_VIEWPORT_PREFETCH_PADDING_PX = 1600;
export const GPU_DOCUMENT_DIRECT_DRAW_CULL_PADDING_PX = 960;
export const GPU_DOCUMENT_PARTIAL_MAX_NODES = 900;
export const GPU_DOCUMENT_PARTIAL_TEXT_MIN_SCALE = 0.18;
export const GPU_DOCUMENT_PARTIAL_TEXT_NODE_BUDGET = 360;
export const GPU_DOCUMENT_PARTIAL_TEXT_NAVIGATION_NODE_BUDGET = 96;
export const GPU_DOCUMENT_PARTIAL_TEXT_WARMUP_NODE_BUDGET = 420;
export const GPU_DOCUMENT_PARTIAL_TEXT_FRAME_BUDGET_MS = 18;
export const GPU_DOCUMENT_PARTIAL_TEXT_DRAW_ORDER_OFFSET = 800000;
export const GPU_DOCUMENT_PARTIAL_VECTOR_TRIANGLE_BUDGET = 18000;
export const GPU_DOCUMENT_PARTIAL_VECTOR_NAVIGATION_TRIANGLE_BUDGET = 3200;
export const GPU_DOCUMENT_PARTIAL_COVERAGE_MAX_NODES = 160;
export const GPU_DOCUMENT_PARTIAL_COVERAGE_NAVIGATION_MAX_NODES = 96;
export const GPU_DOCUMENT_PARTIAL_COVERAGE_MIN_SCREEN_PX = 1.5;
export const GPU_DOCUMENT_PARTIAL_RASTER_OCCLUSION_MIN_COVERAGE = 0.92;

export const SCENE_DOCUMENT_DRAW_BOX_IMAGES_ON_CANVAS = true;
export const SCENE_DOCUMENT_RASTER_IMAGE_ID = 900000;
export const SCENE_DOCUMENT_NODE_IMAGE_ID_BASE = 910000;
export const SCENE_DOCUMENT_TILE_IMAGE_ID_BASE = 960000;
export const SCENE_TEXT_ATLAS_IMAGE_ID_BASE = 1000000;
export const SCENE_CHROME_TEXT_ATLAS_IMAGE_ID_BASE = 1100000;
export const SCENE_TEXT_GLYPH_ATLAS_IMAGE_ID_BASE = 1200000;
export const SCENE_CHROME_TEXT_GLYPH_ATLAS_IMAGE_ID_BASE = 1300000;
export const SCENE_TEXT_ATLAS_PAGE_PX = 2048;
export const SCENE_TEXT_ATLAS_PADDING_PX = 2;
export const SCENE_TEXT_ATLAS_MAX_SCALE = 8;
export const SCENE_TEXT_ATLAS_INTERACTIVE_MAX_SCALE = 2;
export const SCENE_TEXT_ATLAS_BITMAP_MAX_PIXELS = 16777216;
export const SCENE_TEXT_GLYPH_SDF_PADDING_PX = 12;
export const SCENE_TEXT_GLYPH_SDF_RANGE_PX = 8;

export const SCENE_DOCUMENT_USE_DOM_TEXT_OVERLAY = true;
export const SCENE_TEXT_USE_GPU_GLYPHS = false;

export const SCENE_DOC_TILE_TARGET_SCREEN_PX = 1024;
export const SCENE_DOC_TILE_MAX_RASTER_SCALE = 2;
export const SCENE_DOC_TILE_DENSE_LOW_ZOOM_TARGET_SCREEN_PX = 512;
export const SCENE_DOC_TILE_INTERACTIVE_DENSE_LOW_ZOOM_TARGET_SCREEN_PX = 128;
export const SCENE_DOC_TILE_DENSE_LOW_ZOOM_NODE_THRESHOLD = 500;
export const SCENE_DOC_TILE_BAND_RATIO = 1.5;
export const SCENE_DOC_TILE_BASE_MARGIN_TILES = 2;
export const SCENE_DOC_TILE_INTERACTIVE_MARGIN_TILES = 3;
export const SCENE_DOC_TILE_LOW_ZOOM_MARGIN_TILES = 4;
export const SCENE_DOC_TILE_VELOCITY_PREFETCH_SCREEN_PX = 1800;
export const SCENE_DOC_TILE_LOW_ZOOM_SCALE = 0.35;

export const COMPLEX_TEXT_SHAPING_RE = /[\u0590-\u05ff\u0600-\u08ff\u0900-\u0d7f\u0e00-\u0e7f\u0f00-\u109f\u1780-\u17ff\u200c\u200d]/u;
export const RTL_TEXT_RE = /[\u0590-\u08ff]/u;

export const PARITY_TRACE_TEXT_NODE_IDS = new Set(['4957:45519', '4957:45520']);

export const SCENE_DOCUMENT_MARKUP_CSS = [
  'html,body{margin:0;padding:0;background:transparent;}',
  '*{box-sizing:border-box;}',
  '.scene-document-shell{width:100%;height:100%;margin:0;padding:0;background:transparent;}',
  '.scene-document-root{--canvas:#f3f3f3;position:relative;width:100%;height:100%;overflow:hidden;background:transparent;}',
  '.scene-preview{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;object-position:center center;pointer-events:none;user-select:none;opacity:0.98;image-rendering:auto;}',
  '.scene-document-root.is-focus-fit .scene-preview{opacity:0.72;}',
  '.scene-document-root.is-full-paint .scene-preview{opacity:0.38;}',
  '.preview-crop{position:absolute;overflow:hidden;pointer-events:none;background:var(--canvas);}',
  '.painted-box-node{position:absolute;pointer-events:none;overflow:hidden;transform-origin:top left;}',
  '.vector-overlay-node{--vector-tone:1;--node-opacity:1;position:absolute;overflow:visible;pointer-events:none;opacity:calc(var(--vector-tone) * var(--node-opacity));transform-origin:center center;}',
  '.scene-document-root.has-preview-guide .vector-overlay-node{--vector-tone:0.74;}',
  '.scene-document-root.has-preview-guide .vector-overlay-node.is-context{--vector-tone:0.52;}',
  '.scene-document-root.has-preview-guide .vector-overlay-node.is-hovered{--vector-tone:0.88;}',
  '.vector-overlay-node.is-selected{--vector-tone:1;}',
  '.vector-overlay-node path{shape-rendering:geometricPrecision;}',
  '.text-overlay-node{--text-tone:1;--node-opacity:1;position:absolute;display:flex;pointer-events:none;opacity:calc(var(--text-tone) * var(--node-opacity));transform-origin:top left;}',
  '.scene-document-root.has-preview-guide .text-overlay-node{--text-tone:0.78;}',
  '.scene-document-root.has-preview-guide .text-overlay-node.is-context{--text-tone:0.56;}',
  '.scene-document-root.has-preview-guide .text-overlay-node.is-hovered{--text-tone:0.9;}',
  '.text-overlay-node.is-selected{--text-tone:1;}',
  '.text-overlay-content{display:block;width:100%;min-width:0;font-feature-settings:"ss02" on,"liga" on,"calt" on;font-kerning:normal;font-synthesis:none;text-rendering:geometricPrecision;-webkit-font-smoothing:antialiased;-moz-osx-font-smoothing:grayscale;}',
  '.line-overlay-node{position:absolute;pointer-events:none;transform-origin:top left;}',
].join('');
