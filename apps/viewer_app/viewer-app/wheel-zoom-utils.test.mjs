import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { computeZoomCameraAboutViewportPoint } from '../engine-host/camera.js';
import {
  FIGMIG_TRACKPAD_ZOOM_EXPONENT_PER_PX,
  createViewportPanQueue,
  figmaWheelZoomFactor,
  wheelDeltaPixels,
  wheelGestureRequestsZoom,
  wheelPanDeltas,
} from './wheel-zoom-utils.js';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const viewerSource = fs.readFileSync(path.join(currentDir, '..', 'viewer-app.js'), 'utf8');
const wheelUtilsSource = fs.readFileSync(
  path.join(currentDir, 'wheel-zoom-utils.js'),
  'utf8',
);

function zoomBoundaryHarness(scale = 0.02, useDocumentTiles = false) {
  const from = viewerSource.indexOf('let pendingViewportWheelZoom = null;');
  const to = viewerSource.indexOf('\n    function setZoomPercent(', from);
  assert.ok(from >= 0 && to > from);
  const state = { viewport: { scale, panX: 392.49754246029687, panY: 254.37925104936323, fitScale: 9.786765 } };
  const calls = { reads: 0, host: 0, transform: [], render: 0 };
  const microtasks = [];
  const frames = new Map();
  let nextFrame = 0;
  const runtime = Function(
    'state', 'window', 'zoomScaleBounds', 'sceneStageRectCached', 'canvasChromeInsets',
    'canvasMathHost', 'updateSceneTransform', 'renderCanvas', 'useDocumentTiles',
    'INTERACTIVE_SCENE_REFRESH_DELAY_MS', 'panViewportBy',
    `"use strict"; ${viewerSource.slice(from, to)};
     return { setZoomScale, zoomAt, queueViewportWheelZoom, cancelPendingViewportWheelZoom };`,
  )(
    state, {
      queueMicrotask: (fn) => microtasks.push(fn),
      requestAnimationFrame: fn => { frames.set(++nextFrame, fn); return nextFrame; },
      cancelAnimationFrame: id => frames.delete(id),
    },
    () => ({ minScale: 0.02, maxScale: 256 }),
    () => { calls.reads++; return { left: 298, top: 0 }; },
    () => ({ left: 0, top: 0 }),
    () => { calls.host++; return null; },
    (options) => calls.transform.push(options), () => { calls.render++; },
    useDocumentTiles, 120,
    (x, y, options) => { state.viewport.panX -= x; state.viewport.panY -= y; calls.transform.push(options); },
  );
  const flushMicrotasks = () => { while (microtasks.length) microtasks.shift()(); };
  const paint = () => { const ready = [...frames.values()]; frames.clear(); ready.forEach(fn => fn()); };
  return { state, calls, ...runtime, flushMicrotasks, paint,
    flush: () => { flushMicrotasks(); paint(); }, pendingFrames: () => frames.size };
}

test('continued wheel zoom at either limit leaves camera, layout and painters idle', () => {
  for (const useDocumentTiles of [false, true]) {
    for (const [scale, factor] of [[0.02, 0.125], [Math.fround(0.02), 0.125], [256, 8]]) {
      const h = zoomBoundaryHarness(scale, useDocumentTiles);
      const before = { ...h.state.viewport };
      for (let i = 0; i < 360; i++) {
        h.queueViewportWheelZoom(600 + i % 13, 400 - i % 7, factor);
        h.flush();
      }
      assert.deepEqual(h.state.viewport, before, 'a saturated gesture must not introduce anchor drift');
      assert.equal(h.calls.reads, 0, 'a saturated gesture must not force layout');
      assert.equal(h.calls.transform.length, 0, 'no chrome redraw or navigation-settle timer renewal');
      assert.equal(h.calls.render, 0);
      assert.equal(h.calls.host, 0);
    }
  }
});

test('the final zoom step commits once and reversing immediately leaves the limit', () => {
  for (const [start, outward, bound, inward] of [[0.021, 0.5, 0.02, 2], [255, 2, 256, 0.5]]) {
    const h = zoomBoundaryHarness(start);
    h.zoomAt(700, 420, outward, { deferSceneRefresh: true });
    assert.equal(h.state.viewport.scale, bound);
    assert.equal(h.calls.transform.length, 1);
    for (let i = 0; i < 50; i++) h.zoomAt(500 + i, 300 + i, outward, { deferSceneRefresh: true });
    assert.equal(h.calls.transform.length, 1, 'ignored packets must leave the last real step free to settle');
    const before = { ...h.state.viewport };
    const anchor = { x: 870 - 298, y: 470 };
    h.zoomAt(870, 470, inward, { deferSceneRefresh: true });
    assert.equal(h.state.viewport.scale, bound * inward);
    assert.equal(h.calls.transform.length, 2);
    assert.ok(Math.abs((anchor.x - before.panX) / before.scale
      - (anchor.x - h.state.viewport.panX) / h.state.viewport.scale) < 1e-8);
    assert.ok(Math.abs((anchor.y - before.panY) / before.scale
      - (anchor.y - h.state.viewport.panY) / h.state.viewport.scale) < 1e-8);
  }
});

test('unchanged zoom-menu values and invalid scales never repaint or corrupt the camera', () => {
  const h = zoomBoundaryHarness(0.684137);
  const before = { ...h.state.viewport };
  for (const scale of [before.scale, NaN, Infinity, -Infinity, 0, -1]) {
    h.setZoomScale(scale, 700, 400);
    assert.deepEqual(h.state.viewport, before);
  }
  assert.deepEqual(h.calls, { reads: 0, host: 0, transform: [], render: 0 });
  h.setZoomScale(before.scale + 1e-10, 700, 400, { interactiveZoom: true, deferSceneRefresh: true });
  assert.equal(h.calls.transform.length, 1, 'legitimate tiny zoom changes must retain full precision');
});

test('mouse-wheel bursts keep one quiet window in both directions without delaying pinch settle', () => {
  for (const factor of [1.285212, 1 / 1.285212]) {
    const wheel = zoomBoundaryHarness(0.46);
    wheel.queueViewportWheelZoom(800, 400, factor, { keyboardZoom: true });
    wheel.flush();
    assert.equal(wheel.calls.transform.length, 1);
    assert.equal(wheel.calls.transform[0].interactiveWheelZoom, true);
    assert.ok(wheel.calls.transform[0].sceneRefreshDelayMs >= 220, 'ordinary gaps between mouse notches must not trigger settled SVG work');
    const pinch = zoomBoundaryHarness(0.46);
    pinch.queueViewportWheelZoom(800, 400, factor);
    pinch.flush();
    assert.notEqual(pinch.calls.transform[0].interactiveWheelZoom, true);
    assert.equal(pinch.calls.transform[0].sceneRefreshDelayMs, factor < 1 ? 90 : 120);
  }
});

test('mouse packets across event tasks publish one coherent camera and raster frame', () => {
  const h = zoomBoundaryHarness(.46), start = { ...h.state.viewport };
  const anchor = { x: 870, y: 460 };
  for (const delta of [-4, -40, -139.38]) {
    h.queueViewportWheelZoom(anchor.x, anchor.y, figmaWheelZoomFactor(delta, { keyboardZoom: true }), { keyboardZoom: true });
    h.flushMicrotasks();
  }
  assert.equal(h.calls.transform.length, 0, 'intermediate packets must not rebuild render hosts');
  assert.equal(h.pendingFrames(), 1);
  h.paint();
  assert.equal(h.calls.transform.length, 1);
  assert.equal(h.calls.transform[0].navigationAnimationFrame, true, 'document rebase must paint with DOM/GPU camera, without another rAF');
  assert.ok(Math.abs((anchor.x - 298 - start.panX) / start.scale
    - (anchor.x - 298 - h.state.viewport.panX) / h.state.viewport.scale) < 1e-8);
});

test('same-frame mouse limit saturation cannot swallow the first reverse notch', () => {
  for (const [scale, outward, inward] of [[.02, .5, 1.3], [256, 2, .8]]) {
    const h = zoomBoundaryHarness(scale);
    for (let i = 0; i < 100; i++) h.queueViewportWheelZoom(800, 400, outward, { keyboardZoom: true });
    assert.equal(h.pendingFrames(), 0);
    h.queueViewportWheelZoom(800, 400, inward, { keyboardZoom: true });
    h.paint();
    assert.ok(Math.abs(h.state.viewport.scale - scale * inward) < 1e-9);
    assert.equal(h.calls.transform.length, 1);
  }
  const h = zoomBoundaryHarness(.021);
  h.queueViewportWheelZoom(800, 400, .5, { keyboardZoom: true });
  for (let i = 0; i < 100; i++) h.queueViewportWheelZoom(800, 400, .5, { keyboardZoom: true });
  h.queueViewportWheelZoom(800, 400, 2, { keyboardZoom: true });
  h.paint();
  assert.ok(Math.abs(h.state.viewport.scale - .04) < 1e-12);
});

test('opposite mouse notches retain affine translation when the anchor moves', () => {
  const h = zoomBoundaryHarness(1), before = { ...h.state.viewport };
  h.queueViewportWheelZoom(800, 400, 2, { keyboardZoom: true });
  h.queueViewportWheelZoom(840, 430, .5, { keyboardZoom: true });
  h.paint();
  assert.equal(h.state.viewport.scale, 1);
  assert.equal(h.state.viewport.panX, before.panX + 20);
  assert.equal(h.state.viewport.panY, before.panY + 15);
  assert.equal(h.calls.transform.length, 1);
});

test('device switches and cancellation cannot commit a stale wheel frame', () => {
  const h = zoomBoundaryHarness(1);
  h.queueViewportWheelZoom(800, 400, 1.1);
  h.queueViewportWheelZoom(800, 400, 1.2, { keyboardZoom: true });
  assert.equal(h.calls.transform.length, 1, 'pinch packet is committed before switching devices');
  h.flushMicrotasks();
  assert.equal(h.calls.transform.length, 1, 'old pinch microtask cannot consume a mouse frame');
  h.paint();
  assert.equal(h.calls.transform.length, 2);
  h.queueViewportWheelZoom(800, 400, 1.2, { keyboardZoom: true });
  h.queueViewportWheelZoom(800, 400, 1.1);
  assert.equal(h.pendingFrames(), 0);
  h.flushMicrotasks();
  assert.equal(h.calls.transform.length, 4);
  const before = { ...h.state.viewport };
  h.queueViewportWheelZoom(800, 400, 1.2, { keyboardZoom: true });
  h.cancelPendingViewportWheelZoom();
  h.flush();
  assert.deepEqual(h.state.viewport, before);
  assert.equal(h.calls.transform.length, 4);
});

test('page switches and external camera commands retire queued mouse input', () => {
  for (const change of [h => { h.state.pageId = 'another-page'; },
    h => { h.state.viewport.scale = 2; }, h => { h.state.viewport.panX += 50; }]) {
    const h = zoomBoundaryHarness(1);
    h.queueViewportWheelZoom(800, 400, 1.2, { keyboardZoom: true });
    change(h);
    const before = { ...h.state.viewport };
    h.paint();
    assert.deepEqual(h.state.viewport, before);
    assert.equal(h.calls.transform.length, 0);
    h.queueViewportWheelZoom(800, 400, 1.2, { keyboardZoom: true });
    h.paint();
    assert.equal(h.calls.transform.length, 1, 'fresh input uses the new camera');
    h.queueViewportWheelZoom(800, 400, 1.2, { keyboardZoom: true });
    h.state.viewport.panY += 30;
    h.queueViewportWheelZoom(800, 400, 1.2, { keyboardZoom: true });
    h.paint();
    assert.equal(h.calls.transform.length, 2, 'fresh input before the stale frame still survives');
  }
});

test('pixel wheel deltas follow the native macOS continuous zoom curve', () => {
  assert.equal(FIGMIG_TRACKPAD_ZOOM_EXPONENT_PER_PX, 0.012);
  assert.ok(Math.abs(figmaWheelZoomFactor(-24) - Math.exp(24 * 0.012)) < 1e-12);
  assert.ok(Math.abs(figmaWheelZoomFactor(24) - Math.exp(-24 * 0.012)) < 1e-12);
  assert.equal(figmaWheelZoomFactor(0), 1);
});

test('rapid trackpad deltas are event-split invariant', () => {
  const splitDeltas = [-4, -7, -3.5, -9.5];
  const splitFactor = splitDeltas.reduce(
    (factor, deltaY) => factor * figmaWheelZoomFactor(deltaY),
    1,
  );
  const coalescedFactor = figmaWheelZoomFactor(
    splitDeltas.reduce((sum, deltaY) => sum + deltaY, 0),
  );
  assert.ok(Math.abs(splitFactor - coalescedFactor) < 1e-12);
});

test('keyboard wheel compression matches the trusted live Figma zoom transitions', () => {
  // Cmd + physical mouse wheel, live Figma, 2026-09-20. Each tuple is the
  // actual accelerated pixel delta and the displayed percentage before/after.
  // Compare rounding intervals, not invented sub-percent reference precision.
  const reference = [
    [-234.251708984375, 76, 103], [-268.5919189453125, 103, 140],
    [-295.31494140625, 140, 194], [-319.38232421875, 194, 270],
    [-4.000244140625, 270, 275], [-39.986572265625, 275, 325],
    [-401.3653564453125, 325, 464], [-264.9456787109375, 464, 633],
    [-295.30029296875, 633, 874], [-319.371337890625, 874, 1217],
    [4.000244140625, 1217, 1193], [40.008544921875, 1193, 1011],
    [168.193359375, 1011, 774], [229.3817138671875, 774, 575],
    [558.5748291015625, 575, 386], [321.78955078125, 386, 277],
    [341.9183349609375, 277, 198], [4.000244140625, 198, 194],
    [40, 194, 164], [170.263671875, 164, 126],
    [801.5655517578125, 126, 80], [-331.7425537109375, 63, 88],
    [-4.000244140625, 88, 90], [-196.5673828125, 90, 119],
    [-229.3487548828125, 119, 160], [-260.4510498046875, 160, 218],
    [-601.5850830078125, 218, 329], [-330.267333984375, 329, 459],
    [4.000244140625, 459, 450], [39.9920654296875, 450, 382],
    [168.1219482421875, 382, 292], [233.25927734375, 292, 217],
    [264.0362548828125, 217, 159], [617.0068359375, 159, 105],
  ];
  for (const [deltaY, before, after] of reference) {
    const factor = figmaWheelZoomFactor(deltaY, { keyboardZoom: true });
    assert.ok(factor >= (after - 0.5) / (before + 0.5)
      && factor <= (after + 0.5) / (before - 0.5),
    `delta ${deltaY}: ${before}% -> ${after}% must agree within display rounding`);
  }
});

test('accelerated mouse bursts stay bounded and reverse without changing pinch sensitivity', () => {
  const deltas = [4.000244140625, 38.39111328125, 139.3829345703125,
    207.254638671875, 237.77587890625, 257.7880859375, 1619.681396484375];
  for (const delta of deltas) {
    const zoomIn = figmaWheelZoomFactor(-delta, { keyboardZoom: true });
    const zoomOut = figmaWheelZoomFactor(delta, { keyboardZoom: true });
    assert.ok(zoomIn > 1 && zoomIn < 1.8, 'the recorded wheel must never hit the old 8x jump');
    assert.ok(Math.abs(zoomIn * zoomOut - 1) < 1e-12);
  }
  assert.ok(Math.abs(figmaWheelZoomFactor(4, { keyboardZoom: true }) - 0.995 ** 4) < 1e-12);
  assert.ok(Math.abs(figmaWheelZoomFactor(30 - 1e-7, { keyboardZoom: true })
    - figmaWheelZoomFactor(30 + 1e-7, { keyboardZoom: true })) < 1e-8);
  assert.equal(figmaWheelZoomFactor(3, { deltaMode: 1 }),
    figmaWheelZoomFactor(48, { keyboardZoom: true }));
  assert.equal(figmaWheelZoomFactor(1, { deltaMode: 2, pagePx: 852 }),
    figmaWheelZoomFactor(852, { keyboardZoom: true }));
  assert.equal(figmaWheelZoomFactor(-24), Math.exp(24 * 0.012));
});

test('the actual wheel owner distinguishes a held keyboard modifier from synthetic pinch Ctrl', () => {
  const from = viewerSource.indexOf("el.viewport.addEventListener('wheel'");
  const to = viewerSource.indexOf('\n    const touchViewportGestureController', from);
  assert.ok(from >= 0 && to > from);
  for (const [ctrlKey, metaKey, tracked, keyboardZoom] of [
    [true, false, false, false], [true, false, true, true], [false, true, false, true],
  ]) {
    let handler;
    const zooms = [];
    Function('el', 'state', 'viewportZoomModifierActive', 'wheelGestureRequestsZoom',
      'figmaWheelZoomFactor', 'queueViewportWheelZoom', 'viewportPanQueue', viewerSource.slice(from, to))(
      { viewport: { clientHeight: 852, addEventListener: (_type, fn) => { handler = fn; } } },
      { prototypePlaybackActive: false }, tracked, wheelGestureRequestsZoom,
      figmaWheelZoomFactor, (...args) => zooms.push(args), { flush() {} },
    );
    let prevented = false;
    handler({ ctrlKey, metaKey, deltaY: -207.254638671875, deltaMode: 0,
      clientX: 900, clientY: 440, preventDefault: () => { prevented = true; } });
    assert.equal(prevented, true);
    assert.deepEqual(zooms, [[900, 440, figmaWheelZoomFactor(-207.254638671875, { keyboardZoom }), { keyboardZoom }]]);
  }
});

test('rapid wheel zoom events coalesce into one anchored camera update before paint', () => {
  const start = viewerSource.indexOf('let pendingViewportWheelZoom = null;');
  const end = viewerSource.indexOf('\n    function setZoomScale(', start);
  assert.ok(start >= 0 && end > start);
  const owner = viewerSource.slice(start, end);
  const microtasks = [];
  const zoomCalls = [];
  const window = {
    queueMicrotask(callback) {
      microtasks.push(callback);
    },
  };
  const runtime = Function(
    'window',
    'zoomAt',
    `"use strict"; ${owner}; return { queueViewportWheelZoom, flushViewportWheelZoom };`,
  )(window, (...args) => zoomCalls.push(args));
  const deltas = [-4, -7, -3.5, -9.5];
  const anchors = deltas.map((_, index) => ({ x: 600 + index, y: 400 + index }));

  deltas.forEach((deltaY, index) => {
    runtime.queueViewportWheelZoom(anchors[index].x, anchors[index].y, figmaWheelZoomFactor(deltaY));
  });
  assert.equal(microtasks.length, 1);
  assert.equal(zoomCalls.length, 0);
  microtasks[0]();
  assert.equal(zoomCalls.length, 1);
  const totalFactor = figmaWheelZoomFactor(deltas.reduce((sum, delta) => sum + delta, 0));
  assert.ok(Math.abs(zoomCalls[0][2] - totalFactor) < 1e-12);

  const initialPan = { x: -230.25, y: 118.75 };
  const sequentialPan = deltas.reduce((pan, deltaY, index) => {
    const factor = figmaWheelZoomFactor(deltaY);
    return {
      x: factor * pan.x + (1 - factor) * anchors[index].x,
      y: factor * pan.y + (1 - factor) * anchors[index].y,
    };
  }, initialPan);
  const coalescedPan = {
    x: totalFactor * initialPan.x + (1 - totalFactor) * zoomCalls[0][0],
    y: totalFactor * initialPan.y + (1 - totalFactor) * zoomCalls[0][1],
  };
  assert.ok(Math.abs(coalescedPan.x - sequentialPan.x) < 1e-9);
  assert.ok(Math.abs(coalescedPan.y - sequentialPan.y) < 1e-9);
});

test('line and page delta modes normalize before zoom scaling', () => {
  assert.equal(wheelDeltaPixels(2, { deltaMode: 1 }), 32);
  assert.equal(wheelDeltaPixels(1, { deltaMode: 1, linePx: 20 }), 20);
  assert.equal(wheelDeltaPixels(1, { deltaMode: 2, pagePx: 640 }), 640);
  assert.deepEqual(
    wheelPanDeltas(
      { deltaX: 2, deltaY: -3, deltaMode: 1 },
      { linePx: 20 },
    ),
    { x: 40, y: -60 },
  );
  assert.deepEqual(
    wheelPanDeltas(
      { deltaX: 1, deltaY: -1, deltaMode: 2 },
      { pageWidth: 1200, pageHeight: 700 },
    ),
    { x: 1200, y: -700 },
  );
});

test('extreme single-event deltas stay inside a safe factor band', () => {
  assert.equal(figmaWheelZoomFactor(-10_000), 8);
  assert.equal(figmaWheelZoomFactor(10_000), 0.125);
});

test('zoom modifier detection survives browser-specific wheel flagging', () => {
  assert.equal(wheelGestureRequestsZoom({ ctrlKey: true }), true);
  assert.equal(wheelGestureRequestsZoom({ metaKey: true }), true);
  assert.equal(wheelGestureRequestsZoom({}, true), true);
  assert.equal(wheelGestureRequestsZoom({
    getModifierState: (key) => key === 'Control',
  }), true);
  assert.equal(wheelGestureRequestsZoom({
    getModifierState: () => false,
  }), false);
});

test('live wheel modifier state overrides a stale tracked keydown latch', () => {
  assert.equal(wheelGestureRequestsZoom({
    ctrlKey: false,
    metaKey: false,
    getModifierState: () => false,
  }, true), false);
  assert.equal(wheelGestureRequestsZoom({}, true), true);
});

test('ordinary trackpad and mouse-wheel deltas always request pan', () => {
  assert.equal(wheelGestureRequestsZoom({ deltaX: 0, deltaY: -50, deltaMode: 0 }), false);
  assert.equal(wheelGestureRequestsZoom({ deltaX: 0, deltaY: 100, deltaMode: 0 }), false);
  assert.equal(wheelGestureRequestsZoom({ deltaX: 0, deltaY: 2.5, deltaMode: 0 }), false);
  assert.equal(wheelGestureRequestsZoom({ deltaX: 1, deltaY: 50, deltaMode: 0 }), false);
  assert.equal(wheelGestureRequestsZoom({ deltaX: 0, deltaY: -3, deltaMode: 1 }), false);
  assert.equal(wheelGestureRequestsZoom({ deltaX: 0, deltaY: 1, deltaMode: 2 }), false);
  assert.equal(wheelGestureRequestsZoom({ deltaX: 80, deltaY: 0, deltaMode: 0 }), false);

  const classifierStart = wheelUtilsSource.indexOf('export function wheelGestureRequestsZoom');
  const classifier = wheelUtilsSource.slice(classifierStart);
  assert.doesNotMatch(classifier, /deltaX|deltaY|deltaMode|userAgent|setTimeout|setInterval/);
});

test('two-finger pixel deltas preserve horizontal, vertical, and diagonal direction', () => {
  assert.deepEqual(wheelPanDeltas({ deltaX: 24, deltaY: 0, deltaMode: 0 }), { x: 24, y: 0 });
  assert.deepEqual(wheelPanDeltas({ deltaX: -24, deltaY: 0, deltaMode: 0 }), { x: -24, y: 0 });
  assert.deepEqual(wheelPanDeltas({ deltaX: 0, deltaY: 18, deltaMode: 0 }), { x: 0, y: 18 });
  assert.deepEqual(wheelPanDeltas({ deltaX: 0, deltaY: -18, deltaMode: 0 }), { x: 0, y: -18 });
  assert.deepEqual(wheelPanDeltas({ deltaX: -31.5, deltaY: 22.25, deltaMode: 0 }), {
    x: -31.5,
    y: 22.25,
  });
});

test('trackpad momentum tails remain pan-only without changing zoom or jumping the camera', () => {
  const initialCamera = {
    panX: -284.75,
    panY: 136.5,
    zoom: 1.375,
  };
  const momentumEvents = [
    { deltaX: 18.25, deltaY: -42.5, deltaMode: 0 },
    { deltaX: 12, deltaY: -31.75, deltaMode: 0 },
    { deltaX: 6.5, deltaY: -17.25, deltaMode: 0 },
    { deltaX: 2.25, deltaY: -7.5, deltaMode: 0 },
    { deltaX: 0.5, deltaY: -1.25, deltaMode: 0 },
  ];
  const camera = { ...initialCamera };

  for (const event of momentumEvents) {
    assert.equal(wheelGestureRequestsZoom(event), false);
    const delta = wheelPanDeltas(event);
    camera.panX -= delta.x;
    camera.panY -= delta.y;
  }

  assert.equal(camera.zoom, initialCamera.zoom);
  assert.ok(Math.abs(camera.panX - (initialCamera.panX - 39.5)) < 1e-12);
  assert.ok(Math.abs(camera.panY - (initialCamera.panY + 100.25)) < 1e-12);
});

test('large momentum and direction reversal cannot be reclassified as zoom', () => {
  const sequence = [
    { deltaX: 0, deltaY: 148, deltaMode: 0 },
    { deltaX: -24, deltaY: 96, deltaMode: 0 },
    { deltaX: -18, deltaY: 44, deltaMode: 0 },
    { deltaX: -4, deltaY: 8, deltaMode: 0 },
    { deltaX: 1.5, deltaY: -2.25, deltaMode: 0 },
  ];

  assert.deepEqual(
    sequence.map((event) => wheelGestureRequestsZoom(event)),
    [false, false, false, false, false],
  );
  assert.deepEqual(
    sequence.map((event) => wheelPanDeltas(event)),
    sequence.map(({ deltaX, deltaY }) => ({ x: deltaX, y: deltaY })),
  );
});

test('recognized pinch and explicit zoom modifiers remain centered and continuous', () => {
  const camera = {
    viewportWidth: 1200,
    viewportHeight: 800,
    zoom: 1.25,
    panX: -320,
    panY: 145,
  };
  const insets = { left: 240, top: 48, right: 300, bottom: 0 };
  const pointer = { x: 640, y: 360 };
  const pinchEvent = {
    ctrlKey: true,
    metaKey: false,
    deltaX: 0,
    deltaY: -24,
    deltaMode: 0,
  };

  assert.equal(wheelGestureRequestsZoom(pinchEvent), true);
  const factor = figmaWheelZoomFactor(pinchEvent.deltaY, pinchEvent);
  const next = computeZoomCameraAboutViewportPoint(
    camera,
    camera.zoom * factor,
    pointer.x,
    pointer.y,
    0.5,
    insets,
  );
  const sceneBefore = {
    x: (pointer.x - camera.panX) / camera.zoom,
    y: (pointer.y - camera.panY) / camera.zoom,
  };
  const sceneAfter = {
    x: (pointer.x - insets.left - next.panX) / next.scale,
    y: (pointer.y - insets.top - next.panY) / next.scale,
  };
  const anchorDriftPx = {
    x: Math.abs(sceneAfter.x - sceneBefore.x) * next.scale,
    y: Math.abs(sceneAfter.y - sceneBefore.y) * next.scale,
  };

  assert.ok(next.scale > camera.zoom);
  assert.ok(anchorDriftPx.x < 0.001);
  assert.ok(anchorDriftPx.y < 0.001);
});

test('Viewer wheel lifecycle keeps prototype routing, pan direction, and passive ownership intact', () => {
  const start = viewerSource.indexOf("el.viewport.addEventListener('wheel'");
  const end = viewerSource.indexOf('\n    const touchViewportGestureController', start);
  assert.ok(start >= 0 && end > start);
  const owner = viewerSource.slice(start, end);

  assert.match(owner, /event\.preventDefault\(\)/);
  assert.match(
    owner,
    /state\.prototypePlaybackActive[\s\S]*scrollPrototypePlaybackAtClientPoint\([\s\S]*const shouldZoom = wheelGestureRequestsZoom/,
  );
  assert.match(
    owner,
    /queueViewportWheelZoom\(event\.clientX, event\.clientY, factor, \{ keyboardZoom \}\)/,
  );
  assert.match(owner, /\}, \{ passive: false \}\);/);

  const panStart = viewerSource.indexOf('function panViewportBy');
  const panEnd = viewerSource.indexOf('\n    function primaryPointerInteractionId', panStart);
  const panOwner = viewerSource.slice(panStart, panEnd);
  assert.match(panOwner, /state\.viewport\.panX -= deltaX/);
  assert.match(panOwner, /state\.viewport\.panY -= deltaY/);

  assert.match(viewerSource, /case 'view\.zoom-in':[\s\S]*zoomAt\(center\.x, center\.y, 1\.15/);
  assert.match(viewerSource, /case 'view\.zoom-out':[\s\S]*zoomAt\(center\.x, center\.y, 0\.87/);
  assert.match(viewerSource, /case 'view\.zoom-fit':\s*renderCanvas\(true, \{ fitFullPage: true \}\)/);
  assert.match(viewerSource, /case 'view\.zoom-selection':[\s\S]*selectionVisibleWorldBounds/);
});

test('wheel bursts round-trip CSS pixels, read layout only for page units and paint once per frame', () => {
  const from = viewerSource.indexOf("el.viewport.addEventListener('wheel'");
  const to = viewerSource.indexOf('\n    const touchViewportGestureController', from);
  const calls = [];
  let handler, callback;
  let reads = 0;
  const state = { pageId: 'p', viewport: { panX: 30, panY: 40, scale: 2 } };
  const queue = createViewportPanQueue(state, (...args) => calls.push(args), {
    requestAnimationFrame(fn) { assert.equal(callback, undefined); callback = fn; return 0; },
    cancelAnimationFrame() { callback = undefined; },
  });
  const paint = () => { const fn = callback; callback = undefined; fn?.(); };
  const viewport = {
    addEventListener(_type, fn) { handler = fn; },
    get clientWidth() { reads++; return 1200; },
    get clientHeight() { reads++; return 720; },
  };
  Function('el', 'state', 'viewportZoomModifierActive', 'wheelGestureRequestsZoom',
    'wheelPanDeltas', 'viewportPanQueue', 'flushViewportWheelZoom', viewerSource.slice(from, to))(
    { viewport }, state, false, wheelGestureRequestsZoom, wheelPanDeltas, queue, () => {},
  );
  const wheel = (deltaX, deltaY, deltaMode = 0) => handler({ deltaX, deltaY, deltaMode, preventDefault() {} });
  for (let i = 0; i < 120; i++) wheel(.25, -.5);
  assert.equal(calls.length, 0);
  paint();
  assert.deepEqual(calls, [[30, -60, { deferSceneRefresh: true, sceneRefreshDelayMs: 90, navigationAnimationFrame: true }]]);
  wheel(1, -1, 1);
  wheel(-16, 16);
  paint();
  assert.equal(calls.length, 1);
  assert.equal(reads, 0);
  wheel(-1, 1, 2);
  queue.flush();
  assert.equal(reads, 2);
  assert.deepEqual(calls[1].slice(0, 2), [-1200, 720]);
  assert.equal(callback, undefined);
  wheel(12, 0);
  state.pageId = 'new';
  paint();
  wheel(12, 0);
  state.viewport.scale = .2;
  paint();
  wheel(12, 0);
  queue.cancel();
  paint();
  assert.equal(calls.length, 2);
});

test('inverse pinch factors over different anchors keep the translation at unit scale', () => {
  const h = zoomBoundaryHarness(1);
  const before = { ...h.state.viewport };
  h.queueViewportWheelZoom(800, 400, 2);
  h.queueViewportWheelZoom(840, 430, .5);
  h.flush();
  assert.equal(h.state.viewport.scale, 1);
  assert.equal(h.state.viewport.panX, before.panX + 20);
  assert.equal(h.state.viewport.panY, before.panY + 15);
  assert.equal(h.calls.transform.length, 1);
});
