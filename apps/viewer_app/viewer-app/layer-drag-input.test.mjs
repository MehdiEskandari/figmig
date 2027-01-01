import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import { canvasNodeAlwaysSnapsToPixelGrid, firstSnapGuideAtOrAfter, snapGuideIndex, snapMoveDeltaToPixelGrid } from './canvas-snapping-utils.js';
import { createLayerDragInput, dragPointerPosition, transformPointerSample, transformReleaseNeedsUpdate } from './canvas-transform-gesture-utils.js';

const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const sample = (clientX, options = {}) => ({
  type: 'pointermove', pointerId: 1, pointerType: 'mouse', buttons: 1,
  clientX, clientY: 100, altKey: false, ctrlKey: false, shiftKey: false, metaKey: false,
  ...options,
});

function harness() {
  const snapshot = { id: 'a', x: 42, y: 16 };
  const layer = { ...snapshot };
  const drag = {
    pointerId: 1, objectId: 'a', rootIds: ['a'], active: false,
    startX: 100, startY: 100, startClientX: 100, startClientY: 100,
    snapshot, snapshotById: new Map([['a', snapshot]]),
    snapOriginRect: { ...snapshot, width: 10, height: 10 },
    snapCandidates: [],
  };
  const state = { localDrag: drag, snapToPixelGrid: false, viewport: { scale: 1, panX: 0, panY: 0 } };
  const frames = new Map(), writes = [], lifecycle = [];
  const stage = { isConnected: true };
  const noop = () => {};
  const deps = {
    state, dragPointerPosition, transformPointerSample, transformReleaseNeedsUpdate,
    canvasNodeAlwaysSnapsToPixelGrid, firstSnapGuideAtOrAfter, snapGuideIndex, snapMoveDeltaToPixelGrid,
    normalizedInteractionRect: r => r && ({ ...r, w: r.width, h: r.height }),
    canvasMathHost: () => null,
    setAndSyncSmartGuides: guides => { state.guides = guides; },
    clearAndSyncSmartGuides: () => { state.guides = []; },
    updateNodeDrag(event) { state.nodeDrag.active = true; writes.push(event); },
    CONST: { MOVE_MARQUEE_DRAG_THRESHOLD_PX: 4, SMART_GUIDE_SNAP_THRESHOLD_PX: 4 },
    scenePointFromClient: (worldX, worldY) => ({ worldX, worldY }),
    localObjectForId: () => layer,
    moveLocalObject: (item, dx, dy) => ({ ...item, x: item.x + dx, y: item.y + dy }),
    documentRecordsEquivalent: (a, b) => a.x === b.x && a.y === b.y,
    syncLocalObjectBranchRecordsFast(entries) {
      Object.assign(layer, entries[0].object);
      writes.push([layer.x, layer.y]);
      return { surfaceResults: { canvas: true } };
    },
    pushLocalMutationHistorySnapshot: () => lifecycle.push('history'),
    publishImmediateLocalObjectPresentation: (_id, _obj, options) => lifecycle.push(options.phase),
    persistLocalScene: () => lifecycle.push('save'),
    restoreLocalHistoryCursor: () => lifecycle.push('rollback'),
    scheduleLocalScenePaintPreviewRelease: noop, renderQuickToolbar: noop, renderCanvas: noop,
    cloneLocalObject: item => ({ ...item }),
  };
  const methods = ['updatePrimaryPointerInteraction', 'constrainMoveDeltaWithEvent',
    'roundMetric', 'normalizedSnapRect', 'snapMoveDeltaForRect', 'translateWorldRect',
    'smartGuideSnapThresholdWorld', 'bestSnapForAxis', 'snapRectPoints', 'snapCandidateGuides',
    'updateLocalDrag', 'finishLocalDrag', 'localDragBranchChanged', 'cancelLocalDrag'];
  const api = Function(...Object.keys(deps), methods.map(name => viewerFunctionSource(source, name)).join('\n')
    + '\nreturn {updatePrimaryPointerInteraction, finishLocalDrag, cancelLocalDrag};')(...Object.values(deps));
  function finish(event) { input.release(event.pointerId); api.finishLocalDrag(event); }
  function cancel(event) { input.release(event?.pointerId); api.cancelLocalDrag(event); }
  const input = createLayerDragInput({
    state, stage, update: api.updatePrimaryPointerInteraction, finish, cancel,
    autoPan(event) {
      if (!state.interactionEdgeAutoPan) return null;
      state.interactionEdgeAutoPan = event;
      return true;
    },
    capture: () => lifecycle.push('capture'),
    releaseCapture: () => lifecycle.push('release'),
    frames: {
      requestAnimationFrame(fn) { frames.set(0, fn); return 0; },
      cancelAnimationFrame(id) { frames.delete(id); },
    },
  });
  const flush = () => { const callback = frames.get(0); frames.clear(); callback?.(); };
  const up = (x, options) => finish(sample(x, { type: 'pointerup', buttons: 0, ...options }));
  return { ...input, state, stage, drag, layer, writes, frames, lifecycle, flush, up, cancel };
}

test('local moves use the same guides as document layers and clear on cancel or Control release', () => {
  for (const cancel of [true, false]) {
    const t = harness();
    t.drag.snapCandidates = [{ id: 'target', rect: { x: 60, y: 120, width: 40, height: 18 } }];
    t.move(sample(106));
    assert.deepEqual(t.writes, [[50, 16]]);
    assert.deepEqual(t.state.guides, [{ axis: 'x', value: 60, start: 16, end: 138 }]);
    if (cancel) t.cancel();
    else t.up(106, { ctrlKey: true });
    assert.equal(t.layer.x, cancel ? 42 : 48);
    assert.deepEqual(t.state.guides, []);
  }
});

test('press projection is stable at fractional zoom and reprojects after edge auto-pan', () => {
  const t = harness();
  t.state.viewport.scale = 0.47;
  t.drag.pressCamera = { ...t.state.viewport };
  t.move(sample(109.4));
  assert.equal(t.layer.x, 62);
  t.state.viewport.panX = 12;
  t.up(123.25);
  assert.equal(t.layer.x, 65.25);
});

test('first movement activates immediately, high-rate motion publishes the last sample before paint', () => {
  const t = harness();
  t.move(sample(102));
  assert.deepEqual(t.lifecycle, []);
  t.move(sample(104));
  assert.deepEqual(t.writes, [[46, 16]]);
  for (let x = 105; x < 135; x++) t.move(sample(x));
  t.move(sample(140.25, { clientY: 110, shiftKey: true }));
  assert.equal(t.frames.size, 1);
  t.flush();
  assert.deepEqual(t.writes, [[46, 16], [82.25, 16]]);
  t.up(140.25, { clientY: 110 });
  assert.deepEqual(t.writes.at(-1), [82.25, 26]);
  assert.deepEqual(t.lifecycle, ['history', 'capture', 'release', 'commit', 'save']);
});

test('quick release without a move, or ahead of queued work, commits the exact release once', () => {
  for (const queued of [false, true]) {
    const t = harness();
    if (queued) { t.move(sample(105)); t.move(sample(130)); }
    t.up(114.75);
    assert.equal(t.frames.size, 0);
    t.flush();
    assert.equal(t.layer.x, 56.75);
    assert.equal(t.lifecycle.filter(x => x === 'save').length, 1);
  }
});

test('a missed mouse release uses the last pressed point and ignores the new hover', () => {
  const t = harness();
  t.move(sample(105));
  t.move(sample(130));
  t.move(sample(800, { buttons: 0 }));
  t.flush();
  assert.equal(t.layer.x, 72);
  assert.equal(t.state.localDrag, null);
  assert.equal(t.lifecycle.at(-1), 'save');
});

test('Escape, pointer cancellation and loss of capture drop queued work and restore the original', () => {
  for (const stop of [
    t => t.cancel(),
    t => t.cancel(sample(114, { type: 'pointercancel' })),
    t => t.lostCapture({ pointerId: 1, target: t.stage }),
    t => { t.stage.isConnected = false; t.flush(); },
  ]) {
    const t = harness();
    t.move(sample(105));
    t.move(sample(135));
    t.lostCapture({ pointerId: 1, target: {} });
    t.lostCapture({ pointerId: 2, target: t.stage });
    assert.equal(t.frames.size, 1);
    stop(t);
    t.flush();
    assert.equal(t.layer.x, 42);
    assert.equal(t.state.localDrag, null);
    assert.deepEqual(t.lifecycle, ['history', 'capture', 'release', 'rollback']);
  }
});

test('auto-pan owns its frame, unrelated pointers and pen hover never synthesize mouse release', () => {
  const t = harness();
  t.move(sample(105));
  t.state.interactionEdgeAutoPan = {};
  t.move(sample(116, { pointerType: 'pen', buttons: 0, shiftKey: true }));
  t.move(sample(900, { pointerId: 2, buttons: 0 }));
  assert.equal(t.frames.size, 0);
  assert.equal(t.state.interactionEdgeAutoPan.clientX, 116);
  assert.equal(t.state.interactionEdgeAutoPan.shiftKey, true);
  assert.equal(t.state.localDrag, t.drag);
});

test('a document drag cannot replay a queued local preview even when the mouse pointer ID is reused', () => {
  const t = harness();
  t.move(sample(104));
  t.move(sample(800));
  const staleFrame = t.frames.get(0);
  t.cancel();
  t.state.nodeDrag = { pointerId: 1, startX: 100, startY: 100, startClientX: 100, startClientY: 100 };
  t.move(sample(110));
  t.move(sample(116, { altKey: false }));
  t.move(sample(129, { clientY: 110, shiftKey: true, ctrlKey: true, altKey: true }));
  staleFrame();
  t.flush();
  const [first, last] = t.writes.slice(-2);
  assert.equal(first.clientX, 110);
  assert.deepEqual(last, { pointerId: 1, clientX: 129, clientY: 110,
    shiftKey: true, ctrlKey: true, altKey: true, metaKey: false });
  t.release();
});

test('pan flushes the last camera sample on release without rebuilding the document', () => {
  for (const type of ['pointerup', 'pointercancel']) {
    const calls = [];
    const state = { dragging: { pointerId: 1 } };
    const env = {
      state, stopInteractionEdgeAutoPan() {},
      viewportPanQueue: { flush: () => calls.push('flush') },
      moveViewportPan: e => calls.push(e.clientX),
      el: { viewport: { classList: { remove: value => calls.push(value) } } },
      renderCanvas: () => assert.fail('camera changes already schedule the settled raster'),
      cancelMoveMarquee() {}, finishMoveMarquee() {},
    };
    const endDrag = Function(...Object.keys(env), 'return (' + viewerFunctionSource(source, 'endDrag') + ')')(...Object.values(env));
    endDrag(sample(72, { type, pointerId: 2 }));
    assert.ok(state.dragging);
    assert.deepEqual(calls, []);
    endDrag(sample(81, { type }));
    assert.equal(state.dragging, null);
    assert.deepEqual(calls, type === 'pointerup' ? [81, 'flush', 'is-dragging'] : ['flush', 'is-dragging']);
  }
});
