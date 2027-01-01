import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  PROTOTYPE_FLOW_PREVIEW_LOAD_MESSAGE,
  createPrototypeFlowPreviewBootstrapController,
  prototypeFlowPreviewFramePaintCommitted,
  prototypeFlowPreviewLoadStateFromMessage,
  waitForPrototypeFlowPreviewFramePaint,
} from './prototype-flow-preview-load.js';

const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');

function previewHarness({ viewerReady = false, startResult = true, paintResult = true } = {}) {
  const windowLike = new EventTarget();
  windowLike.parent = {};
  windowLike.location = { origin: 'http://127.0.0.1:8123' };
  windowLike.queueMicrotask = queueMicrotask;
  const readyClasses = new Set(viewerReady ? ['viewer-ready'] : []);
  const documentLike = {
    body: {
      classList: {
        contains: (name) => readyClasses.has(name),
      },
    },
  };
  const starts = [];
  const messages = [];
  let paintCalls = 0;
  const controller = createPrototypeFlowPreviewBootstrapController({
    windowLike,
    documentLike,
    startPlayback(mode, options) {
      starts.push({ mode, options });
      return startResult;
    },
    async waitForPaint() {
      paintCalls += 1;
      return paintResult;
    },
    postState(message) {
      messages.push(message);
    },
  });
  return {
    controller,
    windowLike,
    starts,
    messages,
    get paintCalls() {
      return paintCalls;
    },
  };
}

const productGalleryStartup = {
  nodeId: '927:4050',
  pageId: '927:4049',
  mode: 'preview',
};

test('Product gallery Preview readiness waits for its committed playback-frame paint', async () => {
  let now = 0;
  const checkedFrameIds = [];
  const committedStates = [false, false, true];
  assert.equal(
    await waitForPrototypeFlowPreviewFramePaint({
      frameId: productGalleryStartup.nodeId,
      timeoutMs: 100,
      pollMs: 10,
      now: () => now,
      wait: async (ms) => { now += ms; },
      isPaintCommitted(frameId) {
        checkedFrameIds.push(frameId);
        return committedStates.shift() === true;
      },
    }),
    true,
  );
  assert.deepEqual(checkedFrameIds, [
    '927:4050',
    '927:4050',
    '927:4050',
  ]);
});

test('Preview bootstrap adapter uses playback-frame paint instead of global document reveal', () => {
  const ownerStart = viewerSource.indexOf(
    'prototypeFlowPreviewBootstrapController = createPrototypeFlowPreviewBootstrapController({',
  );
  const ownerEnd = viewerSource.indexOf(
    'const prototypePlaybackReloadRestored',
    ownerStart,
  );
  assert.notEqual(ownerStart, -1);
  assert.notEqual(ownerEnd, -1);
  const owner = viewerSource.slice(ownerStart, ownerEnd);
  assert.match(owner, /waitForPrototypeFlowPreviewFramePaint\(\{/);
  assert.match(owner, /frameId:\s*startup\?\.nodeId/);
  assert.match(owner, /prototypeFlowPreviewFrameSceneReady\(frameId\)/);
  assert.doesNotMatch(owner, /waitForDocumentRevealReady/);
});

test('Product gallery Preview accepts a current-frame tile GPU presentation', () => {
  assert.equal(prototypeFlowPreviewFramePaintCommitted({
    expectedFrameId: '927:4050',
    currentFrameId: '927:4050',
    snapshotRevision: 42,
    contentRevision: 42,
    transitionSceneReady: false,
    tileGpuReady: true,
    tileGpuPresented: true,
  }), true);
});

test('Preview accepts a matching video-only frame after its live DOM owner paints', () => {
  assert.equal(prototypeFlowPreviewFramePaintCommitted({
    expectedFrameId: '508:35',
    currentFrameId: '508:35',
    snapshotRevision: 43,
    contentRevision: 43,
    transitionSceneReady: false,
    tileGpuReady: false,
    tileGpuPresented: false,
    liveVideoFrameReady: true,
  }), true);
});

test('live video readiness cannot certify the wrong preview frame', () => {
  const liveVideoState = {
    expectedFrameId: '508:35',
    currentFrameId: '508:35',
    snapshotRevision: 43,
    contentRevision: 43,
    liveVideoFrameReady: true,
  };
  assert.equal(prototypeFlowPreviewFramePaintCommitted({
    ...liveVideoState,
    currentFrameId: '508:36',
  }), false);
});

test('video-only DOM readiness does not require a document-raster revision', () => {
  assert.equal(prototypeFlowPreviewFramePaintCommitted({
    expectedFrameId: '508:35',
    currentFrameId: '508:35',
    snapshotRevision: undefined,
    contentRevision: 43,
    liveVideoFrameReady: true,
  }), true);
});

test('Preview wires tile GPU readiness only after the matching base frame is presented', () => {
  const ownerStart = viewerSource.indexOf(
    'function prototypeFlowPreviewFrameSceneReady(destinationId)',
  );
  const ownerEnd = viewerSource.indexOf(
    'function releasePrototypePlaybackFrameTransitionWhenReady',
    ownerStart,
  );
  assert.notEqual(ownerStart, -1);
  assert.notEqual(ownerEnd, -1);
  const owner = viewerSource.slice(ownerStart, ownerEnd);
  assert.match(owner, /prototypePlaybackFrameTransitionSceneReady\(destinationId\)/);
  assert.match(owner, /tileGpuReady:\s*sceneDocumentTileGpuReady\(\)/);
  assert.match(
    owner,
    /basePresentedSignature\s*&&\s*basePresentedSignature === sceneRenderHostLastFrameSignature/,
  );
  assert.match(owner, /prototypeFlowPreviewLiveVideoFrameReady\(destinationId\)/);
});

test('Product gallery Preview rejects stale or unpresented tile GPU state', () => {
  const currentTileGpuState = {
    expectedFrameId: '927:4050',
    currentFrameId: '927:4050',
    snapshotRevision: 42,
    contentRevision: 42,
    transitionSceneReady: false,
    tileGpuReady: true,
    tileGpuPresented: true,
  };
  assert.equal(prototypeFlowPreviewFramePaintCommitted({
    ...currentTileGpuState,
    currentFrameId: '927:4072',
  }), false);
  assert.equal(prototypeFlowPreviewFramePaintCommitted({
    ...currentTileGpuState,
    snapshotRevision: 41,
  }), false);
  assert.equal(prototypeFlowPreviewFramePaintCommitted({
    ...currentTileGpuState,
    tileGpuPresented: false,
  }), false);
});

test('embedded Product gallery starts from child bootstrap readiness before parent viewer-ready', async () => {
  const harness = previewHarness();
  assert.equal(harness.controller.arm(productGalleryStartup), true);
  assert.equal(await harness.controller.run(), true);
  assert.deepEqual(harness.starts, [{
    mode: 'preview',
    options: { startFrameId: '927:4050' },
  }]);
  assert.equal(harness.paintCalls, 1);
  assert.deepEqual(harness.messages, [{
    type: PROTOTYPE_FLOW_PREVIEW_LOAD_MESSAGE,
    status: 'ready',
    nodeId: '927:4050',
    pageId: '927:4049',
    frameId: '927:4050',
    error: '',
  }]);
});

test('direct presentation startup keeps the parent viewer-ready gate', async () => {
  const harness = previewHarness();
  assert.equal(harness.controller.arm({
    ...productGalleryStartup,
    mode: 'present',
  }), true);
  await Promise.resolve();
  assert.deepEqual(harness.starts, []);

  harness.windowLike.dispatchEvent(new Event('figma:viewer-ready'));
  assert.equal(await harness.controller.run(), true);
  assert.deepEqual(harness.starts, [{
    mode: 'present',
    options: { startFrameId: '927:4050' },
  }]);
});

test('embedded Preview reports a deterministic failure instead of leaving a black surface', async () => {
  const harness = previewHarness({ viewerReady: true, paintResult: false });
  assert.equal(harness.controller.arm(productGalleryStartup), true);
  assert.equal(await harness.controller.run(), false);
  assert.equal(harness.paintCalls, 1);
  assert.deepEqual(harness.messages, [{
    type: PROTOTYPE_FLOW_PREVIEW_LOAD_MESSAGE,
    status: 'error',
    nodeId: '927:4050',
    pageId: '927:4049',
    frameId: '',
    error: 'Prototype frame did not finish rendering.',
  }]);
});

test('parent accepts only the active flow load state', () => {
  assert.deepEqual(
    prototypeFlowPreviewLoadStateFromMessage({
      type: PROTOTYPE_FLOW_PREVIEW_LOAD_MESSAGE,
      status: 'ready',
      nodeId: '927:4050',
      pageId: '927:4049',
      frameId: '927:4050',
    }, '927:4050'),
    {
      status: 'ready',
      nodeId: '927:4050',
      pageId: '927:4049',
      frameId: '927:4050',
      error: '',
    },
  );
  assert.equal(
    prototypeFlowPreviewLoadStateFromMessage({
      type: PROTOTYPE_FLOW_PREVIEW_LOAD_MESSAGE,
      status: 'ready',
      nodeId: '927:4072',
    }, '927:4050'),
    null,
  );
});
