import test from 'node:test';
import assert from 'node:assert/strict';
import {
  resizeGrip,
  resizeGripPoint,
  resizePointerPosition,
  transformPointerSample,
  transformReleaseNeedsUpdate,
  reconcileResizeChildren,
} from './canvas-transform-gesture-utils.js';
import {
  materializeAxisAlignedResizeFlips,
  resizeAffineRecordFromWorldPoint,
} from './multi-selection-transform-utils.js';
import { snapMoveDeltaToPixelGrid } from './canvas-snapping-utils.js';

const box = { x: 10, y: 20, width: 100, height: 50 };
const point = (worldX, worldY) => ({ worldX, worldY });

test('an off-center grab tracks the displacement in world units on every edge', () => {
  for (const [handle, x, y] of [
    ['nw', 10, 20], ['n', 60, 20], ['ne', 110, 20], ['e', 110, 45],
    ['se', 110, 70], ['s', 60, 70], ['sw', 10, 70], ['w', 10, 45],
  ]) {
    const press = point(x - 4, y + 3);
    const grip = resizeGrip(box, handle, press);
    assert.deepEqual(resizeGripPoint(grip, press), point(x, y));
    assert.deepEqual(resizeGripPoint(grip, point(x - 3.75, y + 2.5)), point(x + 0.25, y - 0.5));
  }
});

test('connectors follow the grabbed endpoint even when the line slopes upward', () => {
  const grip = resizeGrip(box, 'end', point(108, 23), { x: 110, y: 20 });
  assert.deepEqual(resizeGripPoint(grip, point(112, 22)), point(114, 19));
});

test('rotated, reflected and sheared edges follow their local axes', () => {
  for (const record of [
    materializeAxisAlignedResizeFlips({ ...box, flipHorizontal: true }),
    { ...box, affineTransformOwned: true, absoluteTransform: {
      m00: 0, m01: -1, m02: 60, m10: 1, m11: 0.25, m12: 20,
    } },
  ]) {
    const m = record.absoluteTransform;
    const press = point(m.m02 + m.m00 * 96 + m.m01 * 15, m.m12 + m.m10 * 96 + m.m11 * 15);
    const grip = resizeGrip(record, 'e', press);
    assert.equal(grip.projected, true);
    const move = resizeGripPoint(grip, point(press.worldX + m.m00, press.worldY + m.m10));
    const next = resizeAffineRecordFromWorldPoint(record, 'e', move);
    assert.equal(next.width, 101);
    assert.equal(next.height, 50);
    assert.equal(next.absoluteTransform.m02, m.m02);
    assert.equal(next.absoluteTransform.m12, m.m12);
    const centered = resizeAffineRecordFromWorldPoint(record, 'e', move, { fromCenter: true, keepAspect: true });
    assert.equal(centered.width, 102);
    assert.equal(centered.height, 51);
  }
});

test('disabling resize flips clamps the moving edge in local space and keeps the anchor', () => {
  const record = materializeAxisAlignedResizeFlips({ ...box, flipHorizontal: true });
  const clamped = resizeAffineRecordFromWorldPoint(record, 'e', point(130, 45), {
    flipObjectsWhileResizing: false, minSize: 1,
  });
  assert.equal(clamped.width, 1);
  assert.equal(clamped.absoluteTransform.m00, -1);
  assert.equal(clamped.absoluteTransform.m02, 110);
  const crossed = resizeAffineRecordFromWorldPoint(record, 'e', point(130, 45));
  assert.equal(crossed.width, 20);
  assert.equal(crossed.absoluteTransform.m00, 1);
});

test('release supplies missing movement or a late modifier without replaying identical input', () => {
  const resize = { startClientX: 120, startClientY: 64 };
  const press = { clientX: 120, clientY: 64, shiftKey: false };
  const move = { ...press, clientX: 150 };
  assert.equal(transformReleaseNeedsUpdate(resize, press), false);
  assert.equal(transformReleaseNeedsUpdate(resize, move), true);
  resize.lastPointer = transformPointerSample(move);
  assert.equal(transformReleaseNeedsUpdate(resize, move), false);
  assert.equal(transformReleaseNeedsUpdate(resize, { ...move, shiftKey: true }), true);
  assert.equal(transformReleaseNeedsUpdate(resize, press), true);
  assert.equal(transformReleaseNeedsUpdate(resize, {}), false);
});

test('ignoring constraints restores children affected by the previous preview exactly once', () => {
  for (const multiResize of [false, true]) {
    const child = { id: 'a', x: 17, y: 3 };
    const snapshots = new Map([[child.id, child]]);
    const resize = { multiResize, [multiResize ? 'resizeBranchSnapshots' : 'constraintResizeBranchSnapshots']: snapshots };
    reconcileResizeChildren(resize, [{ nodeId: 'a', node: { ...child, x: 43 } }]);
    assert.deepEqual(reconcileResizeChildren(resize, []), [{ nodeId: 'a', node: child }]);
    assert.deepEqual(reconcileResizeChildren(resize, []), []);
  }
});

test('pixel snapping leaves an untouched fractional axis and a zero movement intact', () => {
  const origin = { x: 4.125, y: 0.375 };
  for (const options of [{ enabled: true }, { force: true }]) {
    assert.deepEqual(snapMoveDeltaToPixelGrid(origin, 2, 0, options),
      { dx: 1.875, dy: 0, snappedX: true, snappedY: false });
    assert.deepEqual(snapMoveDeltaToPixelGrid(origin, -0.000001, 0, options),
      { dx: 0, dy: 0, snappedX: false, snappedY: false });
  }
});

test('resize projects from the press without reading a moving root, then follows camera auto-pan', () => {
  const grip = resizeGrip(box, 'se', point(108, 68));
  const camera = { scale: 2, panX: -16, panY: 10 };
  const drag = { startClientX: 200, startClientY: 146, pressCamera: { ...camera }, grip };
  const move = { clientX: 201, clientY: 150 };
  assert.deepEqual(resizePointerPosition(drag, move, camera, () => assert.fail('unnecessary layout read')),
    point(110.5, 72));
  camera.panX -= 40;
  assert.deepEqual(resizePointerPosition(drag, move, camera, (x, y) => point((x-camera.panX)/2, (y-camera.panY)/2)),
    point(130.5, 72));
});

test('dragging a corner horizontally inside the top edge band cannot auto-pan vertically', async () => {
  const { readFileSync } = await import('node:fs');
  const { viewerFunctionSource } = await import('./viewer-function-test-support.mjs');
  const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
  const state = { nodeResize: { startClientX: 1143, startClientY: 47, handle: 'ne' } };
  const rect = { left: 240, top: 0, right: 1630, bottom: 820, width: 1390, height: 820 };
  const functions = ['interactionEdgeAutoPanDeltaForClientPoint', 'interactionEdgeAutoPanRequiresViewportExit',
    'interactionEdgeAutoPanDisabledForCurrentInteraction', 'constrainMoveDeltaWithEvent', 'resizeSnapAxesForHandle'];
  const delta = Function('state', 'el', 'CONST', 'interactionEdgeAutoPanVelocity',
    functions.map(name => viewerFunctionSource(source, name)).join('\n') + '\nreturn interactionEdgeAutoPanDeltaForClientPoint;')(
    state, { sceneStage: { getBoundingClientRect: () => rect } },
    { INTERACTION_EDGE_AUTOPAN_MARGIN_PX: 56, MOVE_MARQUEE_DRAG_THRESHOLD_PX: 4 }, () => 1,
  );
  for (const y of [47, 46, 50]) assert.equal(delta(1111, y, 16), null);
  assert.deepEqual(delta(1111, 38, 16), { deltaX: 0, deltaY: -1 });
  state.nodeResize.handle = 'e';
  assert.equal(delta(1111, 38, 16), null);
  assert.deepEqual(delta(1625, 38, 16), { deltaX: 1, deltaY: 0 });
  state.nodeDrag = state.nodeResize;
  state.nodeResize = null;
  state.interactionEdgeAutoPan = { shiftKey: true };
  assert.equal(delta(1111, 38, 16), null);
});
