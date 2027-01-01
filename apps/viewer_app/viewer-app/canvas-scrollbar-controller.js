export function createCanvasScrollbarController({
  state,
  el,
  currentPage,
  overlayPageBounds,
  pageBounds,
  canvasChromeInsets,
  roundMetric,
  clamp,
  setPointerCaptureSafe,
  releasePointerCaptureSafe,
  updateSceneTransform,
  renderCanvas,
}) {
  function canvasScrollbarWorldBounds(page = currentPage()) {
    if (!page) {
      return null;
    }
    const bounds = overlayPageBounds(page);
    if (!bounds) {
      return null;
    }
    return {
      x: roundMetric(Number(bounds.x) || 0),
      y: roundMetric(Number(bounds.y) || 0),
      w: roundMetric(Math.max(Number(bounds.w ?? bounds.width) || 1, 1)),
      h: roundMetric(Math.max(Number(bounds.h ?? bounds.height) || 1, 1)),
    };
  }

  function canvasScrollbarMetrics(axis, bounds = canvasScrollbarWorldBounds(), stageRect = el.sceneStage?.getBoundingClientRect?.()) {
    if (!bounds || !stageRect || !(stageRect.width > 0) || !(stageRect.height > 0)) {
      return null;
    }
    const page = currentPage();
    const sceneBounds = page ? pageBounds(page) : bounds;
    const insets = canvasChromeInsets();
    const scale = Math.max(Number(state.viewport.scale) || 0, 0.001);
    const contentSize = axis === 'x'
      ? Math.max(Number(bounds.w ?? bounds.width) || 1, 1)
      : Math.max(Number(bounds.h ?? bounds.height) || 1, 1);
    const viewportSize = axis === 'x'
      ? Math.max(stageRect.width - insets.left - insets.right, 1) / scale
      : Math.max(stageRect.height - insets.top - insets.bottom, 1) / scale;
    const range = Math.max(contentSize - viewportSize, 0);
    if (!(range > 0.5)) {
      return null;
    }
    const trackInset = 10;
    const crossAxisReserve = 22;
    const trackSize = axis === 'x'
      ? Math.max(stageRect.width - insets.left - insets.right - trackInset - crossAxisReserve, 48)
      : Math.max(stageRect.height - insets.top - insets.bottom - trackInset - crossAxisReserve, 48);
    const thumbSize = Math.max(Math.min(trackSize * (viewportSize / contentSize), trackSize), Math.min(trackSize, 44));
    const travel = Math.max(trackSize - thumbSize, 1);
    const viewStart = axis === 'x'
      ? (sceneBounds.x || 0) + (-state.viewport.panX / scale)
      : (sceneBounds.y || 0) + (-state.viewport.panY / scale);
    const contentStart = axis === 'x' ? (bounds.x || 0) : (bounds.y || 0);
    const normalized = clamp((viewStart - contentStart) / range, 0, 1);
    return {
      axis,
      bounds,
      sceneOrigin: axis === 'x' ? (sceneBounds.x || 0) : (sceneBounds.y || 0),
      scale,
      viewportSize,
      contentSize,
      range,
      trackSize: roundMetric(trackSize),
      thumbSize: roundMetric(thumbSize),
      thumbOffset: roundMetric(normalized * travel),
      travel,
      normalized,
    };
  }

  function syncCanvasScrollbars() {
    const layer = el.canvasScrollbarLayer;
    if (!layer || !el.canvasScrollbarX || !el.canvasScrollbarY) {
      return;
    }
    const stageRect = el.sceneStage?.getBoundingClientRect?.();
    const bounds = canvasScrollbarWorldBounds();
    const metricsX = canvasScrollbarMetrics('x', bounds, stageRect);
    const metricsY = canvasScrollbarMetrics('y', bounds, stageRect);
    const insets = canvasChromeInsets();
    const hasHorizontal = !!metricsX;
    const hasVertical = !!metricsY;
    el.canvasScrollbarX.hidden = !hasHorizontal;
    el.canvasScrollbarY.hidden = !hasVertical;
    if (hasHorizontal) {
      el.canvasScrollbarX.style.setProperty('--canvas-scrollbar-x-left', `${roundMetric(insets.left + 10)}px`);
      el.canvasScrollbarX.style.setProperty('--canvas-scrollbar-x-width', `${metricsX.trackSize}px`);
      el.canvasScrollbarThumbX?.style.setProperty('--canvas-scrollbar-x-thumb-left', `${metricsX.thumbOffset}px`);
      el.canvasScrollbarThumbX?.style.setProperty('--canvas-scrollbar-x-thumb-width', `${metricsX.thumbSize}px`);
    }
    if (hasVertical) {
      el.canvasScrollbarY.style.setProperty('--canvas-scrollbar-y-top', `${roundMetric(insets.top + 10)}px`);
      el.canvasScrollbarY.style.setProperty('--canvas-scrollbar-y-height', `${metricsY.trackSize}px`);
      el.canvasScrollbarThumbY?.style.setProperty('--canvas-scrollbar-y-thumb-top', `${metricsY.thumbOffset}px`);
      el.canvasScrollbarThumbY?.style.setProperty('--canvas-scrollbar-y-thumb-height', `${metricsY.thumbSize}px`);
    }
  }

  function beginCanvasScrollbarDrag(event) {
    const thumb = event.target.closest?.('[data-canvas-scrollbar-thumb]');
    const axis = thumb?.dataset.canvasScrollbarThumb;
    if (axis !== 'x' && axis !== 'y') {
      return false;
    }
    if (event.button !== 0) {
      return false;
    }
    const metrics = canvasScrollbarMetrics(axis);
    if (!metrics) {
      return false;
    }
    state.canvasScrollbarDrag = {
      pointerId: event.pointerId,
      axis,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startPanX: state.viewport.panX,
      startPanY: state.viewport.panY,
      startThumbOffset: metrics.thumbOffset,
      trackSize: metrics.trackSize,
      thumbSize: metrics.thumbSize,
      travel: metrics.travel,
      range: metrics.range,
      scale: metrics.scale,
      boundStart: axis === 'x' ? (metrics.bounds.x || 0) : (metrics.bounds.y || 0),
      sceneOrigin: metrics.sceneOrigin,
    };
    thumb.closest('.canvas-scrollbar')?.classList.add('is-dragging');
    setPointerCaptureSafe(thumb, event.pointerId);
    event.preventDefault();
    event.stopPropagation();
    return true;
  }

  function updateCanvasScrollbarDrag(event) {
    const drag = state.canvasScrollbarDrag;
    if (!drag || drag.pointerId !== event.pointerId) {
      return false;
    }
    const pixelDelta = drag.axis === 'x'
      ? (event.clientX - drag.startClientX)
      : (event.clientY - drag.startClientY);
    const nextThumbOffset = clamp(drag.startThumbOffset + pixelDelta, 0, drag.travel);
    const ratio = drag.travel > 0 ? nextThumbOffset / drag.travel : 0;
    const nextWorldStart = drag.boundStart + ratio * drag.range;
    if (drag.axis === 'x') {
      state.viewport.panX = roundMetric(-(nextWorldStart - drag.sceneOrigin) * drag.scale);
    } else {
      state.viewport.panY = roundMetric(-(nextWorldStart - drag.sceneOrigin) * drag.scale);
    }
    updateSceneTransform({
      deferSceneRefresh: true,
      interactivePan: true,
      sceneRefreshDelayMs: 90,
    });
    event.preventDefault();
    event.stopPropagation();
    return true;
  }

  function finishCanvasScrollbarDrag(event = null) {
    const drag = state.canvasScrollbarDrag;
    if (!drag || (event && event.pointerId && drag.pointerId !== event.pointerId)) {
      return false;
    }
    const thumb = drag.axis === 'x' ? el.canvasScrollbarThumbX : el.canvasScrollbarThumbY;
    thumb?.closest('.canvas-scrollbar')?.classList.remove('is-dragging');
    releasePointerCaptureSafe(thumb, drag.pointerId);
    state.canvasScrollbarDrag = null;
    renderCanvas(false, {
      preserveSceneDocumentRaster: true,
      preservePendingSceneDocumentRaster: true,
      skipInspector: true,
    });
    event?.preventDefault?.();
    event?.stopPropagation?.();
    return true;
  }

  return {
    canvasScrollbarWorldBounds,
    canvasScrollbarMetrics,
    syncCanvasScrollbars,
    beginCanvasScrollbarDrag,
    updateCanvasScrollbarDrag,
    finishCanvasScrollbarDrag,
  };
}
