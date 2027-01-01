function positiveMetric(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : 0;
}

function finiteMetric(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function roundMetric(value) {
  const rounded = Math.round(finiteMetric(value) * 1_000_000) / 1_000_000;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function normalizedDeviceRotation(rotation) {
  return String(rotation || '').trim().toUpperCase() === 'CCW_90'
    ? 'CCW_90'
    : 'NONE';
}

export function prototypeDeviceIdealMetrics(preset, rotation = 'NONE') {
  const scaleFactor = positiveMetric(preset?.scaleFactor);
  const imageWidth = positiveMetric(preset?.imageWidth);
  const imageHeight = positiveMetric(preset?.imageHeight);
  const frameWidth = positiveMetric(preset?.frameWidth);
  const frameHeight = positiveMetric(preset?.frameHeight);
  if (
    !scaleFactor
    || !imageWidth
    || !imageHeight
    || !frameWidth
    || !frameHeight
  ) {
    return null;
  }
  const sourceImageWidth = imageWidth / scaleFactor;
  const sourceImageHeight = imageHeight / scaleFactor;
  const sourceOffsetX = finiteMetric(preset?.offsetX);
  const sourceOffsetY = finiteMetric(preset?.offsetY);
  const normalizedRotation = normalizedDeviceRotation(rotation);
  if (normalizedRotation === 'CCW_90') {
    return {
      imageWidth: roundMetric(sourceImageHeight),
      imageHeight: roundMetric(sourceImageWidth),
      frameWidth: frameHeight,
      frameHeight: frameWidth,
      offsetX: sourceOffsetY,
      offsetY: roundMetric(sourceImageWidth - sourceOffsetX - frameWidth),
      rotation: normalizedRotation,
      sourceImageWidth: roundMetric(sourceImageWidth),
      sourceImageHeight: roundMetric(sourceImageHeight),
    };
  }
  return {
    imageWidth: roundMetric(sourceImageWidth),
    imageHeight: roundMetric(sourceImageHeight),
    frameWidth,
    frameHeight,
    offsetX: sourceOffsetX,
    offsetY: sourceOffsetY,
    rotation: normalizedRotation,
    sourceImageWidth: roundMetric(sourceImageWidth),
    sourceImageHeight: roundMetric(sourceImageHeight),
  };
}

export function prototypeDeviceScaleForViewport({
  preset,
  rotation = 'NONE',
  viewportWidth,
  viewportHeight,
  mode = 'fit',
} = {}) {
  const metrics = prototypeDeviceIdealMetrics(preset, rotation);
  const width = positiveMetric(viewportWidth);
  const height = positiveMetric(viewportHeight);
  if (!metrics || !width || !height) {
    return 0;
  }
  const widthRatio = width / metrics.imageWidth;
  const heightRatio = height / metrics.imageHeight;
  if (mode === 'actual') {
    return 1;
  }
  if (mode === 'width') {
    return widthRatio;
  }
  if (mode === 'fill') {
    return Math.max(widthRatio, heightRatio);
  }
  return Math.min(1, widthRatio, heightRatio);
}

export function prototypeDevicePresentationGeometry({
  preset,
  rotation = 'NONE',
  viewport,
  frameRect,
  pageBounds,
  mode = 'fit',
} = {}) {
  const metrics = prototypeDeviceIdealMetrics(preset, rotation);
  const viewportWidth = positiveMetric(viewport?.width);
  const viewportHeight = positiveMetric(viewport?.height);
  if (!metrics || !viewportWidth || !viewportHeight) {
    return null;
  }
  const scale = prototypeDeviceScaleForViewport({
    preset,
    rotation: metrics.rotation,
    viewportWidth,
    viewportHeight,
    mode,
  });
  if (!(scale > 0)) {
    return null;
  }
  const deviceWidth = metrics.imageWidth * scale;
  const deviceHeight = metrics.imageHeight * scale;
  const viewportX = finiteMetric(viewport?.x);
  const viewportY = finiteMetric(viewport?.y);
  const deviceX = viewportX + ((viewportWidth - deviceWidth) / 2);
  // Live Figma keeps an over-height 100% device pinned to the presentation
  // aperture's authored top. Centering that overflow clips the bezel/header
  // before the prototype starts. Fit and non-overflowing modes remain centered.
  const deviceY = mode === 'actual' && deviceHeight > viewportHeight
    ? viewportY
    : viewportY + ((viewportHeight - deviceHeight) / 2);
  const contentX = deviceX + (metrics.offsetX * scale);
  const contentY = deviceY + (metrics.offsetY * scale);
  const contentWidth = metrics.frameWidth * scale;
  const contentHeight = metrics.frameHeight * scale;
  const sourceImageWidth = metrics.sourceImageWidth * scale;
  const sourceImageHeight = metrics.sourceImageHeight * scale;
  const sourceImageRect = metrics.rotation === 'CCW_90'
    ? {
        x: deviceX + ((deviceWidth - sourceImageWidth) / 2),
        y: deviceY + ((deviceHeight - sourceImageHeight) / 2),
        width: sourceImageWidth,
        height: sourceImageHeight,
      }
    : {
        x: deviceX,
        y: deviceY,
        width: deviceWidth,
        height: deviceHeight,
      };
  const frameX = finiteMetric(frameRect?.x);
  const frameY = finiteMetric(frameRect?.y);
  const pageX = finiteMetric(pageBounds?.x);
  const pageY = finiteMetric(pageBounds?.y);
  return {
    mode,
    scale: roundMetric(scale),
    panX: roundMetric(contentX - ((frameX - pageX) * scale)),
    panY: roundMetric(contentY - ((frameY - pageY) * scale)),
    renderedWidth: roundMetric(contentWidth),
    renderedHeight: roundMetric(contentHeight),
    responsiveFrameWidth: null,
    responsiveFrameHeight: null,
    presetIdentifier: preset.presetIdentifier,
    styleName: preset.styleName,
    frameUrl: preset.frameUrl,
    rotation: metrics.rotation,
    frameTransform: metrics.rotation === 'CCW_90' ? 'rotate(-90deg)' : 'none',
    sourceImageRect: {
      x: roundMetric(sourceImageRect.x),
      y: roundMetric(sourceImageRect.y),
      width: roundMetric(sourceImageRect.width),
      height: roundMetric(sourceImageRect.height),
    },
    deviceRect: {
      x: roundMetric(deviceX),
      y: roundMetric(deviceY),
      width: roundMetric(deviceWidth),
      height: roundMetric(deviceHeight),
    },
    contentRect: {
      x: roundMetric(contentX),
      y: roundMetric(contentY),
      width: roundMetric(contentWidth),
      height: roundMetric(contentHeight),
    },
  };
}
