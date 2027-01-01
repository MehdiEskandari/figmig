// HISTORICAL COMPARISON ONLY: never imported by production.
// Exact pre-retirement apps/viewer_app/viewer-app/numeric-scrub-controller.js.
// SHA256 81c96792bc17f00e6867295aba8c792912f98aefa1f376ac31537ecd814a9de9.
// Preserves native gesture samples for comparison with the current typed Appearance store.
export function createNumericScrubController({
  state,
  el,
  documentRef,
  windowRef,
  clamp,
  numericScrubSpeedMultiplier,
  numericScrubValueFromDelta,
  setPointerCaptureSafe,
  releasePointerCaptureSafe,
  numericScrubUsesFixedSpeed,
  designInlineFieldLiveCommitsMutation,
  commitNumericScrubValue,
  prepareAppearanceOpacityPreview,
  clearPaintMutationRefresh,
  schedulePaintMutationRefresh,
  scheduleLiveInlineMutationRefresh,
  scheduleInspectorMutationRefresh,
  scheduleInspectorMutationPreviewRelease,
  prepareInspectorMutationCommittedRaster = () => false,
  refreshLocalInspectorAfterLiveMutation,
  createNumericScrubInteractionId = () => '',
  finishNumericScrubInteraction = () => {},
  nowProvider = () => globalThis.performance?.now?.() ?? Date.now(),
}) {
  const pointerLockTargets = new WeakSet();

  function syncNumericScrubPointerLock() {
    const target = documentRef.pointerLockElement;
    const scrub = state.numericScrub;
    if (scrub) {
      const lostOwnedLock = scrub.pointerLockActive && !target;
      scrub.pointerLockActive = !!(scrub.active && target === scrub.target);
      if (scrub.pointerLockActive || !target) {
        scrub.pointerLockPending = false;
      }
      // Escape is consumed by the browser while locked, so no keydown reaches
      // the editor. Treat that release as cancellation of this gesture. The
      // normal pointerup path marks itself ending before releasing its lock.
      if (lostOwnedLock && scrub.active && !scrub.ending) {
        endNumericScrub({ type: 'pointercancel', pointerId: scrub.pointerId });
        return;
      }
    }
    // The browser may grant a short drag's request after pointerup or blur.
    // Retire that late lock unless a current scrub owns the same target. Never
    // release a different tool's lock or interrupt a newer active scrub.
    if (target && pointerLockTargets.has(target) && (!scrub?.active || scrub.target !== target)) {
      try {
        documentRef.exitPointerLock?.();
      } catch (_) {
      }
    }
  }

  function beginNumericScrub(target, event) {
    if (!target || !target.classList.contains('is-scrubbable')) {
      return;
    }
    const datasetValue = Number.parseFloat(target.dataset.designCurrentValue || '');
    const raw = target.querySelector('strong')?.textContent || '0';
    const cornerValues = target.dataset.designProperty === 'cornerRadius'
      ? String(target.dataset.designMixedCornerRadii || '').split(',').map((value) => value.trim())
      : [];
    const initialCornerRadii = cornerValues.length === 4 && cornerValues.every((value) => value && Number.isFinite(Number(value)))
      ? cornerValues.map(Number)
      : null;
    const initialValue = initialCornerRadii ? 0 : Number.isFinite(datasetValue)
      ? datasetValue
      : (Number.parseFloat(String(raw).replace(/[^0-9+-.]/g, '')) || 0);
    state.numericScrub = {
      pointerId: event.pointerId,
      target,
      captureTarget: target,
      startX: event.clientX,
      cursorX: event.clientX,
      cursorY: event.clientY,
      accumulatedDelta: 0,
      weightedDelta: 0,
      initialValue,
      // Live Appearance presentation updates the DOM on every sample. Keep
      // this gesture's four starting values independent of those live values.
      initialCornerRadii,
      step: Number(target.dataset.designStep || 1),
      active: false,
      frameId: 0,
      pendingEvent: null,
      pointerLockRequested: false,
      pointerLockActive: false,
      pointerLockPending: false,
      scrubCursor: null,
      speedToast: null,
      speedMultiplier: 1,
      interactionId: String(createNumericScrubInteractionId(target, event) || '').trim(),
      presentationStarted: false,
    };
    setPointerCaptureSafe(target, event.pointerId);
    if (target.dataset.designAction === 'appearance-opacity') {
      prepareAppearanceOpacityPreview(clamp(initialValue / 100, 0, 1));
    }
  }

  function numericScrubPresentationOptions(scrub, options = {}) {
    if (!scrub?.interactionId) {
      return options;
    }
    const phase = scrub.presentationStarted ? 'update' : 'start';
    scrub.presentationStarted = true;
    return {
      ...options,
      interactionId: scrub.interactionId,
      phase,
    };
  }

  function numericScrubCursorMarkup() {
    return `
      <svg width="46" height="15" viewBox="0 0 46 15" class="design-scrub-cursor-svg" aria-hidden="true" focusable="false">
        <g transform="translate(2 3)">
          <path class="design-scrub-cursor-background" stroke-width="2" fill-rule="evenodd" d="M 15 4.5L 15 2L 11.5 5.5L 15 9L 15 6.5L 31 6.5L 31 9L 34.5 5.5L 31 2L 31 4.5Z"></path>
          <path class="design-scrub-cursor-foreground" fill-rule="evenodd" d="M 15 4.5L 15 2L 11.5 5.5L 15 9L 15 6.5L 31 6.5L 31 9L 34.5 5.5L 31 2L 31 4.5Z"></path>
        </g>
      </svg>
    `;
  }

  function ensureNumericScrubCursor(scrub) {
    if (!scrub) {
      return null;
    }
    if (!scrub.scrubCursor) {
      const cursor = documentRef.createElement('div');
      cursor.className = 'design-scrub-cursor';
      cursor.innerHTML = numericScrubCursorMarkup();
      documentRef.body.appendChild(cursor);
      scrub.scrubCursor = cursor;
    }
    return scrub.scrubCursor;
  }

  function updateNumericScrubCursor(scrub, event = null) {
    if (!scrub?.active) {
      return;
    }
    if (Number.isFinite(Number(event?.movementX)) && documentRef.pointerLockElement === scrub.target) {
      scrub.cursorX += Number(event.movementX) || 0;
    } else if (Number.isFinite(Number(event?.clientX))) {
      scrub.cursorX = Number(event.clientX);
    }
    if (Number.isFinite(Number(event?.clientY))) {
      scrub.cursorY = Number(event.clientY);
    }
    const margin = 8;
    const maxX = Math.max((windowRef.innerWidth || 0) - margin, margin);
    const maxY = Math.max((windowRef.innerHeight || 0) - margin, margin);
    if (scrub.cursorX > maxX) {
      scrub.cursorX = margin + ((scrub.cursorX - maxX) % Math.max(maxX - margin, 1));
    } else if (scrub.cursorX < margin) {
      scrub.cursorX = maxX - ((margin - scrub.cursorX) % Math.max(maxX - margin, 1));
    }
    scrub.cursorY = clamp(scrub.cursorY, margin, maxY);
    const cursor = ensureNumericScrubCursor(scrub);
    if (cursor) {
      cursor.style.transform = `translate3d(${Math.round(scrub.cursorX)}px, ${Math.round(scrub.cursorY - 8)}px, 0)`;
    }
  }

  function removeNumericScrubCursor(scrub) {
    scrub?.scrubCursor?.remove?.();
    if (scrub) {
      scrub.scrubCursor = null;
    }
  }

  function ensureNumericScrubSpeedToast(scrub) {
    if (!scrub) {
      return null;
    }
    if (!scrub.speedToast) {
      const toast = documentRef.createElement('div');
      toast.className = 'design-scrub-speed-toast';
      toast.setAttribute('aria-hidden', 'true');
      documentRef.body.appendChild(toast);
      scrub.speedToast = toast;
    }
    return scrub.speedToast;
  }

  function updateNumericScrubSpeedToast(scrub, speedMultiplier) {
    if (!scrub?.active) {
      return;
    }
    const nextMultiplier = Number.isFinite(Number(speedMultiplier)) && Number(speedMultiplier) > 0
      ? Number(speedMultiplier)
      : 1;
    scrub.speedMultiplier = nextMultiplier;
    const toast = ensureNumericScrubSpeedToast(scrub);
    if (toast) {
      toast.dataset.scrubSpeedMultiplier = String(nextMultiplier);
      toast.textContent = `Scrubbing at ${nextMultiplier}x`;
    }
  }

  function removeNumericScrubSpeedToast(scrub) {
    scrub?.speedToast?.remove?.();
    if (scrub) {
      scrub.speedToast = null;
    }
  }

  function requestNumericScrubPointerLock(scrub) {
    if (numericScrubUsesFixedSpeed(scrub?.target?.closest?.('.design-field') || scrub?.target)) {
      return;
    }
    if (
      !scrub ||
      scrub.pointerLockRequested ||
      typeof scrub.target?.requestPointerLock !== 'function'
    ) {
      return;
    }
    scrub.pointerLockRequested = true;
    scrub.pointerLockPending = true;
    pointerLockTargets.add(scrub.target);
    windowRef.setTimeout(() => {
      if (state.numericScrub === scrub && documentRef.pointerLockElement !== scrub.target) {
        scrub.pointerLockPending = false;
      }
    }, 180);
    try {
      const lockResult = scrub.target.requestPointerLock();
      lockResult?.then?.(syncNumericScrubPointerLock, () => {
        if (state.numericScrub === scrub) {
          scrub.pointerLockPending = false;
        }
      });
    } catch (_) {
      if (state.numericScrub === scrub) {
        scrub.pointerLockPending = false;
      }
    }
  }

  function updateNumericScrub(event) {
    if (!state.numericScrub || state.numericScrub.pointerId !== event.pointerId) {
      return;
    }
    const scrub = state.numericScrub;
    const previousDelta = Number(scrub.accumulatedDelta) || 0;
    const lockActive = documentRef.pointerLockElement === scrub.target;
    let movementDelta = 0;
    if (lockActive) {
      movementDelta = Number(event.movementX) || 0;
      scrub.accumulatedDelta = previousDelta + movementDelta;
    } else {
      const nextDelta = event.clientX - scrub.startX;
      movementDelta = nextDelta - previousDelta;
      scrub.accumulatedDelta = nextDelta;
    }
    const delta = scrub.accumulatedDelta;
    const fixedSpeedScrub = numericScrubUsesFixedSpeed(scrub.target?.closest?.('.design-field') || scrub.target);
    const speedMultiplier = fixedSpeedScrub ? 1 : numericScrubSpeedMultiplier(movementDelta);
    scrub.weightedDelta = (Number(scrub.weightedDelta) || 0) + (movementDelta * speedMultiplier);
    if (!scrub.active && Math.abs(delta) < 3) {
      return;
    }
    if (!scrub.active) {
      scrub.active = true;
      scrub.target.classList.add('is-active');
      updateNumericScrubCursor(scrub, event);
      if (!fixedSpeedScrub) {
        updateNumericScrubSpeedToast(scrub, speedMultiplier);
      }
      requestNumericScrubPointerLock(scrub);
      commitNumericScrubValue(
        scrub.target,
        numericScrubValueFromDelta(scrub, event, scrub.weightedDelta),
        numericScrubPresentationOptions(scrub),
      );
      event.preventDefault();
      return;
    }
    updateNumericScrubCursor(scrub, event);
    if (!fixedSpeedScrub) {
      updateNumericScrubSpeedToast(scrub, speedMultiplier);
    }
    if (designInlineFieldLiveCommitsMutation(scrub.target?.closest?.('.design-field') || scrub.target)) {
      scrub.pendingEvent = null;
      const nextValue = numericScrubValueFromDelta(scrub, event, scrub.weightedDelta);
      commitNumericScrubValue(scrub.target, nextValue, {
        ...numericScrubPresentationOptions(scrub),
        interactive: true,
        scheduleRefresh: false,
      });
      event.preventDefault();
      return;
    }
    scrub.pendingEvent = event;
    if (!scrub.frameId) {
      const scrubState = scrub;
      scrub.frameId = windowRef.requestAnimationFrame(() => {
        scrubState.frameId = 0;
        if (state.numericScrub !== scrubState || !scrubState.pendingEvent) {
          return;
        }
        const pending = scrubState.pendingEvent;
        scrubState.pendingEvent = null;
        const frameDelta = scrubState.weightedDelta;
        const nextValue = numericScrubValueFromDelta(scrubState, pending, frameDelta);
        commitNumericScrubValue(
          scrubState.target,
          nextValue,
          numericScrubPresentationOptions(scrubState),
        );
      });
    }
    event.preventDefault();
  }

  function endNumericScrub(event) {
    if (!state.numericScrub || state.numericScrub.ending || (event && state.numericScrub.pointerId !== event.pointerId)) {
      return;
    }
    const scrub = state.numericScrub;
    scrub.ending = true;
    const livePositionCommit = !!(
      state.inspectorMutationPreview?.kind === 'position' &&
      scrub.target &&
      numericScrubUsesFixedSpeed(scrub.target.closest?.('.design-field') || scrub.target)
    );
    const markLivePositionPreviewSettling = () => {
      if (livePositionCommit && state.documentNodePreview) {
        state.documentNodePreview = {
          ...state.documentNodePreview,
          settling: true,
          startedAt: state.documentNodePreview.startedAt || nowProvider(),
        };
      }
    };
    markLivePositionPreviewSettling();
    if (state.numericScrub.frameId) {
      windowRef.cancelAnimationFrame(state.numericScrub.frameId);
      state.numericScrub.frameId = 0;
    }
    if (state.numericScrub.pendingEvent) {
      const pending = state.numericScrub.pendingEvent;
      state.numericScrub.pendingEvent = null;
      const frameDelta = state.numericScrub.weightedDelta;
      const nextValue = numericScrubValueFromDelta(state.numericScrub, pending, frameDelta);
      commitNumericScrubValue(
        state.numericScrub.target,
        nextValue,
        numericScrubPresentationOptions(state.numericScrub),
      );
      markLivePositionPreviewSettling();
    }
    if (scrub.active) {
      // Width/height scrubs can use the same source-excluding preview as
      // position edits. The release owner must see the complete committed
      // branch even when this field is not classified as a position input.
      // The preparation helper guards non-position/non-excluding previews.
      prepareInspectorMutationCommittedRaster();
    }
    if (state.numericScrub.active) {
      state.numericScrub.target?.classList.remove('is-active');
      state.suppressInlineFieldClick = true;
      windowRef.setTimeout(() => {
        state.suppressInlineFieldClick = false;
      }, 0);
    }
    removeNumericScrubCursor(state.numericScrub);
    removeNumericScrubSpeedToast(state.numericScrub);
    if (state.numericScrub.target?.dataset.designAction === 'paint-opacity') {
      clearPaintMutationRefresh();
      schedulePaintMutationRefresh({
        preserveCurrentCanvasOnPendingRaster: true,
      });
    } else if (state.numericScrub.target?.dataset.designAction === 'appearance-opacity') {
      clearPaintMutationRefresh();
      scheduleLiveInlineMutationRefresh();
    } else if (state.numericScrub.active) {
      clearPaintMutationRefresh();
      scheduleInspectorMutationRefresh({
        preserveSceneDocumentRaster: true,
        preservePendingSceneDocumentRaster: true,
        preserveCurrentCanvasOnPendingRaster: true,
        skipSidebarPanel: true,
        skipInspector: true,
        derivedCachesAlreadyInvalidated: true,
      });
      if (state.inspectorMutationPreview) {
        state.inspectorMutationPreviewReleaseFrames = 0;
        scheduleInspectorMutationPreviewRelease();
      }
    }
    if (event?.pointerId) {
      releasePointerCaptureSafe(state.numericScrub.captureTarget || state.numericScrub.target || el.inspectorBody, event.pointerId);
    }
    if (livePositionCommit) {
      scheduleInspectorMutationPreviewRelease();
    }
    if (documentRef.pointerLockElement === state.numericScrub.target && typeof documentRef.exitPointerLock === 'function') {
      try {
        documentRef.exitPointerLock();
      } catch (_) {
      }
    }
    if (state.numericScrub.active) {
      finishNumericScrubInteraction(
        state.numericScrub,
        event?.type === 'pointercancel' ? 'cancel' : 'commit',
      );
    }
    state.numericScrub = null;
    refreshLocalInspectorAfterLiveMutation();
  }

  function handleNumericScrubKeydown(event) {
    if (event?.key !== 'Escape' || !state.numericScrub) return false;
    event.preventDefault();
    event.stopImmediatePropagation();
    endNumericScrub({ type: 'pointercancel', pointerId: state.numericScrub.pointerId });
    return true;
  }

  return {
    beginNumericScrub,
    numericScrubCursorMarkup,
    ensureNumericScrubCursor,
    updateNumericScrubCursor,
    removeNumericScrubCursor,
    ensureNumericScrubSpeedToast,
    updateNumericScrubSpeedToast,
    removeNumericScrubSpeedToast,
    requestNumericScrubPointerLock,
    syncNumericScrubPointerLock,
    updateNumericScrub,
    endNumericScrub,
    handleNumericScrubKeydown,
  };
}
