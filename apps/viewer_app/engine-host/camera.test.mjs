import assert from 'node:assert/strict';
import test from 'node:test';

import {
  computeFitCameraToSceneBounds,
  computeZoomCameraAboutViewportPoint,
  handleNameFromCode,
  handleCodeFromName,
  projectWorldRectToViewport,
  resizeRectWithHandle,
  selectionHandleCodeForViewportPoint,
  selectionHandleEntries,
} from './camera.js';
import { SELECTION_STROKE_COLOR } from './constants.js';
import { constrainLineEndpointValues } from './geometry.js';
import { appendSelectionHandleCommands } from './renderer.js';
import { normalizeSceneSnapshot } from './snapshot.js';

test('aspect-locked mock resize covers both requested spans for wide and tall rectangles', () => {
  for (const [width, height, requestedWidth, requestedHeight, expectedWidth, expectedHeight] of [
    [300, 52, 151, 11, 151, 26.17],
    [300, 52, 151, 88, 507.69, 88],
    [52, 300, 11, 151, 26.17, 151],
    [52, 300, 88, 151, 88, 507.69],
  ]) {
    for (const handle of ['nw', 'ne', 'se', 'sw']) {
      const x = -225 + (handle.includes('w') ? width - requestedWidth : requestedWidth);
      const y = -355 + (handle.includes('n') ? height - requestedHeight : requestedHeight);
      const result = resizeRectWithHandle({ x: -225, y: -355, w: width, h: height }, handleCodeFromName(handle), x, y, { keepAspect: true });
      assert.equal(result.width, expectedWidth, `${handle} width`);
      assert.equal(result.height, expectedHeight, `${handle} height`);
      assert.ok(Math.abs((result.x + (handle.includes('w') ? result.width : 0)) - (-225 + (handle.includes('w') ? width : 0))) < 0.01);
      assert.ok(Math.abs((result.y + (handle.includes('n') ? result.height : 0)) - (-355 + (handle.includes('n') ? height : 0))) < 0.01);
    }
  }
});

test('fit camera centers bounds in the usable viewport', () => {
  const fit = computeFitCameraToSceneBounds(
    { viewportWidth: 1000, viewportHeight: 800 },
    { x: 100, y: 50, w: 400, h: 200 },
    { left: 20, top: 20, right: 0, bottom: 0 },
    20,
    30,
    40,
  );

  assert.deepEqual(fit, {
    fitScale: 2.35,
    panX: -215,
    panY: 32.5,
  });
});

test('fit camera can show a wide Figma page below the obsolete five percent floor', () => {
  const fit = computeFitCameraToSceneBounds(
    { viewportWidth: 976, viewportHeight: 843 },
    { x: 0, y: 0, w: 32_683, h: 10_212 },
    { left: 18, top: 18, right: 0, bottom: 0 },
    25,
    25,
    85,
  );

  assert.ok(fit.fitScale < 0.05);
  assert.ok(fit.fitScale >= 0.02);
});

test('mock world projection preserves Rust f32 rounding at negative half-cent camera values', () => {
  const projected = projectWorldRectToViewport(
    { panX: -1860, panY: -2869.995, zoom: 1 },
    { x: 0, y: 0, w: 702, h: 398 },
    { x: 0, y: 0, w: 702, h: 398 },
  );

  assert.deepEqual(projected, {
    x: -1860,
    y: -2870,
    width: 702,
    height: 398,
  });
});

test('mock cursor zoom preserves Rust f32 camera boundaries on large canvases', () => {
  const projected = computeZoomCameraAboutViewportPoint(
    {
      zoom: 0.33333334,
      panX: -100_000_000,
      panY: -100_000_000,
    },
    2.66666672,
    1039.75,
    777.125,
    0.25,
    { left: 240.25, top: 48.5, right: 0, bottom: 0 },
  );

  assert.deepEqual(projected, {
    scale: 2.6666667461395264,
    panX: -800007552,
    panY: -800005440,
  });
});

test('cursor zoom clamps at both limits and keeps rapid reversals anchored', () => {
  const insets = { left: 240.25, top: 48.5, right: 0, bottom: 0 };
  const pointer = { x: 1039.75, y: 777.125 };
  const initial = {
    zoom: 0.33333334,
    panX: -100_000,
    panY: 3750.25,
  };
  const anchor = {
    x: (pointer.x - (initial.panX + insets.left)) / initial.zoom,
    y: (pointer.y - (initial.panY + insets.top)) / initial.zoom,
  };
  let camera = { ...initial };

  for (let index = 0; index < 100; index += 1) {
    for (const factor of [1.03125, 1 / 1.03125]) {
      const projected = computeZoomCameraAboutViewportPoint(
        {
          zoom: camera.zoom,
          panX: camera.panX + insets.left,
          panY: camera.panY + insets.top,
        },
        camera.zoom * factor,
        pointer.x,
        pointer.y,
        0.25,
        insets,
      );
      camera = {
        zoom: projected.scale,
        panX: projected.panX,
        panY: projected.panY,
      };
    }
  }

  const anchoredScreen = {
    x: anchor.x * camera.zoom + camera.panX + insets.left,
    y: anchor.y * camera.zoom + camera.panY + insets.top,
  };
  assert.ok(Math.abs(anchoredScreen.x - pointer.x) < 0.001);
  assert.ok(Math.abs(anchoredScreen.y - pointer.y) < 0.001);

  const max = computeZoomCameraAboutViewportPoint(
    {
      zoom: camera.zoom,
      panX: camera.panX + insets.left,
      panY: camera.panY + insets.top,
    },
    1000,
    pointer.x,
    pointer.y,
    0.25,
    insets,
  );
  const min = computeZoomCameraAboutViewportPoint(
    {
      zoom: camera.zoom,
      panX: camera.panX + insets.left,
      panY: camera.panY + insets.top,
    },
    -1,
    pointer.x,
    pointer.y,
    0.25,
    insets,
  );
  assert.equal(max.scale, 256);
  assert.equal(min.scale, Math.fround(0.02));
});

test('line constraint projects onto the nearest octant instead of preserving radial length', () => {
  assert.deepEqual(constrainLineEndpointValues(0, 0, 150, 80), { x: 115, y: 115 });
  assert.deepEqual(constrainLineEndpointValues(0, 0, 10, 2), { x: 10, y: 0 });
});

test('scene snapshots normalize a custom selection color and preserve the blue default', () => {
  const custom = normalizeSceneSnapshot({
    bounds: { x: 0, y: 0, w: 100, h: 100 },
    selectedStrokeColor: [1.4, 0.25, -0.2, 1],
  });
  const fallback = normalizeSceneSnapshot({ bounds: { x: 0, y: 0, w: 100, h: 100 } });

  assert.deepEqual(custom.selectedStrokeColor, [1, 0.25, 0, 1]);
  assert.deepEqual(fallback.selectedStrokeColor, SELECTION_STROKE_COLOR);
});

test('selection handles use the snapshot-owned stroke color', () => {
  const commands = [];
  const purple = [0.5922, 0.2784, 1, 1];

  appendSelectionHandleCommands(commands, { x: 10, y: 20, w: 80, h: 40 }, 1, 'corners', purple);

  const strokeCommands = commands.filter((command) => command.kind === 'fillRect');
  assert.ok(strokeCommands.length > 0);
  assert.ok(strokeCommands.every((command) => command.color === purple));
});

test('compressed far-zoom selection chrome resolves the nearest handle instead of source order', () => {
  const selectedRect = { x: 1532, y: -1616, w: 1945, h: 168 };
  const bounds = { x: -3517, y: -1616, w: 6994, h: 2845.88 };
  const camera = { zoom: 0.02, panX: 540, panY: 360 };

  for (const [expectedCode, worldX, worldY] of selectionHandleEntries(selectedRect)) {
    const viewportX = ((worldX - bounds.x) * camera.zoom) + camera.panX;
    const viewportY = ((worldY - bounds.y) * camera.zoom) + camera.panY;
    const actualCode = selectionHandleCodeForViewportPoint(
      camera,
      selectedRect,
      true,
      viewportX,
      viewportY,
      6,
      bounds,
      'all',
    );
    assert.equal(
      handleNameFromCode(actualCode),
      handleNameFromCode(expectedCode),
      `exact ${handleNameFromCode(expectedCode)} center must keep its identity`,
    );
  }
});

test('far-out vertical and horizontal compression preserves corner direction', () => {
  const bounds = { x: -3517, y: -1616, w: 6994, h: 2845.88 };
  const cases = [
    {
      rect: { x: 1532, y: -1616, w: 1945, h: 168 },
      camera: { zoom: 0.02, panX: 540, panY: 360 },
      handles: ['sw', 'se'],
    },
    {
      rect: { x: 1638.32, y: -1264, w: 178.13, h: 223.44 },
      camera: { zoom: 0.02, panX: 540, panY: 360 },
      handles: ['ne', 'e', 'se'],
    },
  ];

  for (const { rect, camera, handles } of cases) {
    for (const expectedHandle of handles) {
      const [, worldX, worldY] = selectionHandleEntries(rect)
        .find(([code]) => handleNameFromCode(code) === expectedHandle);
      const actualCode = selectionHandleCodeForViewportPoint(
        camera,
        rect,
        true,
        ((worldX - bounds.x) * camera.zoom) + camera.panX,
        ((worldY - bounds.y) * camera.zoom) + camera.panY,
        6,
        bounds,
      );
      assert.equal(handleNameFromCode(actualCode), expectedHandle);
    }
  }
});
