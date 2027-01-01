import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { createCanvasScrollbarController } from './canvas-scrollbar-controller.js';

const viewerSource = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');

function sourceBetween(start, end) {
  const startIndex = viewerSource.indexOf(start);
  const endIndex = viewerSource.indexOf(end, startIndex + start.length);
  assert.notEqual(startIndex, -1, `missing source marker: ${start}`);
  assert.notEqual(endIndex, -1, `missing source marker: ${end}`);
  return viewerSource.slice(startIndex, endIndex);
}

function createStyle() {
  return {
    values: {},
    setProperty(name, value) {
      this.values[name] = value;
    },
  };
}

function createClassList() {
  const values = new Set();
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

function createHarness(overrides = {}) {
  const scrollbarShellX = { classList: createClassList() };
  const scrollbarShellY = { classList: createClassList() };
  const canvasScrollbarThumbX = {
    dataset: { canvasScrollbarThumb: 'x' },
    style: createStyle(),
    closest(selector) {
      return selector === '.canvas-scrollbar' ? scrollbarShellX : null;
    },
  };
  const canvasScrollbarThumbY = {
    dataset: { canvasScrollbarThumb: 'y' },
    style: createStyle(),
    closest(selector) {
      return selector === '.canvas-scrollbar' ? scrollbarShellY : null;
    },
  };
  const stageRect = { left: 0, top: 0, width: 500, height: 400 };
  const el = {
    canvasScrollbarLayer: {},
    canvasScrollbarX: { hidden: false, style: createStyle() },
    canvasScrollbarY: { hidden: false, style: createStyle() },
    canvasScrollbarThumbX,
    canvasScrollbarThumbY,
    sceneStage: {
      getBoundingClientRect() {
        return stageRect;
      },
    },
    ...overrides.el,
  };
  const page = { id: 'page-1' };
  const state = {
    viewport: {
      scale: 2,
      panX: -100,
      panY: -50,
    },
    canvasScrollbarDrag: null,
    ...overrides.state,
  };
  const calls = {
    captures: [],
    releases: [],
    sceneTransforms: [],
    renders: [],
  };
  const controller = createCanvasScrollbarController({
    state,
    el,
    currentPage: () => overrides.currentPage === null ? null : page,
    overlayPageBounds: () => overrides.overlayBounds || { x: 0, y: 0, w: 1000, h: 800 },
    pageBounds: () => overrides.pageBounds || { x: 0, y: 0, w: 1000, h: 800 },
    canvasChromeInsets: () => overrides.insets || { left: 10, right: 0, top: 10, bottom: 0 },
    roundMetric: (value) => Number.isFinite(value) ? Math.round(value * 100) / 100 : value,
    clamp: (value, min, max) => Math.max(min, Math.min(max, value)),
    setPointerCaptureSafe: (target, pointerId) => calls.captures.push({ target, pointerId }),
    releasePointerCaptureSafe: (target, pointerId) => calls.releases.push({ target, pointerId }),
    updateSceneTransform: (options) => calls.sceneTransforms.push(options),
    renderCanvas: (...args) => calls.renders.push(args),
  });
  return {
    calls,
    canvasScrollbarThumbX,
    canvasScrollbarThumbY,
    controller,
    el,
    scrollbarShellX,
    scrollbarShellY,
    state,
  };
}

test('canvas scrollbar bounds and metrics preserve viewport geometry', () => {
  const harness = createHarness();

  assert.deepEqual(harness.controller.canvasScrollbarWorldBounds(), {
    x: 0,
    y: 0,
    w: 1000,
    h: 800,
  });
  const metrics = harness.controller.canvasScrollbarMetrics('x');
  assert.equal(metrics.axis, 'x');
  assert.equal(metrics.scale, 2);
  assert.equal(metrics.viewportSize, 245);
  assert.equal(metrics.contentSize, 1000);
  assert.equal(metrics.range, 755);
  assert.equal(metrics.trackSize, 458);
  assert.equal(metrics.thumbSize, 112.21);
  assert.equal(metrics.thumbOffset, 22.9);

  const noPage = createHarness({ currentPage: null });
  assert.equal(noPage.controller.canvasScrollbarWorldBounds(), null);
  assert.equal(noPage.controller.canvasScrollbarMetrics('x'), null);
});

test('syncCanvasScrollbars writes horizontal and vertical track geometry', () => {
  const harness = createHarness();

  harness.controller.syncCanvasScrollbars();

  assert.equal(harness.el.canvasScrollbarX.hidden, false);
  assert.equal(harness.el.canvasScrollbarY.hidden, false);
  assert.deepEqual(harness.el.canvasScrollbarX.style.values, {
    '--canvas-scrollbar-x-left': '20px',
    '--canvas-scrollbar-x-width': '458px',
  });
  assert.equal(harness.canvasScrollbarThumbX.style.values['--canvas-scrollbar-x-thumb-left'], '22.9px');
  assert.equal(harness.canvasScrollbarThumbX.style.values['--canvas-scrollbar-x-thumb-width'], '112.21px');
  assert.deepEqual(harness.el.canvasScrollbarY.style.values, {
    '--canvas-scrollbar-y-top': '20px',
    '--canvas-scrollbar-y-height': '358px',
  });
});

test('large decoded iOS Components page keeps both thumbs bounded at a fitted camera', () => {
  const harness = createHarness({
    overlayBounds: { x: 0, y: 0, w: 32683, h: 10212 },
    pageBounds: { x: 0, y: 0, w: 32683, h: 10212 },
    state: {
      viewport: {
        pageId: '5:54',
        scale: 0.25,
        panX: -250,
        panY: -125,
      },
    },
  });

  const metricsX = harness.controller.canvasScrollbarMetrics('x');
  const metricsY = harness.controller.canvasScrollbarMetrics('y');

  assert.equal(metricsX.contentSize, 32683);
  assert.equal(metricsY.contentSize, 10212);
  assert.equal(metricsX.viewportSize, 1960);
  assert.equal(metricsY.viewportSize, 1560);
  assert.equal(metricsX.thumbSize, 44);
  assert.equal(metricsY.thumbSize, 54.69);
  assert.ok(metricsX.thumbOffset >= 0 && metricsX.thumbOffset <= metricsX.travel);
  assert.ok(metricsY.thumbOffset >= 0 && metricsY.thumbOffset <= metricsY.travel);
});

test('canvas scrollbar drag updates pan and preserves finish render flags', () => {
  const harness = createHarness();
  let prevented = 0;
  let stopped = 0;
  const startEvent = {
    target: {
      closest(selector) {
        return selector === '[data-canvas-scrollbar-thumb]' ? harness.canvasScrollbarThumbX : null;
      },
    },
    button: 0,
    pointerId: 7,
    clientX: 100,
    clientY: 40,
    preventDefault() {
      prevented += 1;
    },
    stopPropagation() {
      stopped += 1;
    },
  };

  assert.equal(harness.controller.beginCanvasScrollbarDrag(startEvent), true);
  assert.equal(harness.state.canvasScrollbarDrag.axis, 'x');
  assert.equal(harness.scrollbarShellX.classList.contains('is-dragging'), true);
  assert.deepEqual(harness.calls.captures, [{ target: harness.canvasScrollbarThumbX, pointerId: 7 }]);

  assert.equal(harness.controller.updateCanvasScrollbarDrag({
    pointerId: 7,
    clientX: 150,
    clientY: 40,
    preventDefault() {
      prevented += 1;
    },
    stopPropagation() {
      stopped += 1;
    },
  }), true);
  assert.equal(harness.state.viewport.panX, -318.34);
  assert.deepEqual(harness.calls.sceneTransforms, [{
    deferSceneRefresh: true,
    interactivePan: true,
    sceneRefreshDelayMs: 90,
  }]);

  assert.equal(harness.controller.finishCanvasScrollbarDrag({
    pointerId: 7,
    preventDefault() {
      prevented += 1;
    },
    stopPropagation() {
      stopped += 1;
    },
  }), true);
  assert.equal(harness.state.canvasScrollbarDrag, null);
  assert.equal(harness.scrollbarShellX.classList.contains('is-dragging'), false);
  assert.deepEqual(harness.calls.releases, [{ target: harness.canvasScrollbarThumbX, pointerId: 7 }]);
  assert.deepEqual(harness.calls.renders, [[false, {
    preserveSceneDocumentRaster: true,
    preservePendingSceneDocumentRaster: true,
    skipInspector: true,
  }]]);
  assert.equal(prevented, 3);
  assert.equal(stopped, 3);
});

test('window blur terminates scrollbar pointer ownership without document history', () => {
  const harness = createHarness();
  const startEvent = {
    target: {
      closest(selector) {
        return selector === '[data-canvas-scrollbar-thumb]' ? harness.canvasScrollbarThumbY : null;
      },
    },
    button: 0,
    pointerId: 12,
    clientX: 480,
    clientY: 100,
    preventDefault() {},
    stopPropagation() {},
  };

  assert.equal(harness.controller.beginCanvasScrollbarDrag(startEvent), true);
  assert.equal(harness.controller.finishCanvasScrollbarDrag(), true);
  assert.equal(harness.state.canvasScrollbarDrag, null);
  assert.equal(harness.scrollbarShellY.classList.contains('is-dragging'), false);
  assert.deepEqual(harness.calls.releases, [{
    target: harness.canvasScrollbarThumbY,
    pointerId: 12,
  }]);

  const blur = sourceBetween(
    "document.addEventListener('keyup', updateDevModeMeasurementModifier, true);",
    "document.addEventListener('keydown', handleEditorShortcutKeydown);",
  );

  assert.match(blur, /window\.addEventListener\('blur', \(\) => \{/);
  assert.match(blur, /cancelViewportNavigation\(\)/);
  assert.match(viewerSource, /function cancelViewportNavigation\(\)[\s\S]*?cancelViewportPanForFocusLoss\(\)/);
  assert.match(blur, /finishCanvasScrollbarDrag\(\)/);
  assert.doesNotMatch(blur, /pushDocumentNodeChangesHistorySnapshot|pushLocalHistorySnapshot|persistLocalScene|mirror.*Realtime/);
});
