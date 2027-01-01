export const BOOLEAN_OPERATION_VALUES = new Set(['UNION', 'SUBTRACT', 'INTERSECT', 'EXCLUDE']);

export const FONT_FAMILY_SUBSTITUTIONS = new Map([
  ['yekan bakh fanum', ['IRANSansXFaNum', 'IRANYekan', 'IRANSans']],
  ['yekan bakh', ['IRANYekan', 'IRANSans']],
  ['b yekan', ['IRANYekan', 'IRANSans']],
  ['iransansfanum', ['IRANSansXFaNum', 'IRANSans']],
  ['inter', ['Inter', 'SF Pro Display', 'SF Pro Text', 'Helvetica Neue', 'Arial']],
  ['varela', ['Varela Round', 'Varela', 'SF Pro Text', 'Helvetica Neue', 'Arial']],
  ['sf mono', ['SF Mono', 'Menlo', 'Monaco', 'monospace']],
  // Figma files commonly encode SF Symbols as supplementary private-use
  // characters while declaring SF Pro Text. The browser-visible SF Pro Text
  // face can omit those glyphs, whereas the paired SF Pro Display face carries
  // them. Keep the paired family immediately behind Text so normal glyphs stay
  // Text-owned and symbol runs fall through to the compatible face.
  ['sf pro text', ['SF Pro Text', 'SF Pro Display', 'SF UI Text', 'SF UI Display', 'Helvetica Neue', 'Arial']],
  ['sf ui text', ['SF UI Text', 'SF UI Display', 'SF Pro Text', 'SF Pro Display', 'Helvetica Neue', 'Arial']],
]);

export const UNGROUPABLE_CONTAINER_TYPES = new Set(['GROUP', 'FRAME', 'SECTION', 'BOOLEAN_OPERATION']);

export const LOCAL_EXPORT_MAX_DIMENSION = 8192;
export const LOCAL_EXPORT_MAX_PIXELS = 48 * 1024 * 1024;

export const VIEWER_CLIPBOARD_KEY = '_figma_clipboard';
export const VIEWER_CLIPBOARD_VERSION = 1;
export const VIEWER_PASTE_OFFSET_PX = 20;

export const SUPPORTED_PASTE_IMAGE_MIME = /^image\/(png|jpe?g|webp|gif|svg\+xml)$/i;
export const PASTE_IMAGE_MAX_BYTES = 10 * 1024 * 1024;
export const SUPPORTED_PASTE_VIDEO_MIME = /^video\/(mp4|quicktime|webm)$/i;
export const PASTE_VIDEO_MAX_BYTES = 300 * 1024 * 1024;
