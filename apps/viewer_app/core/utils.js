/**
 * Core utility functions for the Figma viewer
 * Pure functions with no state dependencies
 */

// =============================================================================
// Number Utilities
// =============================================================================

/**
 * Clamp a number between min and max
 */
export function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

/**
 * Clamp opacity value between 0 and 1
 */
export function clampUnitOpacity(value, fallback = 1) {
  const numeric = typeof value === 'number' && Number.isFinite(value)
    ? value
    : fallback;
  return Math.max(Math.min(numeric, 1), 0);
}

/**
 * Check if value is a valid finite number
 */
export function isValidNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

/**
 * Round a metric value for display
 */
export function roundMetric(value) {
  if (!isValidNumber(value)) {
    return 0;
  }
  // Round to 2 decimal places, remove trailing zeros
  return Math.round(value * 100) / 100;
}

/**
 * Align a CSS-space coordinate to the nearest physical device pixel.
 */
export function snapToDevicePixel(value, devicePixelRatio = 1) {
  const numericValue = Number(value);
  if (!Number.isFinite(numericValue)) {
    return 0;
  }
  const numericRatio = Number(devicePixelRatio);
  const ratio = Number.isFinite(numericRatio) && numericRatio > 0
    ? numericRatio
    : 1;
  return Math.round(numericValue * ratio) / ratio;
}

/**
 * Round value to 3 decimal places for parity tracing
 */
export function parityTraceRound(value) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.round(number * 1000) / 1000 : null;
}

// =============================================================================
// Formatting Utilities
// =============================================================================

/**
 * Format a metric value for display
 */
export function formatMetric(value) {
  return isValidNumber(value) ? `${roundMetric(value)}` : '–';
}

/**
 * Format a percentage value (0-1 to 0-100%)
 */
export function formatPercent(value) {
  return isValidNumber(value) ? `${Math.round(value * 100)}%` : '–';
}

/**
 * Format degrees with ° symbol
 */
export function formatDegrees(value) {
  return isValidNumber(value) ? `${roundMetric(value)}°` : '0°';
}

/**
 * Format line measurement
 */
export function formatLineMeasure(value) {
  return isValidNumber(value) ? roundMetric(value) : 0;
}

// =============================================================================
// String Utilities
// =============================================================================

/**
 * Normalize font family name for comparison
 * Converts to lowercase, removes special quotes, normalizes whitespace
 */
export function normalizeFontFamilyName(family) {
  if (!family || typeof family !== 'string') {
    return '';
  }
  return family
    .toLowerCase()
    .replace(/[\u2018\u2019\u201c\u201d]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Deep clone an object using JSON serialization
 * Warning: loses functions, undefined, symbols, circular refs
 */
export function deepClone(obj) {
  try {
    return JSON.parse(JSON.stringify(obj));
  } catch (e) {
    return null;
  }
}

// =============================================================================
// Geometry Utilities
// =============================================================================

/**
 * Normalize a rectangle object with consistent properties
 */
export function normalizeRect(rect) {
  if (!rect) {
    return null;
  }
  return {
    x: rect.x ?? rect.left ?? 0,
    y: rect.y ?? rect.top ?? 0,
    width: rect.width ?? rect.w ?? 0,
    height: rect.height ?? rect.h ?? 0,
  };
}

/**
 * Normalize a world rectangle from start/end coordinates
 */
export function normalizeWorldRect(startX, startY, endX, endY) {
  const left = Math.min(startX, endX);
  const top = Math.min(startY, endY);
  const right = Math.max(startX, endX);
  const bottom = Math.max(startY, endY);

  return {
    x: left,
    y: top,
    width: right - left,
    height: bottom - top,
    left,
    top,
    right,
    bottom,
  };
}

/**
 * Trace rect for parity logging (rounds all values)
 */
export function parityTraceRect(rect) {
  if (!rect) {
    return null;
  }
  return {
    x: parityTraceRound(rect.x ?? rect.left),
    y: parityTraceRound(rect.y ?? rect.top),
    width: parityTraceRound(rect.width ?? rect.w),
    height: parityTraceRound(rect.height ?? rect.h),
    left: parityTraceRound(rect.left),
    top: parityTraceRound(rect.top),
    right: parityTraceRound(rect.right),
    bottom: parityTraceRound(rect.bottom),
  };
}

/**
 * Check if two rectangles intersect
 */
export function rectsIntersect(left, right) {
  if (!left || !right) {
    return false;
  }
  return !(
    left.x + left.width <= right.x ||
    right.x + right.width <= left.x ||
    left.y + left.height <= right.y ||
    right.y + right.height <= left.y
  );
}

/**
 * Check if container rect fully contains target rect
 */
export function rectContainsRect(containerRect, targetRect, tolerance = 0.001) {
  if (!containerRect || !targetRect) {
    return false;
  }
  return (
    targetRect.x >= containerRect.x - tolerance &&
    targetRect.y >= containerRect.y - tolerance &&
    targetRect.x + targetRect.width <= containerRect.x + containerRect.width + tolerance &&
    targetRect.y + targetRect.height <= containerRect.y + containerRect.height + tolerance
  );
}

/**
 * Clamp corner radius to valid range
 */
export function clampCornerRadiusMetric(value, minValue, maxValue) {
  if (!isValidNumber(value)) {
    return 0;
  }
  return clamp(value, minValue, maxValue);
}

/**
 * Normalize rotation degrees to 0-360 range
 */
export function normalizeRotationDegrees(value) {
  if (!isValidNumber(value)) {
    return 0;
  }
  const degrees = value % 360;
  return degrees < 0 ? degrees + 360 : degrees;
}

// =============================================================================
// Array Utilities
// =============================================================================

/**
 * Deduplicate array by converting to Set and back
 */
export function deduplicateArray(arr) {
  return Array.isArray(arr) ? [...new Set(arr)] : [];
}

/**
 * Safely get array length
 */
export function arrayLength(arr) {
  return Array.isArray(arr) ? arr.length : 0;
}

// =============================================================================
// Type Checking Utilities
// =============================================================================

/**
 * Check if value is a plain object
 */
export function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Check if value is a non-empty string
 */
export function isNonEmptyString(value) {
  return typeof value === 'string' && value.length > 0;
}

/**
 * Safely parse a number
 */
export function parseNumber(value, fallback = 0) {
  const num = Number(value);
  return isValidNumber(num) ? num : fallback;
}

// =============================================================================
// Color Utilities
// =============================================================================

/**
 * Convert hex color to RGB
 */
export function hexToRgb(hex) {
  if (!hex || typeof hex !== 'string') {
    return null;
  }

  const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
  return result ? {
    r: parseInt(result[1], 16),
    g: parseInt(result[2], 16),
    b: parseInt(result[3], 16),
  } : null;
}

/**
 * Convert RGB to hex color
 */
export function rgbToHex(r, g, b) {
  const toHex = (n) => {
    const hex = Math.round(clamp(n, 0, 255)).toString(16);
    return hex.length === 1 ? '0' + hex : hex;
  };
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

// =============================================================================
// ID Utilities
// =============================================================================

/**
 * Generate a simple unique ID
 */
export function generateId() {
  return `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
}

/**
 * Check if ID is valid (non-empty string)
 */
export function isValidId(id) {
  return isNonEmptyString(id);
}

// Color parsing and conversion utilities
export function parseColorString(value, fallback = 'rgba(255,255,255,1)') {
  const source = String(value || '').trim();
  if (!source) {
    return fallback;
  }
  if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(source)) {
    let hex = source.slice(1);
    if (hex.length === 3) {
      hex = hex.split('').map((char) => char + char).join('');
    }
    const int = parseInt(hex, 16);
    return `rgba(${(int >> 16) & 255}, ${(int >> 8) & 255}, ${int & 255}, 1)`;
  }
  if (/^rgba?\(/i.test(source)) {
    return source;
  }
  return fallback;
}

export function rgbToHsl(parts) {
  const r = clamp(parts.r, 0, 255) / 255;
  const g = clamp(parts.g, 0, 255) / 255;
  const b = clamp(parts.b, 0, 255) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;
  if (delta > 0) {
    s = l > 0.5 ? delta / (2 - max - min) : delta / (max + min);
    if (max === r) {
      h = ((g - b) / delta) % 6;
    } else if (max === g) {
      h = (b - r) / delta + 2;
    } else {
      h = (r - g) / delta + 4;
    }
    h *= 60;
    if (h < 0) {
      h += 360;
    }
  }
  return { h, s, l };
}

export function hslToRgb(h, s, l) {
  const hue = ((h % 360) + 360) % 360;
  const sat = clamp(s, 0, 1);
  const lum = clamp(l, 0, 1);
  const c = (1 - Math.abs(2 * lum - 1)) * sat;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = lum - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (hue < 60) { r = c; g = x; }
  else if (hue < 120) { r = x; g = c; }
  else if (hue < 180) { g = c; b = x; }
  else if (hue < 240) { g = x; b = c; }
  else if (hue < 300) { r = x; b = c; }
  else { r = c; b = x; }
  return {
    r: Math.round((r + m) * 255),
    g: Math.round((g + m) * 255),
    b: Math.round((b + m) * 255),
  };
}

// Angle calculation utility
export function angleBetween(ux, uy, vx, vy) {
  const dot = ux * vx + uy * vy;
  const det = ux * vy - uy * vx;
  return Math.atan2(det, dot);
}
