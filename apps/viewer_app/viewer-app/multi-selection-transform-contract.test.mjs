import { transformPointerSample } from './canvas-transform-gesture-utils.js';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { build, transform } from 'esbuild';
import { parseAst } from 'rolldown/parseAst';
import { createInspectorPositionScalarWriter } from './inspector-position-native-commands.js';
import { createInspectorPositionTransaction } from './inspector-position-transaction.js';
import { createInspectorPositionReactAdapter } from './inspector-position-react-adapter.js';
import { createPositionTestPresentation } from '../inspector/inspector-position-react-test-support.mjs';
import { resizeAffineRecordFromWorldPoint, resizeSelectionRootRecords, rotateAffineRecord, rotateSelectionRootRecords, snapAspectResizeRecordToPixelGrid, storedRotationDeltaFromPointerAngles } from './multi-selection-transform-utils.js';
import * as transformUtils from './multi-selection-transform-utils.js';
import { isFigmaNativeLineNode, nativeLineWorldEndpoints, rotateNativeLineRecord } from './native-line-geometry-utils.js';
import { selectionAffineGeometry } from './selection-hit-geometry.js';

const viewerSource = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');

function sourceBetween(start, end) {
  const startIndex = viewerSource.indexOf(start);
  const endIndex = viewerSource.indexOf(end, startIndex + start.length);
  assert.notEqual(startIndex, -1, `missing source marker: ${start}`);
  assert.notEqual(endIndex, -1, `missing source marker: ${end}`);
  return viewerSource.slice(startIndex, endIndex);
}

test('host-free aspect resize uses the same larger scale and preserves its fixed anchor', () => {
  const context = vm.createContext({
    state: { flipObjectsWhileResizing: true },
    CONST: { DOCUMENT_RESIZE_MIN_SIZE: 1 },
    canvasMathHost: () => null,
    roundMetric: (value) => Math.round(value * 100) / 100,
  });
  const resize = vm.runInContext(sourceBetween('function resizeRectWithModifiers(', 'function nodeSupportsDocumentResizeHandles(') + '\nresizeRectWithModifiers', context);
  const result = resize({ x: 0, y: 0, width: 300, height: 52 }, 'se', { worldX: 151, worldY: 88 }, { keepAspect: true });
  assert.equal(result.width, 507.69);
  assert.equal(result.height, 88);
  assert.equal(result.x, 0);
  assert.equal(result.y, 0);
  const crossed = resize({ x: 0, y: 0, width: 300, height: 52 }, 'se', { worldX: -151, worldY: -88 }, { keepAspect: true });
  assert.equal(crossed.width, 507.69);
  assert.equal(crossed.height, 88);
  assert.equal(crossed.flippedHorizontal, true);
  assert.equal(crossed.flippedVertical, true);
  assert.ok(Math.abs(crossed.x + crossed.width) < 0.01, 'crossed opposite X anchor');
  assert.ok(Math.abs(crossed.y + crossed.height) < 0.01, 'crossed opposite Y anchor');
  for (const handle of ['nw', 'ne', 'se', 'sw']) {
    for (const signX of [-1, 1]) {
      for (const signY of [-1, 1]) {
        const anchorX = handle.includes('w') ? 300 : 0;
        const anchorY = handle.includes('n') ? 52 : 0;
        const next = resize({ x: 0, y: 0, width: 300, height: 52 }, handle, {
          worldX: anchorX + (handle.includes('w') ? -1 : 1) * signX * 151,
          worldY: anchorY + (handle.includes('n') ? -1 : 1) * signY * 88,
        }, { keepAspect: true });
        assert.equal(next.width, 507.69);
        assert.equal(next.height, 88);
        assert.equal(next.flippedHorizontal, signX < 0);
        assert.equal(next.flippedVertical, signY < 0);
        assert.ok(Math.abs(next.x + ((handle.includes('w') !== (signX < 0)) ? next.width : 0) - anchorX) < 0.01);
        assert.ok(Math.abs(next.y + ((handle.includes('n') !== (signY < 0)) ? next.height : 0) - anchorY) < 0.01);
      }
    }
  }
});

test('actual document resize applies pixel rounding after aspect geometry in affine and fallback paths', () => {
  const context = vm.createContext({
    state: { flipObjectsWhileResizing: true },
    CONST: { DOCUMENT_RESIZE_MIN_SIZE: 1 },
    canvasMathHost: () => null,
    roundMetric: (value) => Math.round(value * 100) / 100,
    isAspectRatioLocked: (node) => node.proportionsConstrained === true,
    normalizedNativeToolGeometryNode: (node) => node,
    nodeWithGeneratedRoundedRectPath: (node) => node,
    resizeAffineRecordFromWorldPoint, snapAspectResizeRecordToPixelGrid,
    materializeAxisAlignedResizeFlips: transformUtils.materializeAxisAlignedResizeFlips,
  });
  const resize = vm.runInContext(
    sourceBetween('function resizeRectWithModifiers(', 'function nodeSupportsDocumentResizeHandles(')
      + sourceBetween('function resizeNodeRecord(', 'function normalizedNodeConstraintValue(')
      + '\nresizeNodeRecord', context);
  for (const affine of [false, true]) {
    const source = { type: 'RECTANGLE', x: -225, y: -355, width: 300, height: 52,
      proportionsConstrained: true, affineTransformOwned: affine, localWidth: 300, localHeight: 52,
      absoluteTransform: { m00: 1, m01: 0, m02: -225, m10: 0, m11: 1, m12: -355 } };
    const point = { worldX: -74, worldY: -267 };
    const result = resize(source, 'se', point, { snapDimensionsToPixelGrid: true });
    assert.equal(result.width, 508);
    assert.equal(result.height, 88);
    assert.equal(result.x, -225);
    assert.equal(result.y, -355);
    assert.equal(resize(source, 'se', point, {}).width, 507.69);
    assert.equal(resize({ ...source, proportionsConstrained: false }, 'se', point, { snapDimensionsToPixelGrid: true }).width, 151);
  }
});

test('legacy crossed resize publishes one reflected matrix for paint, Inspector and the next handle', () => {
  const context = vm.createContext({
    ...transformUtils,
    state: { flipObjectsWhileResizing: true },
    CONST: { DOCUMENT_RESIZE_MIN_SIZE: 1 },
    canvasMathHost: () => null,
    roundMetric: (value) => Math.round(value * 100) / 100,
    isAspectRatioLocked: () => false,
    isNativeToolDocumentNode: () => true,
    isFigmaNativeLineNode,
    currentPage: () => null,
    nativeDocumentLocalPosition: (_parentId, _owner, x, y) => ({ x, y }),
    nodeWithGeneratedRoundedRectPath: (node) => node,
  });
  const resize = vm.runInContext(
    sourceBetween('function normalizedNativeToolGeometryNode(', 'function selectedDocumentDragRootIdsForNode(')
      + sourceBetween('function resizeRectWithModifiers(', 'function nodeSupportsDocumentResizeHandles(')
      + sourceBetween('function resizeNodeRecord(', 'function normalizedNodeConstraintValue(')
      + '\nresizeNodeRecord', context);
  const source = { id: 'legacy', type: 'RECTANGLE', nativeToolKind: 'rectangle',
    x: -225, y: -355, width: 300, height: 52, rotation: 0,
    localWidth: 300, localHeight: 52, affineTransformOwned: false,
    cornerRadii: { topLeft: 20, topRight: 0, bottomRight: 0, bottomLeft: 0 },
    absoluteTransform: { m00: 1, m01: 0, m02: -225, m10: 0, m11: 1, m12: -355 } };
  const original = JSON.stringify(source);
  for (const [handle, point, width, height, sx, sy] of [
    ['e', { worldX: -326, worldY: -329 }, 101, 52, -1, 1],
    ['s', { worldX: -75, worldY: -391 }, 300, 36, 1, -1],
    ['se', { worldX: -326, worldY: -391 }, 101, 36, -1, -1],
  ]) {
    const result = resize(source, handle, point);
    assert.equal(result.rotation, sx < 0 ? 180 : 0, 'Inspector must describe the painted horizontal axis');
    assert.equal(result.affineTransformOwned, true, 'next resize needs the same signed basis as paint');
    assert.equal(result.width, width);
    assert.equal(result.height, height);
    assert.equal(result.flipHorizontal, false, 'reflection must not be applied twice');
    assert.equal(result.flipVertical, false);
    assert.deepEqual(result.cornerRadii, source.cornerRadii, 'keep authored corners in their local space');
    const geometry = selectionAffineGeometry(result);
    assert.equal(geometry.matrix.m00, sx);
    assert.equal(geometry.matrix.m11, sy);
    assert.equal(geometry.matrix.m02, source.x, 'the fixed local origin is not the AABB minimum');
    assert.equal(geometry.matrix.m12, source.y);
    assert.equal(geometry.corners[0].x, source.x);
    assert.equal(geometry.corners[0].y, source.y);
    // The original east handle is now physically left. A second gesture must
    // extend that edge, without reflecting the corner back or moving the right edge.
    if (handle === 'e') {
      const next = resize(result, 'e', { worldX: -369, worldY: -329 });
      assert.equal(next.width, 144);
      assert.equal(next.x, -369);
      assert.equal(next.rotation, 180);
      assert.deepEqual(selectionAffineGeometry(next).corners[0], { x: -225, y: -355 });
    }
  }
  const reversed = resize(source, 'se', { worldX: 75, worldY: -303 });
  assert.equal(reversed.rotation, 0);
  assert.equal(reversed.affineTransformOwned, false, 'reversal keeps the uncrossed source convention');
  assert.equal(JSON.stringify(source), original, 'never mutate the pointer-down history record');
});

test('resize cancellation replaces retained native geometry before any restored publication paints it', () => {
  const source = { id: 'legacy', x: -225, y: -355, width: 300, height: 52, rotation: 0 };
  const crossed = { ...source, x: -326, width: 101, rotation: 180, affineTransformOwned: true };
  let retained = crossed;
  const published = [];
  const state = { nodeResize: { pointerId: 7, nodeId: source.id, selectionNodeId: source.id,
    localStyleLiveGeometry: true, snapshot: source, lastPresentedRecord: crossed }, selectedId: source.id };
  const context = vm.createContext({ state, el: { sceneStage: { style: {} } }, nodeById: new Map([[source.id, source]]),
    releasePointerCaptureSafe() {}, clearAndSyncSmartGuides() {},
    nativeToolGeometryPreviewNode: () => retained,
    setNativeToolGeometryPreviewNode: (node) => { retained = node; return node; },
    cloneNodeRecord: (node) => structuredClone(node),
    syncNativeToolLiveGeometryRecordsFast: (_entries, options) => {
      published.push({ retained: structuredClone(retained), record: options.presentationRecord, previous: options.previousRecord });
    },
    refreshAfterNodeMutation() {}, restoreLocalHistoryCursor() {},
    endInspectorMutationPreview: () => { retained = null; },
    renderInspector() {}, renderQuickToolbar() {}, renderCanvas() {}, updateInspectorGeometryPreviewForNode() {},
  });
  const cancel = vm.runInContext(sourceBetween('function cancelNodeResize(', 'function updateNodeResize(') + '\ncancelNodeResize', context);
  assert.equal(cancel({ pointerId: 7 }), true);
  assert.equal(published.length, 1);
  assert.deepEqual(published[0].retained, source, 'canvas and chrome must consume the restored owner during Cancel');
  assert.deepEqual(published[0].record, source);
  assert.equal(published[0].previous, crossed);
  assert.equal(retained, null);
  assert.equal(state.nodeResize, null);
});

test('decoded resize cancellation publishes the restored record after retiring its preview', () => {
  const source = { id: 'decoded', x: -225, y: -355, width: 300, height: 52, rotation: 0 };
  const crossed = { ...source, x: -326, width: 101, rotation: 180, affineTransformOwned: true };
  const nodes = new Map([[source.id, crossed]]);
  const publications = [];
  let preview = crossed;
  const state = { nodeResize: { pointerId: 7, nodeId: source.id, selectionNodeId: source.id,
    localStyleLiveGeometry: false, snapshot: source }, selectedId: source.id };
  const context = vm.createContext({ state, el: { sceneStage: { style: {} } }, nodeById: nodes,
    releasePointerCaptureSafe() {}, clearAndSyncSmartGuides() {},
    cloneNodeRecord: (node) => structuredClone(node), withLocalHistorySuppressed: (fn) => fn(),
    syncNodeRecord: (id, node) => nodes.set(id, node),
    refreshAfterNodeMutation() {}, restoreLocalHistoryCursor() {},
    endInspectorMutationPreview: () => { preview = null; },
    renderInspector() {}, renderQuickToolbar() {}, renderCanvas() {}, updateInspectorGeometryPreviewForNode() {},
    publishImmediateDocumentPresentation: (publication) => { assert.equal(preview, null); publications.push(publication); },
  });
  const cancel = vm.runInContext(sourceBetween('function cancelNodeResize(', 'function updateNodeResize(') + '\ncancelNodeResize', context);
  assert.equal(cancel({ pointerId: 7 }), true);
  assert.equal(publications.length, 1, 'cached Inspector and selection must receive a terminal publication');
  assert.equal(publications[0].previousRecord, crossed);
  assert.deepEqual(publications[0].record, source);
  assert.equal(publications[0].phase, 'cancel');
});

test('a resize returning to its source geometry restores the whole record through cancellation', () => {
  const source = { id: 'legacy', width: 300, height: 52, vectorPaths: [{ svgPath: 'authored path' }] };
  let restored = false;
  const context = vm.createContext({
    state: { nodeResize: { pointerId: 8, active: true, changed: true, localStyleLiveGeometry: true, snapshot: source } },
    releasePointerCaptureSafe() {}, el: { sceneStage: { style: {} } },
    nativeToolGeometryPreviewNode: () => ({ ...source, vectorPaths: [{ svgPath: 'equivalent generated path' }] }),
    nodeRecordGeometryChanged: () => false,
    cancelNodeResize: (event) => { assert.equal(event.pointerId, 8); restored = true; return true; },
    clearAndSyncSmartGuides() {}, publishImmediateDocumentPresentation() {}, restoreLocalHistoryCursor() {},
    endInspectorMutationPreview() {}, renderInspector() {}, renderQuickToolbar() {}, renderCanvas() {},
  });
  const finish = vm.runInContext(sourceBetween('function finishNodeResize(', 'function rotatedNodeRecord(') + '\nfinishNodeResize', context);
  assert.equal(finish({ pointerId: 8 }), true);
  assert.equal(restored, true, 'a geometry no-op must not silently rewrite authored vector paths');
});

test('a persisted aspect lock bypasses independent pointer-axis object snapping like Shift', () => {
  let cleared = 0;
  const context = vm.createContext({
    clearAndSyncSmartGuides: () => { cleared += 1; },
    isAspectRatioLocked: (node) => node?.proportionsConstrained === true,
  });
  const start = viewerSource.indexOf('function resizePointWithSnap(');
  const end = viewerSource.indexOf('\n    function ', start + 10);
  assert.ok(start >= 0 && end > start);
  const snap = vm.runInContext(viewerSource.slice(start, end) + '\nresizePointWithSnap', context);
  const point = { worldX: -74, worldY: -344 };
  assert.equal(snap({ snapshot: { proportionsConstrained: true } }, point, {}), point);
  assert.equal(snap({ snapshot: {} }, point, { keepAspect: true }), point);
  assert.equal(cleared, 2);
});

function pointerRotationHarness(records, { startAngle = 0, center = { x: 50, y: 50 } } = {}) {
  const nodeById = new Map(records.map((record) => [record.id, structuredClone(record)]));
  const snapshot = structuredClone(records[0]);
  const state = { nodeRotate: {
    pointerId: 7, active: true, center, startAngle, startRotation: snapshot.rotation || 0,
    snapshot, nodeId: snapshot.id, multiRotate: records.length > 1,
    rotationBranchSnapshots: new Map(records.map((record) => [record.id, structuredClone(record)])),
    rotationRootIds: records.map((record) => record.id),
  } };
  const noop = () => {};
  const context = {
    state, nodeById, transformPointerSample, CONST: { DOCUMENT_RESIZE_MIN_SIZE: 0.01, DOCUMENT_ROTATION_SNAP_DEGREES: 15 },
    roundMetric: (value) => Math.round(value * 1000000) / 1000000,
    normalizeRotationDegrees: (value) => ((value % 360) + 360) % 360,
    rotateAffineRecord, rotateSelectionRootRecords, storedRotationDeltaFromPointerAngles,
    isFigmaNativeLineNode, nativeLineWorldEndpoints, rotateNativeLineRecord,
    cloneNodeRecord: structuredClone,
    isNativeToolDocumentNode: (record) => Boolean(record.nativeToolKind),
    currentPage: () => ({ id: 'qa' }),
    nativeDocumentLocalPosition: (_parent, _owner, x, y) => ({ x, y }),
    nativeLineStrokeVectorPaths: () => [],
    nativeLineMetricsFromBox: () => null,
    nodeWithGeneratedRoundedRectPath: (record) => record,
    scenePointFromClient: (worldX, worldY) => ({ worldX, worldY }),
    nodeRecordRotationChanged: (before, after) => before.rotation !== after.rotation,
    documentRecordsEquivalent: (before, after) => JSON.stringify(before) === JSON.stringify(after),
    syncSelectedNodeFast: (mutate) => { const next = mutate(); nodeById.set(next.id, next); return next; },
    syncNodeBranchRecordsFast: (entries) => { entries.forEach(({ nodeId, node }) => nodeById.set(nodeId, node)); return true; },
    pushLocalHistorySnapshot: noop, renderCanvas: noop,
    renderInteractiveInspectorPreviewLayer: noop, syncInteractiveInspectorSourceVisibility: noop,
    updateInspectorPreviewChrome: noop, updateInspectorGeometryPreviewForNode: noop,
    scheduleInspectorMutationHardRefresh: noop,
  };
  vm.createContext(context);
  const update = vm.runInContext([
    sourceBetween('function angleDegreesFromCenter(', 'function normalizedSnapRect('),
    sourceBetween('function rotatedNodeRecord(', 'function startNodeRotate('),
    sourceBetween('function normalizedNativeToolGeometryNode(', 'function selectedDocumentDragRootIdsForNode('),
    sourceBetween('function updateNodeRotate(event)', 'function finishNodeRotate(event)'),
    'updateNodeRotate',
  ].join('\n'), context);
  return {
    at(angle, shiftKey = false) {
      const radians = angle * Math.PI / 180;
      update({ pointerId: 7, clientX: center.x + Math.cos(radians) * 100, clientY: center.y + Math.sin(radians) * 100, shiftKey });
      return [...nodeById.values()];
    },
  };
}

function rotationFixture(id = 'rect', x = 70) {
  return { id, type: 'RECTANGLE', nativeToolKind: 'rectangle', x, y: 40, width: 20, height: 20, localWidth: 20, localHeight: 20, rotation: 0,
    absoluteTransform: { m00: 1, m01: 0, m02: x, m10: 0, m11: 1, m12: 40 } };
}

function assertClose(actual, expected, message) {
  assert.ok(Math.abs(actual - expected) < 0.001, `${message}: ${actual} != ${expected}`);
}

test('actual canvas rotation projects single shapes along the pointer instead of the inverse angle', () => {
  for (const source of [rotationFixture(), { id: 'plain', type: 'RECTANGLE', x: 70, y: 40, width: 20, height: 20, rotation: 0 }]) {
    for (const angle of [-13.22, 22, -179]) {
      const [node] = pointerRotationHarness([source]).at(angle);
      const radians = node.absoluteTransform
        ? Math.atan2(node.absoluteTransform.m10, node.absoluteTransform.m00)
        : node.rotation * Math.PI / 180;
      assertClose(Math.sin(radians), Math.sin(angle * Math.PI / 180), 'painted axis follows the pointer');
    }
  }
  const [snapped] = pointerRotationHarness([rotationFixture()]).at(-22, true);
  assertClose(snapped.rotation, 345, 'Shift snap retains the pointer direction');
  const [line] = pointerRotationHarness([{ id: 'line', type: 'LINE', nativeToolKind: 'line', x: 0, y: 0, width: 100, height: 0, rotation: 0 }]).at(-22);
  assertClose(line.rotation, 22, 'native lines retain their opposite record convention');
});

test('mixed canvas rotation moves root centers and painted axes in the same direction', () => {
  const line = { id: 'line', type: 'LINE', nativeToolKind: 'line', x: 10, y: 50, width: 20, height: 0, rotation: 0 };
  const [rect, rotatedLine] = pointerRotationHarness([rotationFixture(), line]).at(-90);
  const matrix = rect.absoluteTransform;
  assertClose(matrix.m10, -1, 'rectangle axis points upward');
  assertClose(matrix.m02 + matrix.m00 * 10 + matrix.m01 * 10, 50, 'rectangle center x');
  assertClose(matrix.m12 + matrix.m10 * 10 + matrix.m11 * 10, 20, 'rectangle center y');
  const ends = nativeLineWorldEndpoints(rotatedLine);
  assertClose((ends.start.x + ends.end.x) / 2, 50, 'line center x');
  assertClose((ends.start.y + ends.end.y) / 2, 80, 'line center y');
  assert.ok(ends.end.y < ends.start.y, 'line axis points upward with the rectangle');
});

test('actual Inspector quarter turns rotate root centers and axes clockwise together', () => {
  const records = [rotationFixture(), { id: 'line', type: 'LINE', nativeToolKind: 'line', x: 10, y: 50, width: 20, height: 0, rotation: 0 }];
  const nodeById = new Map(records.map((node) => [node.id, structuredClone(node)]));
  const noop = () => {};
  const context = {
    Map, nodeById, selectionAffineGeometry, CONST: { DOCUMENT_RESIZE_MIN_SIZE: 0.01 },
    roundMetric: (value) => Math.round(value * 100) / 100,
    roundScaleMetric: (value) => Math.round(value * 1000000) / 1000000,
    normalizeRotationDegrees: (value) => ((value % 360) + 360) % 360,
    isFigmaNativeLineNode, nativeLineWorldEndpoints, rotateNativeLineRecord, rotateSelectionRootRecords,
    isNativeToolDocumentNode: (record) => Boolean(record.nativeToolKind),
    nativeDocumentLocalPosition: (_parent, _owner, x, y) => ({ x, y }),
    nativeLineStrokeVectorPaths: () => [], nativeLineMetricsFromBox: () => null,
    nodeWithGeneratedRoundedRectPath: (node) => node,
    currentPage: () => ({ id: 'qa' }),
    selectedInspectorSelectionModel: () => ({ rootEntries: [...nodeById.values()].map((node) => {
      const ends = isFigmaNativeLineNode(node) ? nativeLineWorldEndpoints(node) : null;
      const worldRect = ends ? {
        x: Math.min(ends.start.x, ends.end.x), y: Math.min(ends.start.y, ends.end.y),
        width: Math.abs(ends.end.x - ends.start.x), height: Math.abs(ends.end.y - ends.start.y),
      } : selectionAffineGeometry(node)?.bounds || node;
      return { sourceId: node.id, owner: 'document', movable: true, worldRect };
    }) }),
    unionWorldRects: (rects) => {
      const x = Math.min(...rects.map((r) => r.x));
      const y = Math.min(...rects.map((r) => r.y));
      return Object.fromEntries(Object.entries({ x, y, width: Math.max(...rects.map((r) => r.x + r.width)) - x, height: Math.max(...rects.map((r) => r.y + r.height)) - y }).map(([key, value]) => [key, Math.round(value * 100) / 100]));
    },
    branchSnapshotsForRootIds: () => ({ branchSnapshots: new Map([...nodeById].map(([id, node]) => [id, structuredClone(node)])) }),
    groupAncestorFitEntriesForDraft: () => [],
    documentRecordsEquivalent: (before, after) => JSON.stringify(before) === JSON.stringify(after),
    applyMixedAutoLayoutEntries: (entries) => entries.forEach(({ nodeId, node }) => nodeById.set(nodeId, node)),
    pageBounds: noop, pushLocalHistorySnapshot: noop, clearDerivedNodeCaches: noop,
    syncSceneMetadata: noop, preserveViewportAfterBoundsOriginShift: noop, persistLocalScene: noop,
    renderSidebarPanel: noop, renderInspector: noop, renderQuickToolbar: noop, renderCanvas: noop,
  };
  vm.createContext(context);
  const rotate = vm.runInContext([
    sourceBetween('function normalizedNativeToolGeometryNode(', 'function selectedDocumentDragRootIdsForNode('),
    sourceBetween('function transformDocumentInspectorSelectionAroundSharedCenter(', 'function flippedNode('),
    'transformDocumentInspectorSelectionAroundSharedCenter',
  ].join('\n'), context);
  assert.equal(rotate('rotate-node', 'rotation', '90'), true);
  const rect = nodeById.get('rect');
  const matrix = rect.absoluteTransform;
  assertClose(matrix.m10, 1, 'rectangle axis points downward after Rotate 90 right');
  assertClose(matrix.m02 + matrix.m00 * 10 + matrix.m01 * 10, 50, 'rectangle center x');
  assertClose(matrix.m12 + matrix.m10 * 10 + matrix.m11 * 10, 80, 'right root orbits clockwise');
  const line = nativeLineWorldEndpoints(nodeById.get('line'));
  assertClose((line.start.x + line.end.x) / 2, 50, 'line center x');
  assertClose((line.start.y + line.end.y) / 2, 20, 'left root orbits clockwise');
  assert.ok(line.end.y > line.start.y, 'native line axis follows the same clockwise turn');
  for (let turn = 0; turn < 3; turn += 1) rotate('rotate-node', 'rotation', '90');
  assertClose(nodeById.get('rect').absoluteTransform.m02, 70, 'four turns restore rectangle origin x');
  assertClose(nodeById.get('rect').absoluteTransform.m12, 40, 'four turns restore rectangle origin y');
  const restoredLine = nativeLineWorldEndpoints(nodeById.get('line'));
  assertClose(restoredLine.start.x, 10, 'four turns restore line start x');
  assertClose(restoredLine.end.x, 30, 'four turns restore line end x');
  // Already-rotated native rectangles from the browser reproduction. Their
  // rounded display bounds must not become the pivot of the next quarter turn.
  const affineRecords = [
    { ...rotationFixture('large'), affineTransformOwned: true, width: 961, localWidth: 961, height: 324, localHeight: 324, rotation: 337.08,
      absoluteTransform: { m00: 0.921049, m01: 0.389445, m02: 232.726073, m10: -0.389445, m11: 0.921049, m12: 375.164649 } },
    { ...rotationFixture('small'), affineTransformOwned: true, width: 156, localWidth: 156, height: 52, localHeight: 52, rotation: 350.3,
      absoluteTransform: { m00: 0.985703, m01: 0.168489, m02: 446.352466, m10: -0.168489, m11: 0.985703, m12: 8.756287 } },
  ];
  nodeById.clear();
  affineRecords.forEach((node) => nodeById.set(node.id, structuredClone(node)));
  for (let turn = 0; turn < 4; turn += 1) rotate('rotate-node', 'rotation', '90');
  affineRecords.forEach((source) => {
    for (const key of ['m00', 'm01', 'm02', 'm10', 'm11', 'm12']) {
      assertClose(nodeById.get(source.id).absoluteTransform[key], source.absoluteTransform[key], `four turns preserve ${source.id} ${key}`);
    }
  });
});

test('native multi-resize publication preserves the affine origin after geometry normalization', () => {
  const nodes = [
    { id: 'a', type: 'RECTANGLE', nativeToolKind: 'rectangle', affineTransformOwned: true, x: 232.73, y: 297.28, width: 200, height: 100, localWidth: 200, localHeight: 100, rotation: 337.08,
      absoluteTransform: { m00: 0.921049, m01: 0.389445, m02: 232.726073, m10: -0.389445, m11: 0.921049, m12: 375.164649 } },
    { id: 'b', type: 'RECTANGLE', nativeToolKind: 'rectangle', affineTransformOwned: true, x: 446.35, y: -24.94, width: 200, height: 100, localWidth: 200, localHeight: 100, rotation: 350.3,
      absoluteTransform: { m00: 0.985703, m01: 0.168489, m02: 446.352466, m10: -0.168489, m11: 0.985703, m12: 8.756287 } },
  ];
  const before = { x: 232.73, y: -24.94, width: 427.61, height: 492.21 };
  const after = { ...before, width: 485.28 };
  const context = {
    state: { nodeResize: { resizeBranchSnapshots: new Map(nodes.map((node) => [node.id, structuredClone(node)])), resizeRootIds: nodes.map((node) => node.id), snapshot: before } },
    nextResizeNode: after, resizeSelectionRootRecords,
    CONST: { DOCUMENT_RESIZE_MIN_SIZE: 0.01 },
    roundMetric: (value) => Math.round(value * 100) / 100,
    isNativeToolDocumentNode: (node) => Boolean(node.nativeToolKind), currentPage: () => ({ id: 'qa' }),
    isFigmaNativeLineNode: () => false, nativeDocumentLocalPosition: (_parent, _owner, x, y) => ({ x, y }),
    nodeWithGeneratedRoundedRectPath: (node) => node,
  };
  vm.createContext(context);
  const entries = vm.runInContext([
    sourceBetween('function normalizedNativeToolGeometryNode(', 'function selectedDocumentDragRootIdsForNode('),
    'let multiResizeRootEntries;',
    sourceBetween('multiResizeRootEntries = resizeSelectionRootRecords(', 'state.nodeResize.currentSelectionRecord ='),
    'multiResizeRootEntries',
  ].join('\n'), context);
  const corners = (node) => [[0, 0], [node.localWidth, 0], [node.localWidth, node.localHeight], [0, node.localHeight]].map(([x, y]) => ({
    x: node.absoluteTransform.m00 * x + node.absoluteTransform.m01 * y + node.absoluteTransform.m02,
    y: node.absoluteTransform.m10 * x + node.absoluteTransform.m11 * y + node.absoluteTransform.m12,
  }));
  entries.forEach(({ node }, nodeIndex) => corners(node).forEach((point, cornerIndex) => {
    const original = corners(nodes[nodeIndex])[cornerIndex];
    const expectedX = after.x + (original.x - before.x) * after.width / before.width;
    assert.ok(Math.abs(point.x - expectedX) < 0.02, `horizontal mapping for ${node.id}/${cornerIndex}`);
    assert.ok(Math.abs(point.y - original.y) < 0.02, `horizontal resize must not move ${node.id}/${cornerIndex} vertically`);
  }));
});

test('normal Move-tool multi-resize owns the union and commits one document history entry', () => {
  const start = sourceBetween('function startNodeResize(handle, event)', 'function cancelNodeResize(event = null)');
  const update = sourceBetween('function updateNodeResize(event)', 'function finishNodeResize(event)');
  const finish = sourceBetween('function finishNodeResize(event)', 'function rotatedNodeRecord(node, rotation)');

  assert.doesNotMatch(viewerSource, /Multi-select resize is not available yet/);
  assert.match(start, /const multiResize = !!\(!scaleMode && selectedDocumentIds\.length > 1/);
  assert.match(start, /resizeBranchSnapshots/);
  assert.match(update, /resizeSelectionRootRecords\(/);
  assert.match(update, /syncNodeBranchRecordsFast\(/);
  assert.match(finish, /pushDocumentNodeChangesHistorySnapshot\(\s*'resize selection'/);
});

test('Group resize scales its complete branch from both canvas handles and inspector dimensions', () => {
  const groupEntries = sourceBetween('function groupResizeBranchEntries(', 'function commitSelectedGroupResizeValue(');
  const inspectorCommit = sourceBetween('function commitSelectedGroupResizeValue(', 'function startNodeResize(handle, event)');
  const start = sourceBetween('function startNodeResize(handle, event)', 'function cancelNodeResize(event = null)');
  const cancel = sourceBetween('function cancelNodeResize(event = null)', 'function updateNodeResize(event)');
  const update = sourceBetween('function updateNodeResize(event)', 'function finishNodeResize(event)');
  const numericCommit = sourceBetween('const inspectorLayoutScalarWriter =', 'const inspectorLayoutRecordCommand =');

  assert.match(groupEntries, /resizeDocumentBranchRecords\(/);
  assert.match(inspectorCommit, /groupResizeBranchEntries\(groupBefore, groupAfter\)/);
  assert.match(inspectorCommit, /syncNodeBranchRecordsFast\(entries/);
  assert.match(start, /const groupResize = !!\(!scaleMode && !multiResize && node\.type === 'GROUP'\)/);
  assert.match(start, /groupResizeBranchSnapshots/);
  assert.match(cancel, /resizeState\.groupResizeBranchSnapshots\.forEach/);
  assert.match(update, /const groupResizeEntries = state\.nodeResize\.groupResize/);
  assert.match(update, /state\.nodeResize\.groupResize\s*\? \(groupResizeEntries \|\| \[\]\)/);
  assert.match(numericCommit, /commitGroup: commitSelectedGroupResizeValue/);
});

test('single-frame constraint resize derives the complete branch from immutable pointer-down records', () => {
  const constraintEntries = sourceBetween(
    'function childConstraintResizeEntries(',
    'function groupResizeBranchEntries(',
  );
  const start = sourceBetween('function startNodeResize(handle, event)', 'function cancelNodeResize(event = null)');
  const cancel = sourceBetween('function cancelNodeResize(event = null)', 'function updateNodeResize(event)');
  const update = sourceBetween('function updateNodeResize(event)', 'function finishNodeResize(event)');

  assert.match(constraintEntries, /const sourceById = snapshotById instanceof Map \? snapshotById : nodeById/);
  assert.match(constraintEntries, /constrainedDescendantEntriesForParentResize\(/);
  assert.match(constraintEntries, /recordsEquivalent: documentRecordsEquivalent/);
  assert.match(constraintEntries, /resizeChild: \(child, before, after\) => \{[\s\S]*constrainedChildNodeForParentResize\(child, before, after\)/);
  assert.match(constraintEntries, /!resolveAutoLayoutChildContext\(child, before\)\.isAbsolute[\s\S]*return layout\.drafts\.get\(child\.id\) \|\| child/);
  assert.match(constraintEntries, /resizeLayoutPlan\(sourceById, next\)[\s\S]*nestedLayouts\.set\(id, nested\)/);
  assert.doesNotMatch(constraintEntries, /documentNodeSelectableForMove\(sourceChild\)/);
  assert.match(start, /const constraintResizeBranchSnapshots = !scaleMode && !multiResize && !groupResize/);
  assert.match(start, /constraintResizeBranchSnapshots,/);
  assert.match(cancel, /resizeState\.constraintResizeBranchSnapshots\.forEach/);
  assert.match(cancel, /resizeState\.resizeGroupAncestorSnapshots\?\.forEach/);
  assert.match(
    update,
    /childConstraintResizeEntries\(\s*state\.nodeResize\.snapshot,\s*nextResizeNode,\s*state\.nodeResize\.constraintResizeBranchSnapshots/,
  );
});

test('geometry previews write synchronously and cancel renders restore canonical values', () => {
  const geometryPreview = sourceBetween(
    'function applyInspectorGeometryPreviewValues(preview, options = {})',
    'function scheduleInspectorMutationHardRefresh()',
  );
  const cancelResize = sourceBetween('function cancelNodeResize(event = null)', 'function updateNodeResize(event)');
  const cancelRotate = sourceBetween('function cancelNodeRotate(event = null)', 'function updateNodeRotate(event)');

  assert.match(geometryPreview, /function updateInspectorGeometryPreviewForNode\(node, options = \{\}\)/);
  assert.match(geometryPreview, /applyInspectorGeometryPreviewValues\(preview, \{ owner \}\);/);
  assert.doesNotMatch(geometryPreview, /requestAnimationFrame/);
  assert.match(cancelResize, /endInspectorMutationPreview\(\);[\s\S]*renderInspector\(\);/);
  assert.match(cancelResize, /const restoredInspectorNodeId = !resizeState\.multiResize && !resizeState\.multiScale/);
  assert.match(cancelResize, /renderCanvas\([\s\S]*const restoredNode = nodeById\.get\(restoredInspectorNodeId\);[\s\S]*updateInspectorGeometryPreviewForNode\(restoredNode\);/);
  assert.match(cancelRotate, /const restoredInspectorNodeId = !rotateState\.multiRotate/);
  assert.match(cancelRotate, /renderCanvas\([\s\S]*updateInspectorGeometryPreviewForNode\(nodeById\.get\(restoredInspectorNodeId\)\);/);
});

test('multi-rotation uses the shared center, preserves roots, and commits atomically', () => {
  const start = sourceBetween('function startNodeRotate(handle, event)', 'function cancelNodeRotate(event = null)');
  const update = sourceBetween('function updateNodeRotate(event)', 'function finishNodeRotate(event)');
  const finish = sourceBetween('function finishNodeRotate(event)', 'function nodeSupportsDocumentDrag(node)');

  assert.doesNotMatch(viewerSource, /Multi-select rotation is not available yet/);
  assert.match(start, /const multiRotate = selectedDocumentIds\.length > 1/);
  assert.match(start, /rotationBranchSnapshots/);
  assert.match(update, /storedRotationDeltaFromPointerAngles\(/);
  assert.match(update, /rotateSelectionRootRecords\(/);
  assert.match(update, /syncNodeBranchRecordsFast\(multiRotateEntries/);
  assert.match(finish, /pushDocumentNodeChangesHistorySnapshot\(\s*'rotate selection'/);
});

test('inspector rotate and flip actions transform document roots around one shared center', () => {
  const transform = sourceBetween(
    'function transformDocumentInspectorSelectionAroundSharedCenter(',
    'function flippedNode(',
  );
  const choice = sourceBetween("if (action === 'align-node')", 'const choiceNode = commitSelectedNodeMutation(');

  assert.match(transform, /unionWorldRects\(roots\.map/);
  assert.match(transform, /rotateSelectionRootRecords\(/);
  assert.match(transform, /flipSelectionRootRecords\(/);
  assert.match(transform, /centerForRecord:/);
  assert.match(transform, /rotateRecord:/);
  assert.match(transform, /nativeLineWorldEndpoints\(source\)/);
  assert.match(transform, /rotateNativeLineRecord\(source, rotation\)/);
  assert.match(transform, /groupAncestorFitEntriesForDraft\(/);
  assert.match(transform, /applyMixedAutoLayoutEntries\(nextEntries\)/);
  assert.match(transform, /roundMetric: roundScaleMetric/);
  assert.match(transform, /historyDomain: 'inspector-position'/);
  assert.match(choice, /transformDocumentInspectorSelectionAroundSharedCenter\(action, property, value\)/);
});

// Exercise the migrated numeric owner without manufacturing legacy field DOM.
// Record/history ports are explicit; the native capture, scalar dispatch,
// transaction, terminal, affine geometry and React callbacks are real code.
const rotationNativeFunctions = new Map();
function walkRotationAst(node, visit) {
  if (!node || typeof node !== 'object') return;
  visit(node);
  for (const value of Object.values(node)) {
    if (Array.isArray(value)) value.forEach(child => walkRotationAst(child, visit));
    else if (value && typeof value === 'object') walkRotationAst(value, visit);
  }
}
walkRotationAst(parseAst(viewerSource), node => {
  if (node.type === 'FunctionDeclaration' && node.id)
    rotationNativeFunctions.set(node.id.name, viewerSource.slice(node.start, node.end));
});
const rotationBundle = await build({
  stdin: {
    contents: "export {createInspectorPositionStore} from './src/features/inspector-position/store';export {samePositionScope} from './src/features/inspector-position/policy';",
    resolveDir: fileURLToPath(new URL('..', import.meta.url)),
  },
  bundle: true, write: false, platform: 'node', format: 'esm',
});
const { createInspectorPositionStore, samePositionScope } = await import(
  `data:text/javascript;base64,${Buffer.from(rotationBundle.outputFiles[0].contents).toString('base64')}`
);
const rotationFieldJs = (await transform(readFileSync(
  new URL('../src/components/atoms/InspectorPositionField.tsx', import.meta.url), 'utf8',
), { loader: 'tsx', jsx: 'automatic', format: 'esm' })).code;
const rotationFieldCallbacks = new Map();
walkRotationAst(parseAst(rotationFieldJs), node => {
  if (node.type === 'Property' && ['onKeyDown', 'onBlur'].includes(node.key?.name))
    rotationFieldCallbacks.set(node.key.name, rotationFieldJs.slice(node.value.start, node.value.end));
});
function rotationCallback(name, env) {
  assert.ok(rotationFieldCallbacks.has(name), `Actual React field must retain ${name}`);
  return Function('env', `with(env){return (${rotationFieldCallbacks.get(name)});}`)(env);
}

function numericRotationHarness() {
  const originals = [
    rotateAffineRecord(rotationFixture('a', 70), 340),
    rotateAffineRecord(rotationFixture('b', 170), 310),
    rotateNativeLineRecord({ id: 'line', type: 'LINE', x: 300, y: 40, width: 60, height: 0 }, 17),
  ].map(record => ({ ...record, pageId: 'page', metadata: { preserve: record.id },
    variableBindings: [{ field: 'rotation', id: `binding:${record.id}` }] }));
  const nodeById = new Map(originals.map(record => [record.id, structuredClone(record)]));
  const versions = new Map(), calls = [], captures = [], store = createInspectorPositionStore();
  const scope = { scopeKey: 'doc:actor', pageId: 'page', selectionKey: 'a,b,line', available: true, editable: true };
  const state = { inspectorMutationPreview: null, inspectorMultiSelectionMutationPreview: null };
  const oldRedo = { kind: 'unrelated-redo' }, localHistory = { undo: [], redo: [oldRedo] };
  const selection = () => {
    const entries = [...nodeById.values()].map(record => ({
      key: record.id, owner: 'document', sourceId: record.id, record, inspectorNode: record,
      movable: true, locked: false,
    }));
    return { isMulti: true, entries, rootEntries: entries, primary: entries[0] };
  };
  const presentation = createPositionTestPresentation({
    nodeById, formatDegrees: String,
    rotationValue: record => ((isFigmaNativeLineNode(record) ? record.rotation : -record.rotation) + 360) % 360,
  });
  const read = () => presentation.read({ node: nodeById.get('a'), selection: selection() });
  const install = (documents, locals, options) => {
    assert.equal(locals.size, 0);
    const changes = [...documents].map(([id, record]) => ({ owner: 'document', id, record, previousRecord: nodeById.get(id) }));
    assert.equal(options.willWrite(changes), true);
    for (const change of changes) {
      nodeById.set(change.id, change.record);
      versions.set(change.id, (versions.get(change.id) || 0) + 1);
    }
    assert.equal(options.acknowledge(changes), true, 'Acknowledge the complete batch before UI publication');
    calls.push({ phase: options.phase, records: structuredClone([...nodeById.values()]) });
    return true;
  };
  const env = {
    state, nodeById, localHistory, inspectorPositionWriting: 0, inspectorPositionRollbackDepth: 0,
    inspectorPositionInteractionId: null, CONST: { DOCUMENT_RESIZE_MIN_SIZE: 0.01 },
    currentPage: () => ({ id: 'page' }),
    currentPageMixedHierarchy: () => ({ entry: id => ({ owner: 'document', id }), childKeys: () => [] }),
    readInspectorPositionSelection: () => ({ selection: selection(), node: nodeById.get('a') }),
    readInspectorPositionPresentation: read,
    readInspectorPositionTarget: (_owner, id) => ({ record: nodeById.get(id), version: versions.get(id) || 0 }),
    cloneNodeRecord: structuredClone, cloneLocalObject: structuredClone, cloneHistoryValue: structuredClone,
    localObjectForId: () => null, roundMetric: value => Math.round(value * 1e6) / 1e6,
    isFigmaNativeLineNode, rotateAffineRecord, rotateNativeLineRecord,
    isNativeToolDocumentNode: record => Boolean(record.nativeToolKind),
    pushDocumentNodeChangesHistorySnapshot(label, changes) {
      const snapshot = { label, changes: structuredClone(changes) };
      localHistory.undo.push(snapshot);localHistory.redo = [];return snapshot;
    },
    refreshInspectorDocumentHistorySnapshot(captured, changes) {
      for (const change of changes) captured.documentHistorySnapshot.changes
        .find(entry => entry.nodeId === change.nodeId).after = structuredClone(change.node);
    },
    syncInspectorSelectionRecordsFast: install,
    persistLocalScene: () => calls.push({ persist: structuredClone([...nodeById.values()]) }),
    endInspectorMutationPreview: () => { state.inspectorMutationPreview = null; },
    scheduleInspectorMutationPreviewRelease: () => calls.push({ release: true }),
    scheduleInspectorMutationRefresh: options => calls.push({ refresh: options }),
  };
  for (const name of ['captureInspectorPosition', 'applyInspectorPositionValue', 'finishInspectorPosition',
    'normalizeRotationDegrees', 'nativeLineMetricsFromBox', 'normalizedNativeToolGeometryNode', 'rotatedNodeRecord']) {
    assert.ok(rotationNativeFunctions.has(name), `Actual native owner ${name}`);
    env[name] = Function('env', `with(env){return (${rotationNativeFunctions.get(name)});}`)(env);
  }
  env.inspectorPositionScalarWriter = createInspectorPositionScalarWriter({
    readSelection: env.readInspectorPositionSelection,
    normalizeRotation: env.normalizeRotationDegrees, isNativeLine: isFigmaNativeLineNode,
    rotateRecord: env.rotatedNodeRecord, formatDegrees: String, formatMetric: String,
    beginRotationSelectionPreview() {},
    updateSingle: () => assert.fail('A multi-selection must never take the single-record writer'),
    commitSelection(mutator, target, options) {
      assert.equal(target, null);assert.equal(options.history, false);assert.equal(options.persist, false);
      assert.equal(options.historyLabel, 'rotate selection');assert.equal(options.fitGroupAncestors, true);
      return install(new Map([...nodeById].map(([id, record]) => [id, mutator(record)])), new Map(), options);
    },
  });
  const owner = createInspectorPositionTransaction({
    getContext: () => scope, capture: env.captureInspectorPosition, readTarget: env.readInspectorPositionTarget,
    canEdit: () => scope.editable,
    prepare(captured, metadata) {
      captures.push(captured);
      env.inspectorPositionInteractionId = metadata.interactionId;
      state.inspectorMutationPreview = { interactionId: metadata.interactionId };
      state.inspectorMultiSelectionMutationPreview = { interactionId: metadata.interactionId };
      return true;
    },
    apply: env.applyInspectorPositionValue, terminal: env.finishInspectorPosition,
    report: error => { throw error; },
  });
  const adapter = createInspectorPositionReactAdapter({
    getContext: () => scope, read, format: (_property, value) => String(value),
    begin: owner.begin, preview: owner.preview, finish: owner.finish, execute: () => false,
    editorUi: {
      connectInspectorPosition: engine => store.getState().connect(engine),
      publishInspectorPosition: () => store.getState().publish(),
      disconnectInspectorPosition: () => store.getState().disconnect(),
    },
  });
  return { store, nodeById, originals, calls, captures, state, env, scope, localHistory, oldRedo,
    dispose() { adapter.dispose();owner.dispose(); } };
}

function numericRotationCenter(record) {
  if (isFigmaNativeLineNode(record)) {
    const { start, end } = nativeLineWorldEndpoints(record);
    return { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
  }
  const { corners } = selectionAffineGeometry(record);
  return { x: (corners[0].x + corners[2].x) / 2, y: (corners[0].y + corners[2].y) / 2 };
}

test('numeric Rotation live-commit assigns every selected root one absolute visible angle', () => {
  const h = numericRotationHarness();
  try {
    assert.equal(h.store.getState().snapshot.fields.find(field => field.property === 'rotation').mixed, true);
    assert.equal(h.store.getState().beginEdit('rotation'), true);
    for (const value of [24, 36]) {
      assert.equal(h.store.getState().setDraft(String(value)), true);
      for (const [index, record] of [...h.nodeById.values()].entries()) {
        const line = isFigmaNativeLineNode(record), center = numericRotationCenter(record);
        const beforeCenter = numericRotationCenter(h.originals[index]);
        assertClose(record.rotation, line ? value : 360 - value, `${record.id}: stored angle convention`);
        const ends = line ? nativeLineWorldEndpoints(record) : null, matrix = record.absoluteTransform;
        const angle = Math.atan2(line ? ends.end.y - ends.start.y : matrix.m10,
          line ? ends.end.x - ends.start.x : matrix.m00) * 180 / Math.PI;
        assertClose(angle, -value, `${record.id}: every painted axis has the same absolute angle`);
        assertClose(center.x, beforeCenter.x, `${record.id}: numeric rotation retains its own center X`);
        assertClose(center.y, beforeCenter.y, `${record.id}: numeric rotation retains its own center Y`);
      }
    }
    assert.equal(h.captures.length, 1);assert.equal(h.localHistory.undo.length, 1);
    const final = structuredClone([...h.nodeById.values()]);
    assert.equal(h.store.getState().finishEdit(), true);
    assert.deepEqual([...h.nodeById.values()], final);
    assert.deepEqual(h.calls.findLast(call => call.persist).persist, final);
    assert.equal(h.calls.filter(call => call.phase === 'commit').length, 1);
    assert.equal(h.state.inspectorMultiSelectionMutationPreview, null);
    assert.ok(h.calls.some(call => call.release));assert.ok(h.calls.some(call => call.refresh));
  } finally { h.dispose(); }
});

test('Rotation Escape restores the pre-edit value and keeps Figma spinbutton focus', () => {
  const h = numericRotationHarness(), focus = { current: null }, events = [];
  const input = { select: () => events.push('select'), blur: () => { focus.current = null;events.push('blur'); } };
  focus.current = input;
  const callbackEnv = { inspectorPositionStore: h.store, field: { property: 'rotation' },
    scope: h.scope, samePositionScope, rotation: true, radius: false };
  try {
    h.store.getState().beginEdit('rotation');h.store.getState().setDraft('24');h.store.getState().setDraft('36');
    assert.notDeepEqual([...h.nodeById.values()], h.originals);
    rotationCallback('onKeyDown', callbackEnv)({ key: 'Escape', currentTarget: input,
      nativeEvent: { isComposing: false }, preventDefault: () => events.push('prevent'),
      stopPropagation: () => events.push('stop') });
    assert.deepEqual([...h.nodeById.values()], h.originals, 'Cancel restores complete per-root records, not only displayed angles');
    assert.equal(h.localHistory.undo.length, 0);assert.equal(h.localHistory.redo[0], h.oldRedo);
    assert.equal(h.store.getState().edit, null);
    assert.equal(h.state.inspectorMutationPreview, null);assert.equal(h.state.inspectorMultiSelectionMutationPreview, null);
    assert.equal(h.env.inspectorPositionInteractionId, null);
    assert.equal(focus.current, input, 'Rotation Escape retains the focused spinbutton');
    assert.deepEqual(events, ['prevent', 'stop', 'select'], 'Select its restored value without a blur or canvas Escape');
    assert.equal(h.calls.filter(call => call.phase === 'cancel').length, 1);
    const terminalCount = h.calls.length;
    rotationCallback('onBlur', callbackEnv)();
    assert.equal(h.calls.length, terminalCount, 'A later real blur cannot commit the cancelled interaction');
    assert.deepEqual(h.calls.findLast(call => call.persist).persist, h.originals);
  } finally { h.dispose(); }
});

test('single-child rotation refits ordinary Group ancestors and restores them on cancel', () => {
  const fit = ['resizeNodeToFitChildren', 'groupAncestorFitEntriesForDraft'].map(name => { assert.ok(rotationNativeFunctions.has(name), name);return rotationNativeFunctions.get(name); }).join('\n');
  const start = sourceBetween('function startNodeRotate(handle, event)', 'function cancelNodeRotate(event = null)');
  const cancel = sourceBetween('function cancelNodeRotate(event = null)', 'function updateNodeRotate(event)');
  const update = sourceBetween('function updateNodeRotate(event)', 'function finishNodeRotate(event)');
  const interactive = viewerFunctionSource(viewerSource, 'updateSelectedNodeInteractive');

  assert.match(fit, /recordOverrides\?\.get\(childId\)/);
  assert.match(fit, /function groupAncestorFitEntriesForDraft\(/);
  assert.match(fit, /parent\.type !== 'GROUP'/);
  assert.match(start, /groupAncestorRecordSnapshots\(node\)/);
  assert.match(cancel, /rotationGroupAncestorSnapshots\?\.forEach/);
  assert.match(update, /fitGroupAncestors: true/);
  assert.match(interactive, /fitGroupAncestors: options\.fitGroupAncestors === true/);
});

test('document drag preview composes its transient delta over one stable selection base', () => {
  const fastSync = sourceBetween(
    'function syncDocumentSelectionFrameDomForNode(',
    'function localDraftFrameHandlesMarkup(',
  );
  const cancel = sourceBetween('function cancelNodeDrag(', 'function updateNodeDrag(');

  assert.match(fastSync, /let selectionBaseTransform = '';/);
  assert.match(fastSync, /selectionBaseTransform = nativeLinePlacement\.transform/);
  assert.match(fastSync, /selectionBaseTransform = `matrix\(/);
  assert.match(fastSync, /selectionFrame\.style\.transform = '';/);
  assert.match(fastSync, /selectionFrame\.dataset\.selectionBaseTransform = selectionBaseTransform;/);
  assert.doesNotMatch(
    fastSync,
    /selectionFrame\.dataset\.selectionBaseTransform\s*=\s*[^;]*selectionFrame\.style\.transform/,
  );
  assert.match(cancel, /const restoredNode = dragState\.nodeId \? nodeById\.get\(dragState\.nodeId\) : null;/);
  assert.match(
    cancel,
    /updateInspectorGeometryPreviewForNode\(\s*rolledBackAltDuplicate\s*\? nodeById\.get\(dragState\.originalNodeId\)\s*: restoredNode,\s*\);/,
  );
});

test('interactive inspector position keeps paint and DOM selection chrome on one original base', () => {
  const baseNode = sourceBetween(
    'function inspectorPositionSelectionBaseNode(',
    'function documentPreviewSuppressesSelectionChrome(',
  );
  const previewBegin = sourceBetween(
    'function beginInspectorMutationPreview(',
    'function inspectorReconcileElementPath(',
  );
  const previewLayer = sourceBetween(
    'function setInspectorPositionPreviewLayer(',
    'function previewInspectorBranchPositionOnly(',
  );
  const previewEnd = sourceBetween(
    'function endInspectorMutationPreview(',
    'function scheduleInspectorMutationPreviewRelease(',
  );
  const frameMarkup = sourceBetween(
    'function renderDocumentSelectionFrameMarkup(',
    'function refreshDocumentSelectionFrameDom(',
  );
  const frameSync = sourceBetween(
    'function syncDocumentSelectionFrameDomForNode(',
    'function localDraftFrameHandlesMarkup(',
  );
  const positionCommit = sourceBetween(
    'function commitSelectedBranchPositionValue(',
    'function updateSelectedNodeInteractive(',
  );

  assert.match(previewBegin, /originalSelectionNode:[\s\S]*cloneNodeRecord\(selected\)/);
  assert.match(baseNode, /preview\?\.inspectorPositionSelectionBaseNode/);
  assert.match(baseNode, /state\.inspectorMutationPreview\?\.kind === 'position'/);
  const previewNode = viewerFunctionSource(viewerSource, 'activeInspectorPreviewNode');
  assert.match(previewNode, /includeLayoutBranch && state\.inspectorMutationPreview\.layoutResizeRootId/);
  assert.match(frameMarkup, /inspectorPositionSelectionBaseNode\(activeInspectorPreviewNode\(false\) \|\| selected\)/);
  assert.match(frameSync, /const chromeNode = inspectorPositionSelectionBaseNode\(node\);/);
  assert.match(previewLayer, /positionPreview\.style\.transform = inspectorPositionPreviewTransform\(dx, dy\);/);
  assert.match(positionCommit, /inspectorPositionSelectionBaseNode: cloneNodeRecord\(/);
  assert.match(positionCommit, /syncDocumentSelectionFrameDomForNode\(nodeById\.get\(selected\.id\)\);/);
  assert.match(previewEnd, /endedPreviewKind === 'position'[\s\S]*syncDocumentSelectionFrameDomForNode\(selectedNode\(\)\);/);
});

test('affine Group descendants share one matrix across paint, selection chrome, and hit ownership', () => {
  const placement = sourceBetween('function affineDocumentSelectionPlacement(', 'function nativeLineSelectionPlacement(');
  const markup = sourceBetween('function renderDocumentSelectionFrameMarkup(', 'function refreshDocumentSelectionFrameDom(');
  const fastSync = sourceBetween('function syncDocumentSelectionFrameDomForNode(', 'function localDraftFrameHandlesMarkup(');
  const localPoint = sourceBetween('function documentVectorOwnWorldPoint(', 'function documentVectorWorldPoint(');
  const hit = sourceBetween('function affineDocumentNodeWorldPointHit(', 'function rawDocumentHitCandidatesAtWorldPoint(');
  const candidates = sourceBetween('function rawDocumentHitCandidatesAtWorldPoint(', 'function documentHitCandidatesAtWorldPoint(');
  const resize = sourceBetween('function resizeNodeRecord(', 'function normalizedNodeConstraintValue(');
  const rotationSupport = sourceBetween('function nodeSupportsDocumentRotation(', 'function nodeRecordGeometryChanged(');
  const rotationRecord = sourceBetween('function rotatedNodeRecord(', 'function startNodeRotate(');
  const resizeStart = sourceBetween('function startNodeResize(', 'function cancelNodeResize(');
  const resizeCancel = sourceBetween('function cancelNodeResize(', 'function updateNodeResize(');
  const resizeUpdate = sourceBetween('function updateNodeResize(', 'function finishNodeResize(');
  const move = sourceBetween('function moveNodeRecord(', 'function normalizedNativeToolGeometryNode(');
  const branchMove = sourceBetween('function moveNodeBranchSnapshots(', 'function syncNodeBranchRecords(');
  const dragFinish = sourceBetween('function finishNodeDrag(', 'function constrainedLineEndpoint(');
  const dragOwnership = sourceBetween('function shouldKeepCurrentSelectionForDrag(', 'function resizeNodeRecord(');
  const nudge = sourceBetween('function nudgeDocumentSelectionCommand(', 'function groupSelectionCommand(');
  const nudgeRecords = sourceBetween(
    'function nudgeSelectionRecordMaps(',
    'function publishDocumentNudgeShortcutBurst(',
  );
  const positionCommit = sourceBetween('function commitSelectedBranchPositionValue(', 'function updateSelectedNodeInteractive(');
  const fit = rotationNativeFunctions.get('groupAncestorFitEntriesForDraft');
  const fastMutation = sourceBetween('function syncSelectedNodeFast(', 'function clearDerivedNodeCaches(');
  const positionParent = sourceBetween('function designInspectorPositionParent(', 'function designInspectorPositionValues(');
  const rotationHit = sourceBetween('function selectionRotationHandleAtClientPoint(', 'function updateSelectionResizeCursor(');
  const flip = sourceBetween('function flippedNode(', 'function flipSelectedNode(');
  const positionChoice = sourceBetween("if (action === 'reset-rotation')", "if (action === 'toggle-mask-selection')");

  assert.match(placement, /node\?\.affineTransformOwned !== true/);
  assert.match(placement, /node\.absoluteTransform/);
  assert.match(placement, /node\.localWidth/);
  assert.match(placement, /transform = `matrix\(/);
  assert.match(markup, /const affinePlacement = affineDocumentSelectionPlacement\(chromeNode, sceneBounds\)/);
  assert.match(markup, /data-affine-selection="\$\{affinePlacement \? 'true' : 'false'\}"/);
  assert.match(fastSync, /affineDocumentSelectionPlacement\(chromeNode, sceneBounds\)/);
  assert.match(localPoint, /node\.affineTransformOwned === true/);
  assert.match(localPoint, /values\[0\] \* localX/);
  assert.match(hit, /maskInteractionLocalPoint\(node, worldX, worldY\)/);
  assert.match(hit, /localPoint\.x > width/);
  assert.match(candidates, /sceneNodeEffectiveVisibleBounds\(sceneNode\)/);
  assert.match(candidates, /sceneNodeExactVisibleBounds\(sceneNode\)/);
  assert.ok(
    candidates.indexOf('sceneNodeEffectiveVisibleBounds(sceneNode)')
      < candidates.indexOf('sceneNodeExactVisibleBounds(sceneNode)'),
  );
  assert.match(candidates, /!affineDocumentNodeWorldPointHit\(node, worldX, worldY\)/);
  assert.match(resize, /resizeAffineRecordFromWorldPoint\(node, handle, point/);
  assert.match(rotationSupport, /sceneDocumentNodeUsesDecodedLocalSize\(candidate\) && !editableAffineGeometry\(candidate\)/);
  assert.match(rotationRecord, /rotateAffineRecord\(node, nextRotation/);
  assert.match(resizeStart, /resizeGroupAncestorSnapshots/);
  assert.match(resizeCancel, /resizeState\.resizeGroupAncestorSnapshots\?\.forEach/);
  assert.match(resizeUpdate, /fitGroupAncestors: true/);
  assert.match(move, /transformWithTranslatedOrigin\(node\.absoluteTransform, dx, dy\)/);
  assert.match(branchMove, /function moveNodeBranchSnapshotsWithGroupFits\(/);
  assert.match(branchMove, /groupAncestorFitEntriesForDraft\(source, draft, movedOverrides\)/);
  assert.match(dragFinish, /moveNodeBranchSnapshotsWithGroupFits\(/);
  assert.match(dragOwnership, /nodeHasOwnRenderableVisuals\(node\)/);
  assert.match(dragOwnership, /exactDocumentSelectionIdAtClientPoint\(clientX, clientY\) === node\.id/);
  assert.match(nudge, /nudgeSelectionRecordMaps\(\s*rootIds,\s*localRootIds,\s*deltaX,\s*deltaY,\s*\)/);
  assert.match(nudgeRecords, /moveNodeBranchSnapshotsWithGroupFits\(rootIds, branchSnapshots, deltaX, deltaY\)/);
  assert.match(nudge, /syncInspectorSelectionRecordsFast\(\s*documentRecords,\s*localRecords,/);
  assert.equal((positionCommit.match(/moveNodeBranchSnapshotsWithGroupFits\(/g) || []).length, 2);
  assert.match(fit, /recordOverrides instanceof Map/);
  assert.match(fastMutation, /if \(options\.fitGroupAncestors === true\)/);
  assert.match(fastMutation, /groupAncestorFitEntriesForDraft\(selected, draft, overrides\)/);
  assert.doesNotMatch(fastMutation, /fitGroupAncestors === true && options\.reflowAutoLayout !== true/);
  assert.match(positionParent, /while \(parent\?\.type === 'GROUP'/);
  assert.match(rotationHit, /selectedDocumentChromeEntries\(page, currentDocumentNodePreviewState\(page\)\)/);
  assert.match(rotationHit, /rotationHandleForScreenQuad\(/);
  assert.match(flip, /flipAffineRecord\(node, direction/);
  assert.match(flip, /flipOrthogonalRecord\(node, direction/);
  assert.match(positionChoice, /rotatedNodeRecord\(node, 0\)/);
  assert.match(positionChoice, /nextDisplayRotation = displayRotation - delta/);
  assert.match(positionChoice, /rotatedNodeRecord\(node, nextStoredRotation\)/);
});
