import assert from 'node:assert/strict';
import test from 'node:test';

import { initializeWasmEngineRuntime, MockEngineBridge, WasmEngineBridge } from './bridges.js';
import { EngineHost } from './host.js';
import { projectCommand } from './projector.js';
import { GpuResourceRegistry } from './resources.js';
import { normalizePaintedRect, normalizeSceneSnapshot } from './snapshot.js';

test('WASM preserves index zero for text hit tests, visible layers and frame labels', () => {
  const first = { sourceId: 'title', rect: { x: 10, y: 25, w: 109, h: 15 } };
  const scene = { bounds: { x: 0, y: 0, w: 300, h: 300 }, interactionNodes: [first], frameLabelNodes: [first] };
  class Engine {
    set_scene_snapshot_json() {}
    hit_test_node_at_world_point(x) { return x < 10 ? -1 : 0; }
    visible_interaction_node_indices() { return Uint32Array.of(0); }
    visible_frame_label_indices() { return Uint32Array.of(0); }
  }
  for (const bridge of [new MockEngineBridge(), new WasmEngineBridge({ Engine })]) {
    bridge.setScene(scene);
    assert.equal(bridge.hitTestNodeAtWorldPoint(30, 30), 'title');
    assert.equal(bridge.hitTestNodeAtWorldPoint(5, 30), null);
    assert.deepEqual(bridge.visibleInteractionNodeIndices(), [0]);
    assert.deepEqual(bridge.visibleFrameLabelIndices(), [0]);
  }
});

test('WASM bootstrap uses the current object-form wasm-bindgen initializer contract', async () => {
  const previousDocument = globalThis.document;
  const previousWindow = globalThis.window;
  let receivedInput = null;
  globalThis.document = { baseURI: 'http://127.0.0.1:8123/design/' };
  globalThis.window = { location: { href: 'http://127.0.0.1:8123/design/' } };
  try {
    const result = await initializeWasmEngineRuntime({
      default: async (input) => {
        receivedInput = input;
        return { memory: 'test-memory' };
      },
    });
    assert.deepEqual(result, { memory: 'test-memory' });
    assert.equal(Object.getPrototypeOf(receivedInput), Object.prototype);
    assert.ok(receivedInput.module_or_path instanceof URL);
    assert.equal(
      receivedInput.module_or_path.pathname,
      '/design/engine/pkg/figma_viewer_engine_bg.wasm',
    );
    assert.ok(receivedInput.module_or_path.searchParams.has('v'));
  } finally {
    globalThis.document = previousDocument;
    globalThis.window = previousWindow;
  }
});

test('forceMockEngine keeps the supported JS fallback active without importing WASM', () => {
  const layerEl = {
    dataset: {},
    hidden: true,
  };
  const host = new EngineHost({
    forceMockEngine: true,
    layerEl,
    queryOnly: true,
  });

  assert.equal(host.isReady(), true);
  assert.equal(host.forceMockEngine, true);
  assert.equal(host.runtimePromise, null);
  assert.equal(layerEl.hidden, false);
  assert.equal(layerEl.dataset.engineRuntime, 'mock');
  assert.equal(host.apiVersion(), 1);
});

test('query-only host patches one interaction owner without rebuilding its scene snapshot', () => {
  const host = new EngineHost({
    forceMockEngine: true,
    layerEl: { dataset: {}, hidden: true },
    queryOnly: true,
  });
  host.setScene({
    pageId: 'page',
    pageName: 'Page',
    bounds: { x: 0, y: 0, w: 500, h: 500 },
    interactionNodes: [{ sourceId: 'node', rect: { x: 10, y: 10, w: 20, h: 20 } }],
    frameLabelNodes: [],
    selectedRect: { x: 10, y: 10, w: 20, h: 20 },
    viewportCullRect: { x: 0, y: 0, w: 500, h: 500 },
  });

  assert.equal(host.hitTestNodeAtWorldPoint(15, 15), 'node');
  assert.equal(host.patchQueryScene({
    expectedPageId: 'page',
    expectedInteractionNodeCount: 1,
    expectedFrameLabelNodeCount: 0,
    interactionNodePatches: [{
      index: 0,
      node: { sourceId: 'node', rect: { x: 100, y: 110, w: 20, h: 20 } },
    }],
    selectedRect: { x: 100, y: 110, w: 20, h: 20 },
    hoveredRect: null,
    selectedStrokeColor: [0.2, 0.4, 0.8, 1],
    selectedCornerRadius: 3,
    hoveredCornerRadius: 0,
    showSelectionHandles: true,
    selectionHandleMode: 'all',
    viewportCullRect: { x: 0, y: 0, w: 500, h: 500 },
  }), true);
  assert.equal(host.hitTestNodeAtWorldPoint(15, 15), null);
  assert.equal(host.hitTestNodeAtWorldPoint(105, 115), 'node');
  assert.deepEqual(host.scene.selectedRect, { x: 100, y: 110, w: 20, h: 20 });
  assert.equal(host.lastSceneUpdateTiming.incrementalQueryPatch, true);
});

test('runtime canvas color updates invalidate the projected frame without duplicating the clear color owner', () => {
  const host = new EngineHost({
    forceMockEngine: true,
    layerEl: { dataset: {}, hidden: true },
    queryOnly: true,
    clearColor: [68 / 255, 68 / 255, 68 / 255, 1],
  });
  host.projectedFrameCache.frame = { clearColor: [0, 0, 0, 1], commands: [] };

  assert.equal(host.setClearColor([68 / 255, 68 / 255, 68 / 255, 1]), false);
  assert.notEqual(host.projectedFrameCache.frame, null);
  assert.equal(host.setClearColor([0.25, 0.5, 0.75, 1]), true);
  assert.deepEqual(host.clearColor, [0.25, 0.5, 0.75, 1]);
  assert.equal(host.projectedFrameCache.frame, null);
});

test('image-only scene snapshots keep Rust vector fields JSON-compatible', () => {
  const rect = normalizePaintedRect({
    x: 10,
    y: 20,
    w: 30,
    h: 40,
    fillKind: 'image',
    imageId: 7,
    imageOpacity: 1,
    imageSource: { image: {} },
  });

  assert.ok(rect);
  assert.deepEqual(rect.gradientStopColors, []);
  assert.deepEqual(rect.gradientStopOffsets, []);

  const snapshot = normalizeSceneSnapshot({
    pageId: 'page',
    pageName: 'Page',
    bounds: { x: 0, y: 0, w: 100, h: 100 },
    paintedRects: [rect],
    textQuads: [],
    textGlyphs: [],
    vectorTriangles: [],
    interactionNodes: [],
    frameLabelNodes: [],
  });
  const serialized = JSON.stringify(snapshot);
  assert.match(serialized, /"gradientStopColors":\[\]/);
  assert.match(serialized, /"gradientStopOffsets":\[\]/);
  assert.doesNotMatch(serialized, /"gradientStop(?:Colors|Offsets)":null/);
});

test('radial gradient resources remain normalizable before WASM rendering', () => {
  const resources = new GpuResourceRegistry();
  const changed = resources.update({ pageId: 'page' }, {
    gradients: [{
      id: 17,
      start: [0.49, 0.5],
      end: [0.74, 0.37],
      kind: 1,
      scaleY: 0.5,
      angle: -27,
      transform: [0.25, 0.13, 0.49, -0.13, 0.12, 0.5],
      stops: [
        { offset: 0, color: [1.2, 0.32, 0.44, 0.4] },
        { offset: 1, color: [1, 1, 1, -0.1] },
      ],
    }],
  });

  assert.equal(changed, true);
  assert.deepEqual(resources.gradientForId(17)?.color0, [1, 0.32, 0.44, 0.4]);
  assert.deepEqual(resources.gradientForId(17)?.color1, [1, 1, 1, 0]);
  assert.deepEqual(resources.gradientForId(17)?.transform, [0.25, 0.13, 0.49, -0.13, 0.12, 0.5]);
});

test('effect projection supplies a transparent color when decoded effects omit one', () => {
  const projected = projectCommand({
    kind: 'dropShadowRect',
    x: 10,
    y: 20,
    w: 30,
    h: 40,
    shadow: { sigma: 4 },
  }, {
    zoom: 2,
    panX: 0,
    panY: 0,
    viewportWidth: 500,
    viewportHeight: 500,
  });

  assert.deepEqual(projected?.shadow?.color, [0, 0, 0, 0]);
});
