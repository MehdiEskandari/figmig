import { CANVAS_ZOOM_MAX_SCALE, CANVAS_ZOOM_MIN_SCALE, DOCUMENT_RESIZE_MIN_SIZE, HANDLE_CODE_NONE, HANDLE_CODE_TO_NAME, HANDLE_NAME_TO_CODE } from './constants.js';
import { clamp, normalizeInteractionRect, normalizeRect, roundMetric } from './geometry.js';

export function cameraZoom(value, previous = 1) {
  const scale = Number(value);
  return Number.isFinite(scale) ? clamp(scale, CANVAS_ZOOM_MIN_SCALE, CANVAS_ZOOM_MAX_SCALE) : previous;
}

export function alignFloor(value, step) {
  return Math.floor(value / step) * step;
}

export function handleNameFromCode(code) {
  return HANDLE_CODE_TO_NAME[Math.round(Number(code) || HANDLE_CODE_NONE)] || null;
}

export function handleCodeFromName(handle) {
  return HANDLE_NAME_TO_CODE[String(handle || '').toLowerCase()] || HANDLE_CODE_NONE;
}

export function normalizeInsets(insets) {
  return {
    left: Number(insets?.left) || 0,
    top: Number(insets?.top) || 0,
    right: Number(insets?.right) || 0,
    bottom: Number(insets?.bottom) || 0,
  };
}

export function projectViewportPointToScene(camera, viewportX, viewportY, bounds) {
  const safeBounds = normalizeRect(bounds) || { x: 0, y: 0, w: 1, h: 1 };
  const zoom = Math.max(Number(camera?.zoom) || 0.001, 0.001);
  const panX = Number(camera?.panX) || 0;
  const panY = Number(camera?.panY) || 0;
  const sceneX = (Number(viewportX) - panX) / zoom;
  const sceneY = (Number(viewportY) - panY) / zoom;
  const worldX = safeBounds.x + clamp(sceneX, 0, safeBounds.w);
  const worldY = safeBounds.y + clamp(sceneY, 0, safeBounds.h);
  return {
    // Round at the model commit boundary only. At 256×, 0.01 document
    // units span 2.56 screen pixels and skip real pointer positions.
    sceneX,
    sceneY,
    worldX,
    worldY,
    bounds: safeBounds,
  };
}

function f32(value) {
  return Math.fround(Number(value) || 0);
}

function roundF32Metric(value) {
  const scaled = Math.fround(f32(value) * 100);
  const rounded = scaled < 0
    ? -Math.round(-scaled)
    : Math.round(scaled);
  return Math.fround(rounded / 100);
}

export function projectWorldRectToViewport(camera, rect, bounds) {
  const safeRect = normalizeRect(rect);
  const safeBounds = normalizeRect(bounds);
  if (!safeRect || !safeBounds) {
    return null;
  }
  // This is the MockEngineBridge equivalent of Rust's f32 camera projection.
  // Keep the intermediate operations in f32 as well as the inputs: otherwise
  // negative half-cent camera values can round one hundredth of a CSS pixel
  // differently in mock mode and make the raster fallback visibly diverge.
  const zoom = f32(Math.max(Number(camera?.zoom) || 0.001, 0.001));
  const panX = f32(camera?.panX);
  const panY = f32(camera?.panY);
  const sceneX = f32(f32(safeRect.x) - f32(safeBounds.x));
  const sceneY = f32(f32(safeRect.y) - f32(safeBounds.y));
  const width = f32(Math.max(f32(safeRect.w), 1));
  const height = f32(Math.max(f32(safeRect.h), 1));
  return {
    x: roundF32Metric(f32(f32(sceneX * zoom) + panX)),
    y: roundF32Metric(f32(f32(sceneY * zoom) + panY)),
    width: roundF32Metric(f32(width * zoom)),
    height: roundF32Metric(f32(height * zoom)),
  };
}

export function computeWorldViewportRect(camera, bounds, insets, paddingPx = 180) {
  const safeBounds = normalizeRect(bounds) || { x: 0, y: 0, w: 1, h: 1 };
  const safeInsets = normalizeInsets(insets);
  const zoom = Math.max(Number(camera?.zoom) || 0.001, 0.001);
  const panX = Number(camera?.panX) || 0;
  const panY = Number(camera?.panY) || 0;
  const viewportWidth = Math.max(Number(camera?.viewportWidth) || 0, 1);
  const viewportHeight = Math.max(Number(camera?.viewportHeight) || 0, 1);
  const usableWidth = Math.max(viewportWidth - safeInsets.left - safeInsets.right, 1);
  const usableHeight = Math.max(viewportHeight - safeInsets.top - safeInsets.bottom, 1);
  const paddingWorld = Math.max(Number(paddingPx) || 0, 0) / zoom;
  return {
    x: roundMetric(safeBounds.x + ((safeInsets.left - panX) / zoom) - paddingWorld),
    y: roundMetric(safeBounds.y + ((safeInsets.top - panY) / zoom) - paddingWorld),
    width: roundMetric(Math.max(usableWidth / zoom + paddingWorld * 2, 1)),
    height: roundMetric(Math.max(usableHeight / zoom + paddingWorld * 2, 1)),
  };
}

export function computeFitCameraToSceneBounds(camera, bounds, insets, paddingX = 20, paddingTop = 18, paddingBottom = 30) {
  const safeBounds = normalizeRect(bounds);
  if (!safeBounds) {
    return null;
  }
  const safeInsets = normalizeInsets(insets);
  const viewportWidth = Math.max(Number(camera?.viewportWidth) || 0, 1);
  const viewportHeight = Math.max(Number(camera?.viewportHeight) || 0, 1);
  const usableWidth = Math.max(viewportWidth - safeInsets.left - safeInsets.right, 1);
  const usableHeight = Math.max(viewportHeight - safeInsets.top - safeInsets.bottom, 1);
  const fitScale = cameraZoom(
    Math.min(
      (usableWidth - Math.max(Number(paddingX) || 0, 0) * 2) / safeBounds.w,
      (usableHeight - Math.max(Number(paddingTop) || 0, 0) - Math.max(Number(paddingBottom) || 0, 0)) / safeBounds.h,
    ),
  );
  return {
    fitScale,
    panX: (usableWidth - safeBounds.w * fitScale) / 2 - safeBounds.x * fitScale,
    panY: Math.max(Number(paddingTop) || 0, 0)
      + (usableHeight
        - Math.max(Number(paddingTop) || 0, 0)
        - Math.max(Number(paddingBottom) || 0, 0)
        - safeBounds.h * fitScale) / 2
      - safeBounds.y * fitScale,
  };
}

export function computeZoomCameraAboutViewportPoint(camera, nextScale, viewportX, viewportY, fitScale, insets) {
  const safeInsets = normalizeInsets(insets);
  // Figma-parity infinite canvas: absolute 2% floor (mirror of the Rust
  // engine in engine/src/camera.rs), not the old fit_scale*0.4 floor.
  // MockEngineBridge is a supported renderer fallback. Mirror the f32 inputs
  // and intermediate operations of Camera::zoom_about_viewport_point so a
  // cursor anchor cannot jump when the camera math host is WASM vs mock.
  const minScale = f32(CANVAS_ZOOM_MIN_SCALE);
  const maxScale = f32(CANVAS_ZOOM_MAX_SCALE);
  const zoom = f32(clamp(f32(Number(camera?.zoom) || minScale), minScale, maxScale));
  const panX = f32(camera?.panX);
  const panY = f32(camera?.panY);
  const clampedScale = f32(cameraZoom(nextScale, zoom));
  const insetLeft = f32(safeInsets.left);
  const insetTop = f32(safeInsets.top);
  const stageX = f32(f32(viewportX) - insetLeft);
  const stageY = f32(f32(viewportY) - insetTop);
  const statePanX = f32(panX - insetLeft);
  const statePanY = f32(panY - insetTop);
  const sceneX = f32(f32(stageX - statePanX) / zoom);
  const sceneY = f32(f32(stageY - statePanY) / zoom);
  return {
    scale: clampedScale,
    panX: f32(stageX - f32(sceneX * clampedScale)),
    panY: f32(stageY - f32(sceneY * clampedScale)),
  };
}

export function computeCenterCameraOnSceneRect(camera, rect, insets) {
  const safeRect = normalizeRect(rect);
  if (!safeRect) {
    return null;
  }
  const safeInsets = normalizeInsets(insets);
  const zoom = Math.max(Number(camera?.zoom) || 0.001, 0.001);
  const viewportWidth = Math.max(Number(camera?.viewportWidth) || 0, 1);
  const viewportHeight = Math.max(Number(camera?.viewportHeight) || 0, 1);
  const usableWidth = Math.max(viewportWidth - safeInsets.left - safeInsets.right, 1);
  const usableHeight = Math.max(viewportHeight - safeInsets.top - safeInsets.bottom, 1);
  return {
    panX: usableWidth / 2 - (safeRect.x + safeRect.w / 2) * zoom,
    panY: usableHeight / 2 - (safeRect.y + safeRect.h / 2) * zoom,
  };
}

export function pointHitsRect(rect, x, y) {
  const safeRect = normalizeInteractionRect(rect);
  if (!safeRect) {
    return false;
  }
  return (
    x >= safeRect.x &&
    x < safeRect.x + safeRect.w &&
    y >= safeRect.y &&
    y < safeRect.y + safeRect.h
  );
}

export function rectIntersectsRect(leftRect, rightRect) {
  const left = normalizeInteractionRect(leftRect);
  const right = normalizeInteractionRect(rightRect);
  if (!left || !right) {
    return false;
  }
  return (
    left.x < right.x + right.w &&
    left.x + left.w > right.x &&
    left.y < right.y + right.h &&
    left.y + left.h > right.y
  );
}

export function visibleQueryNodeIndices(queryNodes, viewportCullRect, minWidth = 0, minHeight = 0, limit = Number.POSITIVE_INFINITY) {
  const maxResults = Number.isFinite(limit)
    ? Math.max(Math.round(Number(limit) || 0), 0)
    : Number.POSITIVE_INFINITY;
  if (maxResults === 0) {
    return [];
  }
  const widthThreshold = Math.max(Number(minWidth) || 0, 0);
  const heightThreshold = Math.max(Number(minHeight) || 0, 0);
  const viewport = normalizeInteractionRect(viewportCullRect);
  const visible = (Array.isArray(queryNodes) ? queryNodes : [])
    .map((entry, index) => ({
      entry,
      index,
      rect: normalizeInteractionRect(entry?.rect),
    }))
    .filter(({ rect }) => (
      !!rect &&
      rect.w >= widthThreshold &&
      rect.h >= heightThreshold &&
      (!viewport || rectIntersectsRect(rect, viewport))
    ))
    .sort((left, right) => {
      const leftOrder = Number.isFinite(left.entry?.sortOrder) ? left.entry.sortOrder : left.index;
      const rightOrder = Number.isFinite(right.entry?.sortOrder) ? right.entry.sortOrder : right.index;
      return (leftOrder - rightOrder) || (left.index - right.index);
    })
    .map(({ index }) => index);
  return Number.isFinite(maxResults) ? visible.slice(0, maxResults) : visible;
}

export function selectionHandleEntries(rect, mode = 'all') {
  const safeRect = normalizeRect(rect);
  if (!safeRect) {
    return [];
  }
  const entries = [
    [HANDLE_NAME_TO_CODE.nw, safeRect.x, safeRect.y],
    [HANDLE_NAME_TO_CODE.n, safeRect.x + (safeRect.w / 2), safeRect.y],
    [HANDLE_NAME_TO_CODE.ne, safeRect.x + safeRect.w, safeRect.y],
    [HANDLE_NAME_TO_CODE.e, safeRect.x + safeRect.w, safeRect.y + (safeRect.h / 2)],
    [HANDLE_NAME_TO_CODE.se, safeRect.x + safeRect.w, safeRect.y + safeRect.h],
    [HANDLE_NAME_TO_CODE.s, safeRect.x + (safeRect.w / 2), safeRect.y + safeRect.h],
    [HANDLE_NAME_TO_CODE.sw, safeRect.x, safeRect.y + safeRect.h],
    [HANDLE_NAME_TO_CODE.w, safeRect.x, safeRect.y + (safeRect.h / 2)],
  ];
  if (mode === 'corners') {
    return entries.filter(([code]) => (
      code === HANDLE_NAME_TO_CODE.nw ||
      code === HANDLE_NAME_TO_CODE.ne ||
      code === HANDLE_NAME_TO_CODE.se ||
      code === HANDLE_NAME_TO_CODE.sw
    ));
  }
  return entries;
}

export function hitTestInteractionNodes(interactionNodes, worldX, worldY) {
  const hitX = Number(worldX) || 0;
  const hitY = Number(worldY) || 0;
  const nodes = Array.isArray(interactionNodes) ? interactionNodes : [];
  for (let index = nodes.length - 1; index >= 0; index -= 1) {
    const entry = nodes[index];
    if (entry?.sourceId && pointHitsRect(entry.rect, hitX, hitY)) {
      return index;
    }
  }
  return -1;
}

export function selectionHandleCodeForViewportPoint(camera, selectedRect, showSelectionHandles, viewportX, viewportY, hitRadiusPx, bounds, mode = 'all') {
  if (!showSelectionHandles) {
    return HANDLE_CODE_NONE;
  }
  const zoom = Math.max(Number(camera?.zoom) || 0.001, 0.001);
  const panX = Number(camera?.panX) || 0;
  const panY = Number(camera?.panY) || 0;
  const boundsX = Number(bounds?.x) || 0;
  const boundsY = Number(bounds?.y) || 0;
  const hitRadius = Math.max(Number(hitRadiusPx) || 0, 0);
  const stageX = Number(viewportX) || 0;
  const stageY = Number(viewportY) || 0;
  let nearestHandleCode = HANDLE_CODE_NONE;
  let nearestDistanceSquared = Number.POSITIVE_INFINITY;
  for (const [handleCode, worldX, worldY] of selectionHandleEntries(selectedRect, mode)) {
    const screenX = (worldX - boundsX) * zoom + panX;
    const screenY = (worldY - boundsY) * zoom + panY;
    const dx = stageX - screenX;
    const dy = stageY - screenY;
    if (Math.abs(dx) <= hitRadius && Math.abs(dy) <= hitRadius) {
      const distanceSquared = (dx * dx) + (dy * dy);
      if (distanceSquared < nearestDistanceSquared) {
        nearestHandleCode = handleCode;
        nearestDistanceSquared = distanceSquared;
      }
    }
  }
  return nearestHandleCode;
}

export function resizeRectWithHandle(originRect, handleCode, worldX, worldY, modifiers = {}) {
  const minSize = Math.max(Number(modifiers.minSize) || 0, DOCUMENT_RESIZE_MIN_SIZE);
  const origin = normalizeRect(originRect);
  if (!origin) return null;
  const handle = handleNameFromCode(handleCode);
  if (!handle) {
    return {
      x: origin.x,
      y: origin.y,
      width: origin.w,
      height: origin.h,
    };
  }
  const centerX = origin.x + (origin.w / 2);
  const centerY = origin.y + (origin.h / 2);
  const keepAspect = !!modifiers.keepAspect;
  const fromCenter = !!modifiers.fromCenter;
  const aspectRatio = Math.max(origin.w / Math.max(origin.h, 1), 0.0001);
  const nextWorldX = Number(worldX) || 0;
  const nextWorldY = Number(worldY) || 0;

  let left = origin.x;
  let top = origin.y;
  let right = origin.x + origin.w;
  let bottom = origin.y + origin.h;

  if (fromCenter) {
    const halfWidth = handle.includes('w') || handle.includes('e')
      ? Math.max(Math.abs(nextWorldX - centerX), minSize / 2)
      : origin.w / 2;
    const halfHeight = handle.includes('n') || handle.includes('s')
      ? Math.max(Math.abs(nextWorldY - centerY), minSize / 2)
      : origin.h / 2;
    left = centerX - halfWidth;
    right = centerX + halfWidth;
    top = centerY - halfHeight;
    bottom = centerY + halfHeight;
  } else {
    if (handle.includes('w')) {
      left = Math.min(nextWorldX, right - minSize);
    }
    if (handle.includes('e')) {
      right = Math.max(nextWorldX, left + minSize);
    }
    if (handle.includes('n')) {
      top = Math.min(nextWorldY, bottom - minSize);
    }
    if (handle.includes('s')) {
      bottom = Math.max(nextWorldY, top + minSize);
    }
  }

  let width = Math.max(right - left, minSize);
  let height = Math.max(bottom - top, minSize);

  if (keepAspect) {
    if (handle.length === 2) {
      width = Math.max(width, height * aspectRatio);
      height = Math.max(width / aspectRatio, minSize);
    } else if (handle.includes('w') || handle.includes('e')) {
      // A constrained side resize must also respect the minimum on its
      // dependent axis. Clamping only that axis squashes thin objects.
      width = Math.max(width, minSize * aspectRatio);
      height = width / aspectRatio;
    } else if (handle.includes('n') || handle.includes('s')) {
      height = Math.max(height, minSize / aspectRatio);
      width = height * aspectRatio;
    }

    if (fromCenter) {
      left = centerX - width / 2;
      right = centerX + width / 2;
      top = centerY - height / 2;
      bottom = centerY + height / 2;
    } else {
      if (handle.includes('w')) {
        left = right - width;
      } else {
        right = left + width;
      }
      if (handle.includes('n')) {
        top = bottom - height;
      } else {
        bottom = top + height;
      }
      if (handle === 'e' || handle === 'w') {
        const delta = height - origin.h;
        top = origin.y - delta / 2;
        bottom = top + height;
      }
      if (handle === 'n' || handle === 's') {
        const delta = width - origin.w;
        left = origin.x - delta / 2;
        right = left + width;
      }
    }
  }

  return {
    x: roundMetric(left),
    y: roundMetric(top),
    width: roundMetric(Math.max(right - left, minSize)),
    height: roundMetric(Math.max(bottom - top, minSize)),
  };
}
