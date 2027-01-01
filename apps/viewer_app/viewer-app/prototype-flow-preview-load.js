export const PROTOTYPE_FLOW_PREVIEW_LOAD_MESSAGE = (
  'figmig:prototype-flow-preview-load-state'
);

function previewLoadErrorMessage(error, fallback) {
  return String(error?.message || error || fallback || 'Prototype preview failed to load.');
}

export function prototypeFlowPreviewFramePaintCommitted({
  expectedFrameId,
  currentFrameId,
  snapshotRevision,
  contentRevision,
  transitionSceneReady = false,
  tileGpuReady = false,
  tileGpuPresented = false,
  liveVideoFrameReady = false,
} = {}) {
  const expectedId = String(expectedFrameId || '');
  if (
    !expectedId
    || String(currentFrameId || '') !== expectedId
  ) {
    return false;
  }
  // A video-only playback frame is painted by the live DOM plane and can
  // legitimately have no document-raster snapshot for this revision.
  if (liveVideoFrameReady === true) {
    return true;
  }
  if (
    !Number.isFinite(Number(snapshotRevision))
    || Number(snapshotRevision) !== Number(contentRevision)
  ) {
    return false;
  }
  return transitionSceneReady === true
    || (tileGpuReady === true && tileGpuPresented === true);
}

export function prototypeFlowPreviewLoadStateFromMessage(message, expectedNodeId = '') {
  if (
    !message
    || message.type !== PROTOTYPE_FLOW_PREVIEW_LOAD_MESSAGE
    || !['ready', 'error'].includes(String(message.status || ''))
  ) {
    return null;
  }
  const nodeId = String(message.nodeId || '');
  if (expectedNodeId && nodeId !== String(expectedNodeId)) {
    return null;
  }
  return {
    status: String(message.status),
    nodeId,
    pageId: String(message.pageId || ''),
    frameId: String(message.frameId || ''),
    error: String(message.error || ''),
  };
}

export async function waitForPrototypeFlowPreviewFramePaint({
  frameId,
  isPaintCommitted,
  timeoutMs = 9000,
  pollMs = 16,
  now = () => Date.now(),
  wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
} = {}) {
  const normalizedFrameId = String(frameId || '');
  if (!normalizedFrameId || typeof isPaintCommitted !== 'function') {
    return false;
  }
  const timeout = Math.max(Number(timeoutMs) || 0, 0);
  const interval = Math.max(Number(pollMs) || 1, 1);
  const deadline = now() + timeout;
  while (true) {
    if (isPaintCommitted(normalizedFrameId) === true) {
      return true;
    }
    const remaining = deadline - now();
    if (remaining <= 0) {
      return false;
    }
    await wait(Math.min(interval, remaining));
  }
}

export function createPrototypeFlowPreviewBootstrapController({
  windowLike,
  documentLike,
  startPlayback,
  waitForPaint,
  postState,
} = {}) {
  if (
    !windowLike
    || !documentLike
    || typeof startPlayback !== 'function'
    || typeof waitForPaint !== 'function'
  ) {
    throw new TypeError('Prototype Preview bootstrap requires window, document, start and paint owners.');
  }

  let startup = null;
  let running = null;
  let waitingForViewerReady = false;
  let disposed = false;
  let generation = 0;

  const emit = (observed, isCurrent, status, error = '') => {
    if (!isCurrent()) return false;
    const message = {
      type: PROTOTYPE_FLOW_PREVIEW_LOAD_MESSAGE,
      status,
      nodeId: observed.nodeId,
      pageId: observed.pageId,
      frameId: status === 'ready' ? observed.nodeId : '',
      error: String(error || ''),
      ...(observed.nonce ? { nonce: observed.nonce } : {}),
    };
    if (typeof postState === 'function') {
      postState(message);
      return isCurrent();
    }
    if (windowLike.parent && windowLike.parent !== windowLike) {
      windowLike.parent.postMessage(message, windowLike.location?.origin || '*');
    }
    return isCurrent();
  };

  const stopWaiting = () => {
    if (!waitingForViewerReady) return;
    waitingForViewerReady = false;
    windowLike.removeEventListener?.('figma:viewer-ready', handleViewerReady);
  };

  const run = () => {
    if (disposed || !startup) {
      return Promise.resolve(false);
    }
    if (running) {
      return running;
    }
    stopWaiting();
    const observed = startup;
    const runGeneration = generation;
    const isCurrent = () => !disposed && generation === runGeneration && startup === observed;
    running = Promise.resolve().then(async () => {
      if (!isCurrent()) return false;
      try {
        const started = await startPlayback(observed.mode, {
          startFrameId: observed.nodeId,
        });
        if (!isCurrent()) return false;
        if (started !== true) {
          emit(observed, isCurrent, 'error', 'Prototype starting frame is unavailable.');
          return false;
        }
        const painted = await waitForPaint(observed);
        if (!isCurrent()) return false;
        if (painted !== true) {
          emit(observed, isCurrent, 'error', 'Prototype frame did not finish rendering.');
          return false;
        }
        return emit(observed, isCurrent, 'ready');
      } catch (error) {
        emit(observed, isCurrent, 'error', previewLoadErrorMessage(error));
        return false;
      }
    });
    return running;
  };

  function handleViewerReady() {
    void run();
  }

  return {
    arm(nextStartup) {
      if (
        disposed
        || !nextStartup?.nodeId
        || !['preview', 'present'].includes(String(nextStartup.mode || ''))
        || (Object.hasOwn(nextStartup, 'nonce')
          && (typeof nextStartup.nonce !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(nextStartup.nonce)))
      ) {
        return false;
      }
      stopWaiting();
      const armGeneration = ++generation;
      running = null;
      startup = Object.freeze({
        nodeId: String(nextStartup.nodeId),
        pageId: String(nextStartup.pageId || ''),
        mode: String(nextStartup.mode),
        ...(typeof nextStartup.nonce === 'string' && nextStartup.nonce
          ? { nonce: nextStartup.nonce }
          : {}),
      });
      if (
        startup.mode === 'preview'
        || documentLike.body?.classList?.contains?.('viewer-ready')
      ) {
        windowLike.queueMicrotask?.(() => {
          if (!disposed && armGeneration === generation) void run();
        });
      } else {
        waitingForViewerReady = true;
        windowLike.addEventListener?.('figma:viewer-ready', handleViewerReady, { once: true });
      }
      return true;
    },
    run,
    dispose() {
      disposed = true;
      generation += 1;
      startup = null;
      stopWaiting();
    },
  };
}
