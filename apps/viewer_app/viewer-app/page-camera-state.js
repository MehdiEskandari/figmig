const MAX_PERSISTED_PAGE_CAMERAS = 512;

function normalizedPageId(value) {
  return String(value || '').trim();
}

export function pageViewportCameraSnapshot(pageId, camera) {
  const normalizedPageIdValue = normalizedPageId(pageId || camera?.pageId);
  const scale = Number(camera?.scale);
  const panX = Number(camera?.panX);
  const panY = Number(camera?.panY);
  if (
    !normalizedPageIdValue
    || !Number.isFinite(scale)
    || scale <= 0
    || !Number.isFinite(panX)
    || !Number.isFinite(panY)
  ) {
    return null;
  }
  const fitScale = Number(camera?.fitScale);
  return {
    pageId: normalizedPageIdValue,
    scale,
    panX,
    panY,
    fitScale: Number.isFinite(fitScale) && fitScale > 0 ? fitScale : scale,
    fitTargetKey: String(camera?.fitTargetKey || ''),
  };
}

export function rememberPageViewportCamera(cameraByPageId, pageId, camera) {
  if (!(cameraByPageId instanceof Map)) {
    return false;
  }
  const snapshot = pageViewportCameraSnapshot(pageId, camera);
  if (!snapshot) {
    return false;
  }
  cameraByPageId.set(snapshot.pageId, snapshot);
  return true;
}

export function applyPageViewportCameraSnapshot(snapshot, pageId, viewport) {
  const normalizedPageIdValue = normalizedPageId(pageId);
  const normalized = pageViewportCameraSnapshot(normalizedPageIdValue, snapshot);
  if (
    !viewport
    || !normalized
    || normalized.pageId !== normalizedPageIdValue
    || normalizedPageId(snapshot?.pageId) !== normalizedPageIdValue
  ) {
    return false;
  }
  viewport.pageId = normalized.pageId;
  viewport.scale = normalized.scale;
  viewport.panX = normalized.panX;
  viewport.panY = normalized.panY;
  viewport.fitScale = normalized.fitScale;
  viewport.fitTargetKey = normalized.fitTargetKey;
  return true;
}

export function restorePageViewportCamera(cameraByPageId, pageId, viewport) {
  if (!(cameraByPageId instanceof Map)) {
    return false;
  }
  return applyPageViewportCameraSnapshot(
    cameraByPageId.get(normalizedPageId(pageId)),
    pageId,
    viewport,
  );
}

export function serializePageViewportCameraState(cameraByPageId, activePageId, activeCamera) {
  const snapshots = new Map();
  if (cameraByPageId instanceof Map) {
    for (const [pageId, camera] of cameraByPageId.entries()) {
      const snapshot = pageViewportCameraSnapshot(pageId, camera);
      if (snapshot) {
        snapshots.set(snapshot.pageId, snapshot);
      }
    }
  }
  const activeSnapshot = pageViewportCameraSnapshot(activePageId, activeCamera);
  if (activeSnapshot) {
    snapshots.delete(activeSnapshot.pageId);
    snapshots.set(activeSnapshot.pageId, activeSnapshot);
  }
  return {
    version: 2,
    pages: Object.fromEntries(Array.from(snapshots.entries()).slice(-MAX_PERSISTED_PAGE_CAMERAS)),
  };
}

export function hydratePageViewportCameraState(value, cameraByPageId) {
  if (!(cameraByPageId instanceof Map) || !value || typeof value !== 'object') {
    return 0;
  }
  const entries = value.version === 2 && value.pages && typeof value.pages === 'object'
    ? Object.entries(value.pages)
    : (value.version === 1 && value.pageId ? [[value.pageId, value]] : []);
  let hydratedCount = 0;
  for (const [pageId, camera] of entries.slice(-MAX_PERSISTED_PAGE_CAMERAS)) {
    if (rememberPageViewportCamera(cameraByPageId, pageId, camera)) {
      hydratedCount += 1;
    }
  }
  return hydratedCount;
}
