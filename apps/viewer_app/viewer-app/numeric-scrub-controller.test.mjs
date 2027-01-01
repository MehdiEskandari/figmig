import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

import { createNumericScrubController } from './numeric-scrub-controller.js';
import { createInstalledAppearanceHarness } from './inspector-appearance-native-test-support.mjs';

function createClassList(initial = []) {
  const values = new Set(initial);
  return {
    add(value) {
      values.add(value);
    },
    remove(value) {
      values.delete(value);
    },
    contains(value) {
      return values.has(value);
    },
  };
}

function createElement() {
  return {
    className: '',
    classList: createClassList(),
    dataset: {},
    style: {},
    attrs: {},
    innerHTML: '',
    textContent: '',
    removed: false,
    setAttribute(name, value) {
      this.attrs[name] = value;
    },
    remove() {
      this.removed = true;
    },
  };
}

function createTarget(overrides = {}) {
  const target = {
    classList: createClassList(['is-scrubbable']),
    dataset: {
      designCurrentValue: '50',
      designStep: '2',
      designAction: '',
    },
    pointerLockRequests: 0,
    querySelector(selector) {
      return selector === 'strong' ? { textContent: '50' } : null;
    },
    closest() {
      return this;
    },
    requestPointerLock() {
      this.pointerLockRequests += 1;
    },
    ...overrides,
  };
  return target;
}

function createHarness(options = {}) {
  const appended = [];
  const rafCallbacks = new Map();
  const timers = [];
  const documentRef = {
    pointerLockElement: null,
    exitPointerLockCalls: 0,
    body: {
      appendChild(element) {
        appended.push(element);
      },
    },
    createElement,
    exitPointerLock() {
      this.exitPointerLockCalls += 1;
      this.pointerLockElement = null;
    },
  };
  const windowRef = {
    innerWidth: 100,
    innerHeight: 80,
    nextRafId: 1,
    requestAnimationFrame(callback) {
      const id = this.nextRafId;
      this.nextRafId += 1;
      rafCallbacks.set(id, callback);
      return id;
    },
    cancelAnimationFrame(id) {
      rafCallbacks.delete(id);
    },
    setTimeout(callback, delay) {
      timers.push({ callback, delay });
      return timers.length;
    },
  };
  const state = {
    numericScrub: null,
    suppressInlineFieldClick: false,
    inspectorMutationPreview: null,
    documentNodePreview: null,
  };
  const calls = {
    captures: [],
    releases: [],
    commits: [],
    clearPaint: 0,
    paintRefresh: [],
    liveInlineRefresh: 0,
    inspectorRefresh: [],
    previewRelease: 0,
    committedRasterPreparations: 0,
    createdInteractionIds: [],
    finishedInteractions: [],
    localInspectorRefresh: 0,
  };
  const controller = createNumericScrubController({
    state,
    el: { inspectorBody: { id: 'inspector-body' } },
    documentRef,
    windowRef,
    clamp: (value, min, max) => Math.max(min, Math.min(max, value)),
    numericScrubSpeedMultiplier: options.numericScrubSpeedMultiplier || (() => 1),
    numericScrubValueFromDelta: (scrub, _event, delta) => scrub.initialValue + (delta * scrub.step),
    setPointerCaptureSafe: (target, pointerId) => calls.captures.push({ target, pointerId }),
    releasePointerCaptureSafe: (target, pointerId) => calls.releases.push({ target, pointerId }),
    numericScrubUsesFixedSpeed: options.livePosition || (() => false),
    designInlineFieldLiveCommitsMutation: options.liveMutation || (() => false),
    commitNumericScrubValue: (...args) => {
      calls.commits.push(args);
      options.onCommit?.(state, ...args);
    },
    clearPaintMutationRefresh: () => {
      calls.clearPaint += 1;
    },
    schedulePaintMutationRefresh: (options) => calls.paintRefresh.push(options),
    scheduleLiveInlineMutationRefresh: () => {
      calls.liveInlineRefresh += 1;
    },
    scheduleInspectorMutationRefresh: (refreshOptions) => {
      calls.inspectorRefresh.push(refreshOptions);
      options.onInspectorRefresh?.(state);
    },
    scheduleInspectorMutationPreviewRelease: () => {
      calls.previewRelease += 1;
    },
    prepareInspectorMutationCommittedRaster: () => {
      calls.committedRasterPreparations += 1;
      return options.prepareCommittedRaster ? options.prepareCommittedRaster(state) : true;
    },
    createNumericScrubInteractionId: (target, event) => {
      const interactionId = `inspector-scrub:${event.pointerId}`;
      calls.createdInteractionIds.push({ target, pointerId: event.pointerId, interactionId });
      return interactionId;
    },
    finishNumericScrubInteraction: (scrub, phase) => {
      calls.finishedInteractions.push({ scrub, phase });
    },
    refreshLocalInspectorAfterLiveMutation: () => {
      calls.localInspectorRefresh += 1;
    },
    nowProvider: () => 1234,
  });
  return {
    appended,
    calls,
    controller,
    documentRef,
    rafCallbacks,
    state,
    timers,
    windowRef,
  };
}

test('beginNumericScrub captures a retained paint target without an Appearance preview owner', () => {
  const harness = createHarness();
  const target = createTarget({
    dataset: {
      designCurrentValue: '75',
      designStep: '0.5',
      designAction: 'paint-opacity',
    },
  });

  harness.controller.beginNumericScrub(target, { pointerId: 7, clientX: 20, clientY: 30 });

  assert.equal(harness.state.numericScrub.initialValue, 75);
  assert.equal(harness.state.numericScrub.step, 0.5);
  assert.equal(harness.state.numericScrub.active, false);
  assert.equal(harness.state.numericScrub.interactionId, 'inspector-scrub:7');
  assert.equal(harness.state.numericScrub.presentationStarted, false);
  assert.deepEqual(harness.calls.captures, [{ target, pointerId: 7 }]);
  assert.equal(Object.hasOwn(harness.state.numericScrub, 'initialCornerRadii'), false);
  assert.deepEqual(harness.calls.commits, [], 'pointerdown captures but does not mutate paint');
});

test('Appearance opacity preparation belongs to the installed native transaction', () => {
  const h = createInstalledAppearanceHarness(), op = h.operation();
  const original = structuredClone(h.documents.get('shape'));
  const token = h.owner.begin('opacity', 'scrub', op);
  assert.ok(token);
  assert.equal(h.owner.preview(token, { kind: 'value', value: 75 }, op), true);
  assert.equal(h.state.inspectorMutationPreview.appearanceProperty, 'opacity');
  assert.ok(h.events.some(event => event[0] === 'opacity-cache' && event[1] === 'shape'));
  assert.ok(h.events.some(event => event[0] === 'opacity-render'));
  assert.deepEqual(h.documents.get('shape'), { ...original, opacity: 0.75 });
  assert.equal(h.owner.finish(token, 'cancel', op), true);
  assert.deepEqual(h.documents.get('shape'), original);
  assert.equal(h.localHistory.undo.length, 0);
});

test('Appearance corner deltas retain the captured tuple through repeated native previews and the next gesture', () => {
  const h = createInstalledAppearanceHarness();
  const original = { ...h.documents.get('shape'), cornerRadius: undefined,
    cornerRadii: { topLeft: 20, topRight: 0, bottomRight: 0, bottomLeft: 0 } };
  h.documents.set('shape', original);
  const op = h.operation(), token = h.owner.begin('cornerRadius', 'scrub', op);
  assert.ok(token);
  assert.equal(h.owner.preview(token, { kind: 'delta', value: 4 }, op), true);
  assert.deepEqual(h.documents.get('shape').cornerRadii,
    { topLeft: 24, topRight: 4, bottomRight: 4, bottomLeft: 4 });
  assert.equal(h.owner.preview(token, { kind: 'delta', value: 8 }, op), true);
  const committed = { ...original,
    cornerRadii: { topLeft: 28, topRight: 8, bottomRight: 8, bottomLeft: 8 } };
  assert.deepEqual(h.documents.get('shape'), committed, 'second preview uses the original, not the first preview');
  assert.equal(h.owner.finish(token, 'commit', op), true);
  assert.equal(h.localHistory.undo.length, 1);
  assert.deepEqual(h.localHistory.undo[0].changes[0].before, original);
  assert.deepEqual(h.localHistory.undo[0].changes[0].after, committed);
  const nextOp = h.operation(), next = h.owner.begin('cornerRadius', 'scrub', nextOp);
  assert.equal(h.owner.preview(next, { kind: 'delta', value: 1 }, nextOp), true);
  assert.deepEqual(h.documents.get('shape').cornerRadii,
    { topLeft: 29, topRight: 9, bottomRight: 9, bottomLeft: 9 });
  h.owner.finish(next, 'cancel', nextOp);
  assert.deepEqual(h.documents.get('shape'), committed);
  assert.equal(h.localHistory.undo.length, 1);
});

test('generic scrubs keep scalar seeds and do not interpret obsolete corner DOM metadata', () => {
  for (const value of ['20,0,0,0', '', '1,2,3', '1,2,3,', '1,2,3,Infinity', '1,2,3,4,5']) {
    const harness = createHarness();
    const target = createTarget({ dataset: { designProperty: 'strokeWeight', designMixedCornerRadii: value, designCurrentValue: '7.25' } });
    harness.controller.beginNumericScrub(target, { pointerId: 7, clientX: 20, clientY: 30 });
    assert.equal(Object.hasOwn(harness.state.numericScrub, 'initialCornerRadii'), false, value);
    assert.equal(harness.state.numericScrub.initialValue, 7.25, value);
  }
});

test('updateNumericScrub respects the drag threshold and batches later commits by frame', () => {
  const harness = createHarness();
  const target = createTarget();
  harness.controller.beginNumericScrub(target, { pointerId: 3, clientX: 10, clientY: 20 });

  let prevented = 0;
  harness.controller.updateNumericScrub({
    pointerId: 3,
    clientX: 12,
    clientY: 20,
    movementX: 2,
    preventDefault() {
      prevented += 1;
    },
  });
  assert.equal(harness.state.numericScrub.active, false);
  assert.equal(harness.calls.commits.length, 0);

  harness.controller.updateNumericScrub({
    pointerId: 3,
    clientX: 14,
    clientY: 24,
    movementX: 2,
    preventDefault() {
      prevented += 1;
    },
  });
  assert.equal(harness.state.numericScrub.active, true);
  assert.equal(target.classList.contains('is-active'), true);
  assert.equal(harness.calls.commits.length, 1);
  assert.equal(harness.calls.commits[0][1], 58);
  assert.deepEqual(harness.calls.commits[0][2], {
    interactionId: 'inspector-scrub:3',
    phase: 'start',
  });
  assert.equal(harness.appended.length, 2);
  assert.equal(target.pointerLockRequests, 1);

  harness.controller.updateNumericScrub({
    pointerId: 3,
    clientX: 16,
    clientY: 25,
    movementX: 2,
    preventDefault() {
      prevented += 1;
    },
  });
  assert.equal(harness.rafCallbacks.size, 1);
  const callback = harness.rafCallbacks.values().next().value;
  callback();
  assert.equal(harness.calls.commits.length, 2);
  assert.equal(harness.calls.commits[1][1], 62);
  assert.deepEqual(harness.calls.commits[1][2], {
    interactionId: 'inspector-scrub:3',
    phase: 'update',
  });
  assert.equal(prevented, 2);
});

test('position scrubs use raw pointer distance without acceleration feedback', () => {
  const harness = createHarness({
    numericScrubSpeedMultiplier: () => 4,
    livePosition: () => true,
    liveMutation: () => true,
  });
  const target = createTarget({
    dataset: {
      designCurrentValue: '50',
      designStep: '1',
      designProperty: 'y',
    },
  });
  harness.controller.beginNumericScrub(target, { pointerId: 4, clientX: 10, clientY: 20 });

  harness.controller.updateNumericScrub({
    pointerId: 4,
    clientX: 14,
    clientY: 20,
    movementX: 4,
    preventDefault() {},
  });
  harness.controller.updateNumericScrub({
    pointerId: 4,
    clientX: 18,
    clientY: 20,
    movementX: 4,
    preventDefault() {},
  });

  assert.deepEqual(harness.calls.commits.map((call) => call[1]), [54, 58]);
  assert.deepEqual(harness.calls.commits.map((call) => call[2]), [
    {
      interactionId: 'inspector-scrub:4',
      phase: 'start',
    },
    {
      interactionId: 'inspector-scrub:4',
      phase: 'update',
      interactive: true,
      scheduleRefresh: false,
    },
  ]);
  assert.equal(harness.state.numericScrub.speedToast, null);
  assert.equal(harness.appended.length, 1);
  assert.equal(target.pointerLockRequests, 0);
});

test('endNumericScrub cleans feedback, pointer state, and schedules paint refresh', () => {
  const harness = createHarness();
  const target = createTarget({
    dataset: {
      designCurrentValue: '40',
      designStep: '1',
      designAction: 'paint-opacity',
    },
  });
  harness.controller.beginNumericScrub(target, { pointerId: 9, clientX: 10, clientY: 20 });
  harness.controller.updateNumericScrub({
    pointerId: 9,
    clientX: 14,
    clientY: 20,
    movementX: 4,
    preventDefault() {},
  });
  const cursor = harness.state.numericScrub.scrubCursor;
  const toast = harness.state.numericScrub.speedToast;
  harness.documentRef.pointerLockElement = target;

  harness.controller.endNumericScrub({ pointerId: 9 });

  assert.equal(harness.state.numericScrub, null);
  assert.equal(target.classList.contains('is-active'), false);
  assert.equal(cursor.removed, true);
  assert.equal(toast.removed, true);
  assert.deepEqual(harness.calls.releases, [{ target, pointerId: 9 }]);
  assert.equal(harness.documentRef.exitPointerLockCalls, 1);
  assert.equal(harness.calls.finishedInteractions.length, 1);
  assert.equal(harness.calls.finishedInteractions[0].scrub.target, target);
  assert.equal(harness.calls.finishedInteractions[0].phase, 'commit');
  assert.equal(harness.calls.clearPaint, 1);
  assert.deepEqual(harness.calls.paintRefresh, [{ preserveCurrentCanvasOnPendingRaster: true }]);
  assert.equal(harness.calls.localInspectorRefresh, 1);
});

test('document numeric scrub completion preserves the already-invalidated cache contract', () => {
  const harness = createHarness({ livePosition: () => true });
  const target = createTarget({
    dataset: {
      designCurrentValue: '40',
      designStep: '1',
      designAction: '',
      designProperty: 'x',
    },
  });
  harness.controller.beginNumericScrub(target, { pointerId: 5, clientX: 10, clientY: 20 });
  harness.controller.updateNumericScrub({
    pointerId: 5,
    clientX: 15,
    clientY: 20,
    movementX: 5,
    preventDefault() {},
  });
  harness.state.inspectorMutationPreview = { kind: 'position' };
  harness.state.documentNodePreview = { excludeFromBase: true };

  harness.controller.endNumericScrub({ pointerId: 5 });

  assert.equal(harness.calls.inspectorRefresh.length, 1);
  assert.equal(harness.calls.inspectorRefresh[0].derivedCachesAlreadyInvalidated, true);
  assert.equal(harness.calls.committedRasterPreparations, 1);
});

test('a click below the scrub threshold does not invent a terminal interaction', () => {
  const harness = createHarness();
  const target = createTarget();
  harness.controller.beginNumericScrub(target, { pointerId: 12, clientX: 10, clientY: 20 });

  harness.controller.endNumericScrub({ pointerId: 12 });

  assert.deepEqual(harness.calls.finishedInteractions, []);
  assert.equal(harness.calls.committedRasterPreparations, 0);
});

test('width and height scrubs restore the source branch before scheduling their committed paint', () => {
  const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
  const start = source.indexOf('function prepareInspectorMutationCommittedRaster()');
  const end = source.indexOf('function scheduleLiveInlineMutationRefresh()', start);
  assert.ok(start >= 0 && end > start);
  for (const property of ['width', 'height']) {
    const scope = vm.createContext({
      renderDocumentMarkupCache: {}, renderSceneDocumentNodeMarkupCache: {}, embeddedSceneDocumentMarkupCache: {},
    });
    vm.runInContext(source.slice(start, end), scope);
    const values = [];
    const harness = createHarness({
      livePosition: () => false,
      liveMutation: () => false,
      onCommit(state, _target, value) {
        values.push(value);
        state.inspectorMutationPreview = { kind: 'position' };
        state.documentNodePreview = { nodeId: 'rectangle', excludeFromBase: true };
      },
      prepareCommittedRaster(state) {
        scope.state = state;
        return scope.prepareInspectorMutationCommittedRaster();
      },
      onInspectorRefresh(state) {
        assert.equal(state.documentNodePreview, null, `${property} must enter committed paint with its source included`);
        assert.equal(state.inspectorMutationPreview.kind, 'position', 'keep the visible preview until replacement paint is ready');
      },
    });
    const target = createTarget({dataset:{designProperty:property,designCurrentValue:'100',designStep:'1'}});
    harness.controller.beginNumericScrub(target, {pointerId:6,clientX:10,clientY:20});
    harness.controller.updateNumericScrub({pointerId:6,clientX:15,clientY:20,preventDefault(){}});
    harness.controller.updateNumericScrub({pointerId:6,clientX:28,clientY:20,preventDefault(){}});
    harness.controller.endNumericScrub({pointerId:6});
    assert.deepEqual(values, [105,118], 'flush the final queued size before preparing the complete source');
    assert.equal(harness.calls.committedRasterPreparations, 1);
    assert.equal(harness.calls.inspectorRefresh.length, 1);
    assert.equal(scope.renderDocumentMarkupCache, null);
    assert.equal(scope.renderSceneDocumentNodeMarkupCache, null);
    assert.equal(scope.embeddedSceneDocumentMarkupCache, null);
    assert.equal(harness.state.numericScrub, null);
  }
});

test('pointer cancellation terminates the stable scrub interaction and ignores later updates', () => {
  const harness = createHarness({
    liveMutation: () => true,
  });
  const target = createTarget({
    dataset: {
      designCurrentValue: '32',
      designStep: '1',
      designProperty: 'itemSpacing',
    },
  });
  harness.controller.beginNumericScrub(target, { pointerId: 14, clientX: 10, clientY: 20 });
  harness.controller.updateNumericScrub({
    pointerId: 14,
    clientX: 15,
    clientY: 20,
    movementX: 5,
    preventDefault() {},
  });

  harness.controller.endNumericScrub({ type: 'pointercancel', pointerId: 14 });
  harness.controller.updateNumericScrub({
    pointerId: 14,
    clientX: 20,
    clientY: 20,
    movementX: 5,
    preventDefault() {},
  });

  assert.equal(harness.calls.commits.length, 1);
  assert.equal(harness.calls.commits[0][2].interactionId, 'inspector-scrub:14');
  assert.equal(harness.calls.commits[0][2].phase, 'start');
  assert.equal(harness.calls.finishedInteractions.length, 1);
  assert.equal(harness.calls.finishedInteractions[0].scrub.interactionId, 'inspector-scrub:14');
  assert.equal(harness.calls.finishedInteractions[0].phase, 'cancel');
});

function startScrub(harness, target, pointerId = 9) {
  harness.controller.beginNumericScrub(target, { pointerId, clientX: 10, clientY: 20 });
  harness.controller.updateNumericScrub({ pointerId, clientX: 18, clientY: 20, preventDefault() {} });
}

test('Escape-owned pointer-lock loss cancels the active scrub instead of stranding its gesture', () => {
  const h = createHarness();
  const target = createTarget();
  startScrub(h, target);
  h.documentRef.pointerLockElement = target;
  h.controller.syncNumericScrubPointerLock();
  assert.equal(h.state.numericScrub.pointerLockActive, true);
  h.documentRef.pointerLockElement = null;
  h.controller.syncNumericScrubPointerLock();
  assert.equal(h.state.numericScrub, null);
  assert.equal(h.calls.finishedInteractions.at(-1).phase, 'cancel');
  assert.equal(h.calls.releases.at(-1).pointerId, 9);
});

test('Escape also cancels captured scrubbing when pointer lock is unavailable', () => {
  const h = createHarness();
  startScrub(h, createTarget({ requestPointerLock: undefined }));
  let prevented = false, stopped = false;
  assert.equal(h.controller.handleNumericScrubKeydown({
    key: 'Escape', preventDefault: () => { prevented = true; },
    stopImmediatePropagation: () => { stopped = true; },
  }), true);
  assert.equal(h.state.numericScrub, null);
  assert.equal(h.calls.finishedInteractions.at(-1).phase, 'cancel');
  assert.equal(prevented && stopped, true);
  assert.equal(h.controller.handleNumericScrubKeydown({ key: 'Escape' }), false);
});

test('a normal pointerup cannot cancel itself through a synchronous lock-release notification', () => {
  const h = createHarness();
  const target = createTarget();
  startScrub(h, target);
  h.documentRef.pointerLockElement = target;
  h.controller.syncNumericScrubPointerLock();
  h.documentRef.exitPointerLock = () => {
    h.documentRef.pointerLockElement = null;
    h.controller.syncNumericScrubPointerLock();
  };
  h.controller.endNumericScrub({ type: 'pointerup', pointerId: 9 });
  assert.equal(h.state.numericScrub, null);
  assert.deepEqual(h.calls.finishedInteractions.map(c => c.phase), ['commit']);
});

test('late pointer locks are released after pointerup, cancellation, and window blur', async () => {
  for (const endEvent of [{ type: 'pointerup', pointerId: 9 }, { type: 'pointercancel', pointerId: 9 }, undefined]) {
    for (const promiseApi of [true, false]) {
      const harness = createHarness();
      let grant;
      const pending = new Promise(resolve => { grant = resolve; });
      const target = createTarget({ requestPointerLock: () => promiseApi ? pending : undefined });
      startScrub(harness, target);
      harness.controller.endNumericScrub(endEvent);
      const commits = harness.calls.commits.length;
      harness.documentRef.pointerLockElement = target;
      if (promiseApi) {
        grant();
        await pending;
      } else {
        harness.controller.syncNumericScrubPointerLock();
      }
      assert.equal(harness.documentRef.pointerLockElement, null, 'a completed edit cannot acquire a late lock');
      assert.equal(harness.documentRef.exitPointerLockCalls, 1);
      assert.equal(harness.state.numericScrub, null);
      assert.equal(harness.calls.commits.length, commits, 'lock cleanup must not mutate the document again');
    }
  }
});

test('old lock completion cannot unlock a newer active field or another tool', async () => {
  for (const destination of ['same-field', 'different-field', 'other-tool', 'inactive-click']) {
    const harness = createHarness();
    let grant;
    const pending = new Promise(resolve => { grant = resolve; });
    const previous = createTarget({ requestPointerLock: () => pending });
    startScrub(harness, previous);
    harness.controller.endNumericScrub({ pointerId: 9 });
    let currentTarget = previous;
    if (destination === 'different-field') currentTarget = createTarget();
    if (destination === 'other-tool') {
      currentTarget = createTarget();
    } else if (destination === 'inactive-click') {
      harness.controller.beginNumericScrub(currentTarget, { pointerId: 10, clientX: 10, clientY: 20 });
    } else {
      startScrub(harness, currentTarget, 10);
    }
    harness.documentRef.pointerLockElement = currentTarget;
    grant();
    await pending;
    harness.controller.syncNumericScrubPointerLock();
    if (destination === 'inactive-click') {
      assert.equal(harness.documentRef.pointerLockElement, null);
      assert.equal(harness.state.numericScrub.active, false);
    } else {
      assert.equal(harness.documentRef.pointerLockElement, currentTarget);
      assert.equal(harness.documentRef.exitPointerLockCalls, 0);
      if (destination !== 'other-tool') assert.equal(harness.state.numericScrub.pointerLockActive, true);
    }
  }
});

test('a stale field lock is retired while the next field waits for its own request', () => {
  const harness = createHarness();
  const first = createTarget(), second = createTarget();
  startScrub(harness, first);
  harness.controller.endNumericScrub({ pointerId: 9 });
  startScrub(harness, second, 10);
  harness.documentRef.pointerLockElement = first;
  harness.controller.syncNumericScrubPointerLock();
  assert.equal(harness.documentRef.pointerLockElement, null);
  assert.equal(harness.state.numericScrub.target, second);
  assert.equal(harness.state.numericScrub.active, true);
  harness.documentRef.pointerLockElement = second;
  harness.controller.syncNumericScrubPointerLock();
  assert.equal(harness.state.numericScrub.pointerLockActive, true);
  assert.equal(harness.state.numericScrub.pointerLockPending, false);
});

test('denied pointer locks keep captured scrubbing usable without an orphan retry', async () => {
  for (const failure of ['throw', 'reject', 'late-reject']) {
    const harness = createHarness();
    let reject, requests = 0;
    const pending = new Promise((_resolve, rejectRequest) => { reject = rejectRequest; });
    const target = createTarget({ requestPointerLock() {
      requests += 1;
      if (failure === 'throw') throw Error('Pointer lock unavailable');
      return pending;
    } });
    startScrub(harness, target);
    if (failure === 'late-reject') harness.controller.endNumericScrub({ pointerId: 9 });
    if (failure !== 'throw') {
      reject(Error('Pointer lock denied'));
      await pending.catch(() => {});
    }
    assert.equal(requests, 1);
    if (failure !== 'late-reject') {
      assert.equal(harness.state.numericScrub.pointerLockPending, false);
      harness.controller.updateNumericScrub({ pointerId: 9, clientX: 22, clientY: 20, preventDefault() {} });
      harness.controller.endNumericScrub({ pointerId: 9 });
      assert.equal(harness.calls.commits.at(-1)[1], 74);
    }
    assert.equal(harness.state.numericScrub, null);
  }
});

test('the viewer routes legacy pointerlockchange through the scrub owner', () => {
  const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
  assert.match(source, /syncNumericScrubPointerLock,[\s\S]*?\} = createNumericScrubController\(/);
  assert.match(source, /document\.addEventListener\('pointerlockchange', syncNumericScrubPointerLock\)/);
});
