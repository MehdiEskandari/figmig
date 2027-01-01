import { prototypeDeviceSettings } from './prototype-device-settings.js';

export const PROTOTYPE_PRESENT_DEFAULT_SCALE_MODE = 'fill';

const SCALE_MODES = new Set(['fill', 'actual', 'fit', 'width', 'responsive']);
const SCALE_MODE_CYCLE = ['fill', 'actual', 'fit', 'width', 'responsive'];
const DEVICE_SCALE_MODE_CYCLE = ['fit', 'fill', 'actual'];
const CONTENT_SCALING_MODES = new Set(['fixed', 'responsive']);
const SCALE_MODE_URL_STATE = Object.freeze({
  fill: { scaling: 'contain', contentScaling: 'fixed' },
  actual: { scaling: 'min-zoom', contentScaling: 'fixed' },
  fit: { scaling: 'scale-down', contentScaling: 'fixed' },
  width: { scaling: 'scale-down-width', contentScaling: 'fixed' },
  responsive: { scaling: 'contain', contentScaling: 'responsive' },
});
const SCALE_MODE_LABELS = Object.freeze({
  fill: 'Fill screen',
  actual: 'Actual size (100%)',
  fit: 'Fit width and height',
  width: 'Fit width',
  responsive: 'Responsive',
});

function positiveMetric(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : 0;
}

function finiteMetric(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function roundMetric(value) {
  return Math.round(finiteMetric(value) * 1_000_000) / 1_000_000;
}

function frameIsSixteenByNine(frame) {
  const width = positiveMetric(frame?.width);
  const height = positiveMetric(frame?.height);
  return width > 0 && height > 0 && Math.abs((width / height) - (16 / 9)) <= 0.005;
}

export function normalizePrototypePresentScaleMode(
  mode,
  fallback = PROTOTYPE_PRESENT_DEFAULT_SCALE_MODE,
) {
  const normalized = String(mode || '').trim().toLowerCase();
  if (SCALE_MODES.has(normalized)) {
    return normalized;
  }
  const normalizedFallback = String(fallback || '').trim().toLowerCase();
  return SCALE_MODES.has(normalizedFallback)
    ? normalizedFallback
    : PROTOTYPE_PRESENT_DEFAULT_SCALE_MODE;
}

export function prototypePresentScaleModeFromUrl(value) {
  let url;
  try {
    url = new URL(String(value || ''));
  } catch {
    return '';
  }
  const scaling = String(url.searchParams.get('scaling') || '').trim();
  return Object.entries(SCALE_MODE_URL_STATE).find(([, state]) => (
    state.contentScaling === 'fixed'
    && state.scaling === scaling
  ))?.[0] || '';
}

export function prototypePresentScaleModeUrl(value, mode) {
  let url;
  try {
    url = new URL(String(value || ''));
  } catch {
    return String(value || '');
  }
  const normalized = normalizePrototypePresentScaleMode(mode);
  const state = SCALE_MODE_URL_STATE[normalized];
  url.searchParams.set('scaling', state.scaling);
  return url.toString();
}

export function normalizePrototypePresentContentScaling(
  mode,
  fallback = 'fixed',
) {
  const normalized = String(mode || '').trim().toLowerCase();
  if (CONTENT_SCALING_MODES.has(normalized)) {
    return normalized;
  }
  const normalizedFallback = String(fallback || '').trim().toLowerCase();
  return CONTENT_SCALING_MODES.has(normalizedFallback) ? normalizedFallback : 'fixed';
}

export function prototypePresentContentScalingFromUrl(value) {
  let url;
  try {
    url = new URL(String(value || ''));
  } catch {
    return '';
  }
  const mode = String(url.searchParams.get('content-scaling') || '').trim();
  return CONTENT_SCALING_MODES.has(mode) ? mode : '';
}

export function prototypePresentContentScalingUrl(value, mode) {
  let url;
  try {
    url = new URL(String(value || ''));
  } catch {
    return String(value || '');
  }
  url.searchParams.set(
    'content-scaling',
    normalizePrototypePresentContentScaling(mode),
  );
  return url.toString();
}

export function prototypePresentDeviceFrameVisibleFromUrl(value) {
  let url;
  try {
    url = new URL(String(value || ''));
  } catch {
    return true;
  }
  return url.searchParams.get('device-frame') !== '0';
}

export function prototypePresentDeviceFrameUrl(value, visible) {
  let url;
  try {
    url = new URL(String(value || ''));
  } catch {
    return String(value || '');
  }
  if (visible === false) {
    url.searchParams.set('device-frame', '0');
  } else {
    url.searchParams.delete('device-frame');
  }
  return url.toString();
}

export function prototypePresentNextScaleMode(mode) {
  const normalized = normalizePrototypePresentScaleMode(mode);
  const index = SCALE_MODE_CYCLE.indexOf(normalized);
  return SCALE_MODE_CYCLE[(index + 1) % SCALE_MODE_CYCLE.length];
}

export function prototypePresentNextDeviceScaleMode(mode) {
  const normalized = normalizePrototypePresentScaleMode(mode, 'fit');
  const index = DEVICE_SCALE_MODE_CYCLE.indexOf(normalized);
  return index < 0
    ? DEVICE_SCALE_MODE_CYCLE[0]
    : DEVICE_SCALE_MODE_CYCLE[(index + 1) % DEVICE_SCALE_MODE_CYCLE.length];
}

export function prototypePresentScaleModeLabel(mode) {
  return SCALE_MODE_LABELS[normalizePrototypePresentScaleMode(mode)];
}

export function prototypePresentDefaultScaleMode({ page, frames = [] } = {}) {
  const deviceSettings = prototypeDeviceSettings(page);
  if (deviceSettings.mode === 'CUSTOM') {
    return 'fit';
  }
  if (deviceSettings.mode === 'PRESET') {
    return 'actual';
  }
  if (
    deviceSettings.mode === 'PRESENTATION'
    || (
      Array.isArray(frames)
      && frames.length > 0
      && frames.every(frameIsSixteenByNine)
    )
  ) {
    return 'fill';
  }
  return 'actual';
}

export function prototypePresentScaleGeometry({
  mode,
  frameRect,
  pageBounds,
  viewport,
} = {}) {
  const normalizedMode = normalizePrototypePresentScaleMode(mode);
  const frameWidth = positiveMetric(frameRect?.width);
  const frameHeight = positiveMetric(frameRect?.height);
  const viewportWidth = positiveMetric(viewport?.width);
  const viewportHeight = positiveMetric(viewport?.height);
  if (!frameWidth || !frameHeight || !viewportWidth || !viewportHeight) {
    return null;
  }

  const widthRatio = viewportWidth / frameWidth;
  const heightRatio = viewportHeight / frameHeight;
  let scale = 1;
  let renderedWidth = frameWidth;
  let renderedHeight = frameHeight;
  let responsiveFrameWidth = null;
  let responsiveFrameHeight = null;

  if (normalizedMode === 'width') {
    scale = widthRatio;
  } else if (normalizedMode === 'fit') {
    scale = Math.min(1, widthRatio, heightRatio);
  } else if (normalizedMode === 'fill') {
    scale = Math.max(widthRatio, heightRatio);
    const viewportX = Math.max(finiteMetric(viewport?.x), 0);
    const viewportY = Math.max(finiteMetric(viewport?.y), 0);
    const outerWidth = viewportWidth + (viewportX * 2);
    const outerHeight = viewportHeight + (viewportY * 2);
    if (frameWidth <= outerWidth && frameHeight <= outerHeight) {
      scale = Math.max(scale, 1);
    }
  } else if (normalizedMode === 'responsive') {
    responsiveFrameWidth = viewportWidth;
    responsiveFrameHeight = viewportHeight;
    renderedWidth = viewportWidth;
    renderedHeight = viewportHeight;
  }

  if (normalizedMode !== 'responsive') {
    renderedWidth = frameWidth * scale;
    renderedHeight = frameHeight * scale;
  }

  const viewportX = finiteMetric(viewport?.x);
  const viewportY = finiteMetric(viewport?.y);
  const pageX = finiteMetric(pageBounds?.x);
  const pageY = finiteMetric(pageBounds?.y);
  const frameX = finiteMetric(frameRect?.x);
  const frameY = finiteMetric(frameRect?.y);
  const left = viewportX + ((viewportWidth - renderedWidth) / 2);
  // Fit width is a scrollable presentation surface when the scaled frame is
  // taller than the viewport. Figma starts that surface at the authored top;
  // vertically centering it would open the prototype halfway down the frame.
  const top = normalizedMode === 'width' && renderedHeight > viewportHeight
    ? viewportY
    : viewportY + ((viewportHeight - renderedHeight) / 2);

  return {
    mode: normalizedMode,
    scale: roundMetric(scale),
    panX: roundMetric(left - ((frameX - pageX) * scale)),
    panY: roundMetric(top - ((frameY - pageY) * scale)),
    renderedWidth: roundMetric(renderedWidth),
    renderedHeight: roundMetric(renderedHeight),
    responsiveFrameWidth,
    responsiveFrameHeight,
  };
}
