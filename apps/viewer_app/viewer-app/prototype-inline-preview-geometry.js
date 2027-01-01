import { prototypeDeviceSettings } from './prototype-device-settings.js';
import {
  prototypeDeviceIdealMetrics,
  prototypeDevicePresentationGeometry,
  prototypeDeviceScaleForViewport,
} from './prototype-device-geometry.js';

export const PROTOTYPE_INLINE_PREVIEW_HEADER_HEIGHT = 40;
export const PROTOTYPE_INLINE_PREVIEW_MAX_VIEWPORT_WIDTH = 375;
export const PROTOTYPE_INLINE_PREVIEW_MAX_VIEWPORT_HEIGHT = 376;
export const PROTOTYPE_INLINE_PREVIEW_EDGE_MARGIN = 16;

function positiveNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : null;
}

function roundedMetric(value) {
  const rounded = Math.round(value * 1000) / 1000;
  return Object.is(rounded, -0) ? 0 : rounded;
}

export function prototypeInlinePreviewAspectFitRect({
  containerWidth,
  containerHeight,
  contentWidth,
  contentHeight,
} = {}) {
  const safeContainerWidth = positiveNumber(containerWidth);
  const safeContainerHeight = positiveNumber(containerHeight);
  const safeContentWidth = positiveNumber(contentWidth);
  const safeContentHeight = positiveNumber(contentHeight);
  if (
    !safeContainerWidth
    || !safeContainerHeight
    || !safeContentWidth
    || !safeContentHeight
  ) {
    return null;
  }
  const scale = Math.min(
    safeContainerWidth / safeContentWidth,
    safeContainerHeight / safeContentHeight,
  );
  const width = safeContentWidth * scale;
  const height = safeContentHeight * scale;
  return {
    x: roundedMetric((safeContainerWidth - width) * 0.5),
    y: roundedMetric((safeContainerHeight - height) * 0.5),
    width: roundedMetric(width),
    height: roundedMetric(height),
    scale: roundedMetric(scale),
  };
}

export function prototypeInlinePreviewGeometry({
  page = {},
  frame = {},
  viewportWidth = 0,
  viewportHeight = 0,
  headerHeight = PROTOTYPE_INLINE_PREVIEW_HEADER_HEIGHT,
  edgeMargin = PROTOTYPE_INLINE_PREVIEW_EDGE_MARGIN,
  maxViewportWidth = PROTOTYPE_INLINE_PREVIEW_MAX_VIEWPORT_WIDTH,
  maxViewportHeight = PROTOTYPE_INLINE_PREVIEW_MAX_VIEWPORT_HEIGHT,
} = {}) {
  const settings = prototypeDeviceSettings(page);
  const safeHeaderHeight = Math.max(Number(headerHeight) || 0, 0);
  const safeEdgeMargin = Math.max(Number(edgeMargin) || 0, 0);
  const availableWidth = Math.min(
    Math.max(Number(maxViewportWidth) || 0, 0),
    Math.max((Number(viewportWidth) || 0) - (safeEdgeMargin * 2), 0),
  );
  const availableHeight = Math.min(
    Math.max(Number(maxViewportHeight) || 0, 0),
    Math.max(
      (Number(viewportHeight) || 0) - (safeEdgeMargin * 2) - safeHeaderHeight,
      0,
    ),
  );
  if (!(availableWidth > 0) || !(availableHeight > 0)) {
    return null;
  }

  if (settings.mode === 'PRESET' && settings.preset) {
    const presetAvailableHeight = Math.max(
      (Number(viewportHeight) || 0) - (safeEdgeMargin * 2) - safeHeaderHeight,
      0,
    );
    const metrics = prototypeDeviceIdealMetrics(
      settings.preset,
      settings.rotation,
    );
    const deviceScale = prototypeDeviceScaleForViewport({
      preset: settings.preset,
      rotation: settings.rotation,
      viewportWidth: availableWidth,
      viewportHeight: presetAvailableHeight,
      mode: 'fit',
    });
    if (!metrics || !(deviceScale > 0)) {
      return null;
    }
    const deviceWidth = metrics.imageWidth * deviceScale;
    const deviceHeight = metrics.imageHeight * deviceScale;
    const deviceGeometry = prototypeDevicePresentationGeometry({
      preset: settings.preset,
      rotation: settings.rotation,
      viewport: {
        x: 0,
        y: 0,
        width: deviceWidth,
        height: deviceHeight,
      },
      frameRect: { x: 0, y: 0 },
      pageBounds: { x: 0, y: 0 },
      mode: 'fit',
    });
    if (!deviceGeometry) {
      return null;
    }
    return {
      mode: 'preset',
      sourceWidth: metrics.imageWidth,
      sourceHeight: metrics.imageHeight,
      viewportWidth: deviceGeometry.contentRect.width,
      viewportHeight: deviceGeometry.contentRect.height,
      dialogWidth: deviceGeometry.deviceRect.width,
      dialogHeight: roundedMetric(deviceGeometry.deviceRect.height + safeHeaderHeight),
      frameRect: {
        x: 0,
        y: 0,
        width: deviceGeometry.contentRect.width,
        height: deviceGeometry.contentRect.height,
        scale: deviceGeometry.scale,
      },
      deviceRect: deviceGeometry.deviceRect,
      sourceImageRect: deviceGeometry.sourceImageRect,
      contentRect: deviceGeometry.contentRect,
      presetIdentifier: deviceGeometry.presetIdentifier,
      styleName: deviceGeometry.styleName,
      frameUrl: deviceGeometry.frameUrl,
      rotation: deviceGeometry.rotation,
      frameTransform: deviceGeometry.frameTransform,
    };
  }

  if (settings.mode !== 'CUSTOM' && settings.mode !== 'PRESENTATION') {
    return null;
  }

  const frameWidth = positiveNumber(frame.width);
  const frameHeight = positiveNumber(frame.height);
  const sourceWidth = settings.mode === 'CUSTOM'
    ? positiveNumber(settings.width)
    : frameWidth;
  const sourceHeight = settings.mode === 'CUSTOM'
    ? positiveNumber(settings.height)
    : frameHeight;
  if (!sourceWidth || !sourceHeight) {
    return null;
  }

  const scale = Math.min(
    1,
    availableWidth / sourceWidth,
    availableHeight / sourceHeight,
  );
  const previewViewportWidth = Math.max(Math.round(sourceWidth * scale), 1);
  const previewViewportHeight = Math.max(Math.round(sourceHeight * scale), 1);
  const frameRect = prototypeInlinePreviewAspectFitRect({
    containerWidth: previewViewportWidth,
    containerHeight: previewViewportHeight,
    contentWidth: frameWidth,
    contentHeight: frameHeight,
  });

  return {
    mode: settings.mode === 'CUSTOM' ? 'custom' : 'presentation',
    sourceWidth,
    sourceHeight,
    viewportWidth: previewViewportWidth,
    viewportHeight: previewViewportHeight,
    dialogWidth: previewViewportWidth,
    dialogHeight: previewViewportHeight + safeHeaderHeight,
    frameRect,
  };
}
