import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { selectionAffineLocalPoint } from './selection-hit-geometry.js';
import { createSceneDocumentGeometryUtils } from './scene-document-geometry-utils.js';

const viewerSource = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');

function sourceBetween(start, end) {
  const startIndex = viewerSource.indexOf(start);
  const endIndex = viewerSource.indexOf(end, startIndex + start.length);
  assert.notEqual(startIndex, -1, `missing source marker: ${start}`);
  assert.notEqual(endIndex, -1, `missing source marker: ${end}`);
  return viewerSource.slice(startIndex, endIndex);
}

const iosMessagesFixture = {
  id: '1340:17064',
  name: 'Messages',
  type: 'INSTANCE',
  pageId: '1002:6668',
  parentId: '1340:19374',
  x: 667.43,
  y: 3326.38,
  width: 437.05,
  height: 871.4,
  localWidth: 393,
  localHeight: 852,
  rotation: 3,
  absoluteTransform: {
    m00: 0.99863,
    m01: -0.052336,
    m02: 712.021342,
    m10: 0.052336,
    m11: 0.99863,
    m12: 3326.381968,
  },
};

test('decoded iOS Messages fixture exercises distinct world and local affine chrome geometry', () => {
  assert.equal(iosMessagesFixture.pageId, '1002:6668');
  assert.equal(iosMessagesFixture.rotation, 3);
  assert.notEqual(iosMessagesFixture.width, iosMessagesFixture.localWidth);
  assert.notEqual(iosMessagesFixture.height, iosMessagesFixture.localHeight);
  assert.notEqual(iosMessagesFixture.x, iosMessagesFixture.absoluteTransform.m02);
});

test('full render and immediate sync use the same stable selection-base geometry', () => {
  const markup = sourceBetween(
    'function renderDocumentSelectionFrameMarkup(',
    'function refreshDocumentSelectionFrameDom(',
  );
  const fastSync = sourceBetween(
    'function syncDocumentSelectionFrameDomForNode(',
    'function localDraftFrameHandlesMarkup(',
  );

  assert.match(markup, /const chromeNode = inspectorPositionSelectionBaseNode\(/);
  assert.match(markup, /affineDocumentSelectionPlacement\(chromeNode, sceneBounds\)/);
  assert.match(markup, /nativeLineSelectionPlacement\(chromeNode, sceneBounds\)/);
  assert.match(fastSync, /const chromeNode = inspectorPositionSelectionBaseNode\(node\)/);
  assert.match(fastSync, /affineDocumentSelectionPlacement\(chromeNode, sceneBounds\)/);
  assert.match(fastSync, /nativeLineSelectionPlacement\(chromeNode, sceneBounds\)/);
  assert.doesNotMatch(fastSync, /affineDocumentSelectionPlacement\(node, sceneBounds\)/);
  assert.doesNotMatch(fastSync, /nativeLineSelectionPlacement\(node, sceneBounds\)/);
});

test('single and multi-selection keep DOM and GPU handle ownership mutually exclusive', () => {
  const ownership = sourceBetween(
    'function selectedNodeUsesDomSelectionChrome(',
    'function affineDocumentSelectionPlacement(',
  );
  const markup = sourceBetween(
    'function renderDocumentSelectionFrameMarkup(',
    'function refreshDocumentSelectionFrameDom(',
  );
  const fastRefresh = sourceBetween(
    'function refreshSelectionChromeFast(',
    'function liveDesignFieldForTarget(',
  );

  assert.match(ownership, /if \(selectedDocumentIds\.length > 1\) \{\s*return false;/);
  assert.match(markup, /const showHandles = domSelectionChrome/);
  assert.match(fastRefresh, /gpuSceneSnapshot\.selectedRect = selectedDomSelectionChrome \|\| usesLayerPeerChrome \? null : effectiveSelectedWorldRect/);
  assert.match(fastRefresh, /gpuSceneSnapshot\.showSelectionHandles = !selectedDomSelectionChrome && !usesLayerPeerChrome/);
  assert.match(fastRefresh, /refreshDocumentSelectionFrameDom\(sceneChromeSnapshot\.bounds\)/);
});

test('hover publication excludes the selected node and repaints chrome without document history', () => {
  const hoverSetter = sourceBetween(
    'function applyCanvasHoverState(',
    'function updateCanvasHoverAtClientPoint(',
  );
  const fastRefresh = sourceBetween(
    'function refreshSelectionChromeFast(',
    'function liveDesignFieldForTarget(',
  );

  assert.match(fastRefresh, /hovered\.id !== selected\?\.id/);
  assert.match(fastRefresh, /gpuSceneSnapshot\.hoveredRect = hoveredWorldRect/);
  assert.match(hoverSetter, /refreshSelectionChromeFast\(\{ skipInspector: true \}\)/);
  assert.doesNotMatch(hoverSetter, /pushDocumentNodeChangesHistorySnapshot|persistDocument|syncRealtime/);
});

test('affine selection axes retain decoded precision at large dimensions and zoom', () => {
  const context = {
    roundMetric: (v) => Math.round(v * 100) / 100,
    roundScaleMetric: (v) => Math.round(v * 1000000) / 1000000,
    sceneOffsetX: (v) => v, sceneOffsetY: (v) => v,
  };
  vm.createContext(context);
  const placement = vm.runInContext(`${sourceBetween('function affineDocumentSelectionPlacement(', 'function nativeLineSelectionPlacement(')}\naffineDocumentSelectionPlacement`, context);
  for (const node of [
    { ...iosMessagesFixture, affineTransformOwned: true },
    { affineTransformOwned: true, localWidth: 961, localHeight: 324,
      absoluteTransform: { m00: 0.921049, m01: 0.389445, m02: 232.726073, m10: -0.389445, m11: 0.921049, m12: 375.164649 } },
  ]) {
    const p = placement(node, {});
    const [a, b, c, d] = p.transform.match(/matrix\(([^)]+)\)/)[1].split(',').map(Number);
    const m = node.absoluteTransform;
    for (const [x, y] of [[p.width, 0], [0, p.height], [p.width, p.height]]) {
      const error = Math.hypot((a - m.m00) * x + (c - m.m01) * y, (b - m.m10) * x + (d - m.m11) * y);
      assert.ok(error * 64 < 0.05, `selection axis error at 6400%: ${error * 64}px`);
    }
  }
});

test('rotated radius drags invert the painted affine and ancestor space before measuring inset', () => {
  const roundMetric = (v) => Math.round(v * 100) / 100;
  const parent = { id: 'parent', x: 10, y: 30, width: 400, height: 300, rotation: 31, flipHorizontal: true };
  const identity = (v) => v;
  const empty = () => [];
  const geometry = createSceneDocumentGeometryUtils({
    nodeById: new Map([[parent.id, parent]]),
    sceneDocumentNodeCenter: (n) => ({ x: n.x + n.width / 2, y: n.y + n.height / 2 }),
    sceneDocumentVisualRotation: identity, sceneDocumentNodeRenderOrigin: identity,
    roundMetric, sceneOffsetX: identity, sceneOffsetY: identity,
    clipRectFromNode: identity, visibleRectForNode: identity, effectiveClipRects: empty,
    intersectRects: identity, normalizedCornerRadiiForSize: identity, figmaCornerRadiiValues: identity,
    roundedRectPathData: empty, escapeHtml: String, svgFillRule: identity, visibleBackgroundBlurEffects: empty,
  });
  const context = {
    ...geometry, selectionAffineLocalPoint, roundMetric,
    figmaCornerRadiusValue: (n) => n.cornerRadius || 0,
    documentNodeSupportsRadiusHandles: () => true,
    nodeWithGeneratedRoundedRectPath: identity,
    utils: { clamp: (v, min, max) => Math.max(min, Math.min(v, max)) },
  };
  vm.createContext(context);
  const update = vm.runInContext([
    sourceBetween('function signedDocumentCornerRadiusDistance(', 'const roundedRectPathNodeTypes ='),
    sourceBetween('function updateDocumentNodeCornerRadius(', 'function updateLocalObjectCornerRadius('),
    'updateDocumentNodeCornerRadius',
  ].join('\n'), context);
  const base = { x: 90, y: 60, width: 200, height: 100, rotation: 27, cornerRadius: 0 };
  for (const node of [
    base, { ...base, parentId: parent.id },
    { ...base, rotation: 0 },
    { ...base, affineTransformOwned: true, localWidth: 200, localHeight: 100,
      absoluteTransform: { m00: -0.8, m01: 0.3, m02: 230, m10: 0.6, m11: 1.1, m12: -40 } },
  ]) {
    for (const corner of ['tl', 'tr', 'br', 'bl']) {
      for (const inset of [0, 24, 50]) {
        const local = { x: corner.endsWith('r') ? node.width - inset : inset, y: corner.startsWith('b') ? node.height - inset : inset };
        const m = node.absoluteTransform;
        const world = m ? { x: m.m00 * local.x + m.m01 * local.y + m.m02, y: m.m10 * local.x + m.m11 * local.y + m.m12 }
          : geometry.applySceneDocumentAncestorTransformToPoint(geometry.rotateSceneDocumentPoint(
            { x: node.x + local.x, y: node.y + local.y }, node.rotation,
            { x: node.x + node.width / 2, y: node.y + node.height / 2 },
          ), node);
        const result = update(node, corner, { worldX: world.x, worldY: world.y }, {});
        assert.ok(Math.abs(result.cornerRadius - inset) <= 0.02, `${corner} radius ${result.cornerRadius} != ${inset}`);
        assert.equal(node.cornerRadius, 0, 'pointer-down history stays immutable');
      }
    }
  }
  const markup = sourceBetween('function renderDocumentSelectionFrameMarkup(', 'function refreshDocumentSelectionFrameDom(');
  assert.doesNotMatch(markup, /showRadiusHandles\s*=\s*!rotatedChrome/);
});
