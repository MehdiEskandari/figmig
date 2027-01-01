export const DEFAULT_CLEAR_COLOR = [0.2666666667, 0.2666666667, 0.2666666667, 1];
export const PAGE_FILL_COLOR = [0.9529, 0.9529, 0.9529, 1];
export const PAGE_STROKE_COLOR = [0, 0, 0, 0.06];
export const GRID_MINOR_COLOR = [0, 0, 0, 0.035];
export const GRID_MAJOR_COLOR = [0, 0, 0, 0.075];
export const HOVER_STROKE_COLOR = [0.2471, 0.5412, 0.8863, 1];
export const SELECTION_STROKE_COLOR = [0.2471, 0.5412, 0.8863, 1];
export const SELECTION_HANDLE_FILL_COLOR = [1, 1, 1, 1];
export const RULER_BG_COLOR = [0.1412, 0.1412, 0.1412, 1];
export const RULER_CORNER_COLOR = [0.1373, 0.1373, 0.1373, 1];
export const RULER_BORDER_COLOR = [1, 1, 1, 0.06];
export const RULER_MINOR_MARK_COLOR = [1, 1, 1, 0.12];
export const RULER_MAJOR_MARK_COLOR = [1, 1, 1, 0.22];
export const REQUIRED_WASM_API_VERSION = 24;
export const WASM_COMMAND_STRIDE = 24;
export const RULER_GUTTER_PX = 20;
export { CANVAS_ZOOM_MIN_SCALE, CANVAS_ZOOM_MAX_SCALE, DOCUMENT_RESIZE_MIN_SIZE } from '../core/constants.js';
export const RULER_STEP_WORLD = 50;
export const SELECTION_OUTLINE_WIDTH_PX = 1.5;
export const HOVER_OUTLINE_WIDTH_PX = 1;
export const SELECTION_HANDLE_SIZE_PX = 8;
export const SELECTION_HANDLE_STROKE_WIDTH_PX = 1.5;
export const HANDLE_CODE_NONE = 0;
export const HANDLE_CODE_TO_NAME = Object.freeze({
  1: 'nw',
  2: 'n',
  3: 'ne',
  4: 'e',
  5: 'se',
  6: 's',
  7: 'sw',
  8: 'w',
});
export const HANDLE_NAME_TO_CODE = Object.freeze({
  nw: 1,
  n: 2,
  ne: 3,
  e: 4,
  se: 5,
  s: 6,
  sw: 7,
  w: 8,
});
export const PEN_DRAFT_ACTION_APPEND = 1;
export const PEN_DRAFT_ACTION_CLOSE = 2;
export const PEN_DRAFT_ACTION_IGNORE = 3;
export const DIRTY_CAMERA = 1 << 0;
export const DIRTY_COMMANDS = 1 << 1;
export const DIRTY_RESOURCES = 1 << 2;
export const DIRTY_RENDER = 1 << 3;
export const RENDER_PROFILE_QUERY = (
  typeof __FIGMIG_PRODUCTION__ === 'undefined' || __FIGMIG_PRODUCTION__ !== true
) ? 'figmaViewerRenderProfile' : '';
export const RENDER_PROFILE_STORAGE_KEY = (
  typeof __FIGMIG_PRODUCTION__ === 'undefined' || __FIGMIG_PRODUCTION__ !== true
) ? 'figma-viewer-render-profile' : '';
export const MOCK_ENGINE_API_VERSION = 1;
export const WASM_ENGINE_CACHE_BUST = `api-${REQUIRED_WASM_API_VERSION}-camera-resize-2`;
