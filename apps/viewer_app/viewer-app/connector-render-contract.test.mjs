import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import { createPositionTestPresentation } from '../inspector/inspector-position-react-test-support.mjs';

const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
const viewerCss = await readFile(new URL('../viewer.css', import.meta.url), 'utf8');
const sceneGraphSource = await readFile(new URL('../scene-graph.js', import.meta.url), 'utf8');

function sourceBetween(startMarker, endMarker) {
  const start = viewerSource.indexOf(startMarker);
  const end = viewerSource.indexOf(endMarker, start + startMarker.length);
  assert.notEqual(start, -1, `missing source marker: ${startMarker}`);
  assert.notEqual(end, -1, `missing source marker: ${endMarker}`);
  return viewerSource.slice(start, end);
}

test('Connector owns one rounded SVG document path with explicit endpoint caps', () => {
  const renderOwner = sourceBetween(
    'function renderConnectorSvgNode(',
    'function renderSceneDocumentNode(',
  );
  const documentNodeOwner = sourceBetween(
    'function renderSceneDocumentNode(',
    'function renderSceneDocumentNodeMarkup(',
  );
  const renderClass = sourceBetween(
    'function documentRenderClass(',
    'function sanitizeSvgId(',
  );

  assert.match(renderOwner, /connectorRoutePoints\(node, nodeById\)/);
  assert.match(renderOwner, /connectorRoundedPathData\(localPoints, connectorCornerRadius\(node\)\)/);
  assert.match(renderOwner, /connectorEndpointCapMarkup\(/);
  assert.match(renderOwner, /stroke-linejoin="round"/);
  assert.match(documentNodeOwner, /renderClass === 'connector'/);
  assert.match(documentNodeOwner, /renderConnectorSvgNode\(node, sceneBounds\)/);
  assert.match(renderClass, /isFigmaConnectorNode\(node\)[\s\S]*return 'connector'/);
  assert.match(sceneGraphSource, /node\.type === "CONNECTOR"\) return "CONNECTOR"/);
  assert.match(sceneGraphSource, /kind === "CONNECTOR"\) return "connector"/);
});

test('Connector selection is endpoint-only chrome and never inherits the generic AABB carrier', () => {
  const selectionMarkup = sourceBetween(
    'function renderConnectorSelectionChromeMarkup(',
    'function renderDocumentSelectionFrameMarkup(',
  );
  const selectionOwner = sourceBetween(
    'function renderDocumentSelectionFrameMarkup(',
    'function refreshDocumentSelectionFrameDom(',
  );

  assert.match(selectionMarkup, /data-connector-selection="true"/);
  assert.match(selectionMarkup, /connectorEndpointAnchorPoints\(node, nodeById\)/);
  assert.match(selectionMarkup, /data-connector-endpoint="start"/);
  assert.match(selectionMarkup, /data-connector-endpoint="end"/);
  assert.match(selectionOwner, /isFigmaConnectorNode\(chromeNode\)[\s\S]*return renderConnectorSelectionChromeMarkup\(chromeNode, sceneBounds\)/);
  assert.match(viewerCss, /\.document-selection-frame--connector\s*\{[^}]*box-shadow:\s*none;/s);
  assert.match(viewerCss, /\.document-connector-endpoint-handle\s*\{[^}]*fill:\s*#ffffff;[^}]*stroke:\s*var\(--document-selection-color/s);
});

test('Connector endpoint handles own attach, free-drop, atomic lifecycle, and one-step history behavior', () => {
  const endpointLifecycle = sourceBetween(
    'function connectorEndpointTargetAtWorldPoint(',
    'function startDocumentVectorPointDrag(',
  );
  const chromePointerOwner = sourceBetween(
    'function handleDocumentChromePointerDown(',
    "el.sceneStageContent?.addEventListener('pointerdown'",
  );
  const primaryPointerOwner = sourceBetween(
    'function primaryPointerInteractionId(',
    'function stopInteractionEdgeAutoPan(',
  );
  const pointerUpdateOwner = sourceBetween(
    'function updatePrimaryPointerInteraction(',
    'function runInteractionEdgeAutoPanFrame(',
  );
  const pointerCompletionOwner = sourceBetween(
    'function cancelPrimaryPointerAction(',
    "document.addEventListener('pointerup', completePointerAction)",
  );

  assert.match(viewerCss, /\.document-connector-endpoint-handle\[data-connector-endpoint-editable="true"\]\s*\{[^}]*pointer-events:\s*all;[^}]*cursor:\s*move;/s);
  assert.match(endpointLifecycle, /nodeEffectivelyLocked\(connector\)/);
  assert.match(chromePointerOwner, /data-connector-endpoint[\s\S]*startConnectorEndpointDrag/);
  assert.match(endpointLifecycle, /connectorEndpointForWorldPoint\([\s\S]*freePosition:\s*event\.metaKey === true \|\| event\.ctrlKey === true/);
  assert.match(endpointLifecycle, /rawDocumentHitCandidatesAtWorldPoint/);
  assert.match(endpointLifecycle, /connectorNodeWithEndpoint/);
  assert.match(endpointLifecycle, /state\.connectorEndpointDrag\s*=\s*\{/);
  assert.match(endpointLifecycle, /nextImmediatePointerInteractionId\(\s*'document-connector-endpoint'/);
  assert.match(endpointLifecycle, /prepareConnectorEndpointImmediatePreview\(state\.connectorEndpointDrag, connector\)/);
  assert.match(endpointLifecycle, /source: 'canvas-connector-endpoint'[\s\S]*phase: 'start'/);
  assert.match(endpointLifecycle, /syncNodeBranchRecordsFast\([\s\S]*interactionId: dragState\.interactionId[\s\S]*phase: 'update'/);
  assert.match(endpointLifecycle, /cancelConnectorEndpointDrag[\s\S]*syncNodeBranchRecordsFast\([\s\S]*phase: 'cancel'/);
  assert.doesNotMatch(endpointLifecycle, /syncNodeRecord\(dragState\.nodeId/);
  assert.match(endpointLifecycle, /publishImmediateDocumentPresentation\([\s\S]*phase: 'commit'/);
  assert.match(endpointLifecycle, /pushDocumentNodeChangesHistorySnapshot\('move connector endpoint'/);
  assert.match(endpointLifecycle, /persistLocalScene\(\)/);
  assert.match(primaryPointerOwner, /state\.connectorEndpointDrag[\s\S]*return state\.connectorEndpointDrag\.pointerId/);
  assert.match(pointerUpdateOwner, /state\.connectorEndpointDrag[\s\S]*updateConnectorEndpointDrag\(event\)/);
  assert.match(pointerCompletionOwner, /cancelConnectorEndpointDrag\(event\)/);
  assert.match(pointerCompletionOwner, /finishConnectorEndpointDrag\(event\)/);
});

test('Only a fully detached connector owns whole-path drag and it preserves exact route hit testing', () => {
  const selectedDragHit = sourceBetween(
    'function selectedNodeDragCandidateAtClientPoint(',
    'function worldPointInsideRect(',
  );
  const dragEligibility = sourceBetween(
    'function nodeSupportsDocumentDrag(',
    'function moveNodeRecord(',
  );
  const moveOwner = sourceBetween(
    'function moveNodeRecord(',
    'function normalizedNativeToolGeometryNode(',
  );

  assert.match(dragEligibility, /isFigmaConnectorNode\(node\) && !connectorCanMoveWhole\(node\)/);
  assert.match(selectedDragHit, /isFigmaConnectorNode\(node\)[\s\S]*connectorPointHit\(node, nodeById/);
  assert.match(moveOwner, /isFigmaConnectorNode\(node\)[\s\S]*connectorNodeTranslated\(node, dx, dy, nodeById\)/);
});

test('Connector hit testing rejects the route AABB outside the stroked path', () => {
  const rawHits = sourceBetween(
    'function rawDocumentHitCandidatesAtWorldPoint(',
    'function documentHitCandidatesAtWorldPoint(',
  );
  const sceneHits = sourceBetween(
    'function hitTestNodeAtWorldPoint(',
    'function hoverNodeAtClientPoint(',
  );

  assert.match(rawHits, /isFigmaConnectorNode\(node\)[\s\S]*connectorPointHit\(/);
  assert.match(rawHits, /connectorStrokeWeight\(node\) \* 0\.5/);
  assert.equal((sceneHits.match(/exactGeometryHit/g) || []).length >= 2, true);
  const fallback = viewerFunctionSource(viewerSource, 'fallbackPointHitsShape');
  assert.match(fallback, /isFigmaConnectorNode\(node\)[\s\S]*connectorPointHit\(/);
  assert.equal((sceneHits.match(/fallbackPointHitsShape\(/g) || []).length, 3);
});

test('Connector inspector is its own evidence-backed section sequence', () => {
  const routeOwner = viewerFunctionSource(viewerSource, 'designInspectorFirstSectionRoute');
  const panelOwner = sourceBetween(
    "if (firstSectionRoute === 'connector')",
    "if (firstSectionRoute === 'line')",
  );

  assert.match(routeOwner, /isFigmaConnectorNode\(node\)[\s\S]*return 'connector'/);
  assert.match(panelOwner, /designConnectorSectionMarkup\(designTarget\)/);
  assert.match(panelOwner, /inspectorPositionSlotMarkup\(\)/);
  const position = createPositionTestPresentation().read({ node: { id: 'connector', type: 'CONNECTOR' } });
  assert.equal(position.visible, true);
  assert.equal(position.rotateEnabled, false);
  assert.equal(position.flipEnabled, true);
  assert.match(panelOwner, /inspectorLayoutSlotMarkup\(\)/);
  assert.match(panelOwner, /figmaAppearanceSectionMarkup\(designTarget\)/);
  assert.match(panelOwner, /designStrokeSectionMarkup\(designTarget\)/);
  assert.match(panelOwner, /designSelectionColorsSectionMarkup\(designTarget\)/);
  assert.match(panelOwner, /inspectorExportSlotMarkup\(\)/);
  assert.doesNotMatch(panelOwner, /designFillSectionMarkup|designEffectsSectionMarkup|designAutoLayoutSectionMarkup/);
  assert.match(viewerSource, /function designShowsSelectionUtilitySections\(node\)[\s\S]*?isFigmaConnectorNode\(node\)/);
});

test('empty parts of an ellipse and a diagonal line remain empty in fallback indexes', async () => {
  const { isFigmaNativeLineNode, nativeLineGeometryFromEndpoints, nativeLinePointHit } = await import('./native-line-geometry-utils.js');
  const deps = {
    isFigmaNativeLineNode, nativeLinePointHit, state: { viewport: { scale: 1 } },
    sceneDocumentSourceEffectivelyVisible: () => true, isFigmaConnectorNode: () => false,
    selectionAffinePointHit: () => null, utils: { clampUnitOpacity: () => 1 },
    maskInteractionLocalPoint: (_node, x, y) => ({x, y}),
    documentRenderClass: () => 'paintedBox', nodeHasVisibleFill: () => true,
    nodeHasVisibleStroke: () => false, booleanResultNeedsComposedRendering: () => false,
    gpuPaintedShapeKind: () => 'ellipse',
  };
  const code = ['maskNodeOwnInteractionGeometryHit', 'affineDocumentNodeWorldPointHit', 'fallbackPointHitsShape']
    .map(name => viewerFunctionSource(viewerSource, name)).join('\n');
  const hit = Function(...Object.keys(deps), code + '\nreturn fallbackPointHitsShape;')(...Object.values(deps));
  const line = { type: 'LINE', ...nativeLineGeometryFromEndpoints(581,240,792,360) };
  assert.equal(hit(line, 615, 325), false);
  assert.equal(hit(line, 680, 299), true);
  const ellipse = {type:'ELLIPSE',width:236,height:136};
  assert.equal(hit(ellipse, 12, 12), false);
  assert.equal(hit(ellipse, 118, 68), true);
});

test('stroke-only boxes let clicks through the hollow center and retain the painted contour', async () => {
  const { selectionAffineLocalPoint, selectionAffinePointHit } = await import('./selection-hit-geometry.js');
  const { decodedCornerRadiiValues } = await import('./corner-smoothing-geometry.js');
  const deps = {
    selectionAffineLocalPoint, selectionAffinePointHit, decodedCornerRadiiValues,
    documentVectorLocalPointFromWorld: (node, _geometry, point) => ({ x: point.x - node.x, y: point.y - node.y }),
    utils: { clampUnitOpacity: () => 1 },
    sceneDocumentSourceEffectivelyVisible: () => true, isFigmaConnectorNode: () => false,
    isFigmaNativeLineNode: () => false, booleanResultNeedsComposedRendering: () => false,
    documentRenderClass: () => 'paintedBox', gpuPaintedShapeKind: node => node.type === 'ELLIPSE' ? 'ellipse' : 'rect',
  };
  const code = [
    'visibleRenderablePaints', 'nodeHasVisibleFill', 'nodeHasVisibleStroke', 'strokeSideWeights',
    'figmaCornerRadiiValues', 'clampCornerRadiusMetric', 'normalizedCornerRadiiForSize',
    'maskInteractionLocalPoint', 'maskInteractionPointInsideRoundedRect', 'maskInteractionPointOnShapeStroke',
    'maskNodeOwnInteractionGeometryHit', 'affineDocumentNodeWorldPointHit', 'fallbackPointHitsShape',
  ].map(name => viewerFunctionSource(viewerSource, name)).join('\n');
  const transforms = await readFile(new URL('./scene-document-transform-utils.js', import.meta.url), 'utf8');
  const strokeCode = ['normalizedStrokeAlign', 'strokeAlignmentOutsets']
    .map(name => viewerFunctionSource(transforms, name)).join('\n');
  const { hit, mask } = Function(...Object.keys(deps), code + '\n' + strokeCode
    + '\nreturn {hit: fallbackPointHitsShape, mask: maskNodeOwnInteractionGeometryHit};')(...Object.values(deps));
  const paint = { type: 'SOLID', color: '#000000' };
  const rect = {
    type: 'RECTANGLE', x: 10, y: 30, width: 100, height: 60,
    strokes: [paint], strokeWeight: 6, strokeAlign: 'INSIDE',
  };
  for (const testHit of [hit, mask]) {
    for (const type of ['RECTANGLE', 'ELLIPSE']) {
      const shape = { ...rect, type };
      assert.equal(testHit(shape, 60, 60), false);
      assert.equal(testHit(shape, 15, 60), true);
      assert.equal(testHit(shape, 17, 60), false);
      assert.equal(testHit({ ...shape, strokeAlign: 'CENTER' }, 8, 60), true);
      assert.equal(testHit({ ...shape, strokeAlign: 'CENTER' }, 14, 60), false);
      assert.equal(testHit({ ...shape, strokeAlign: 'OUTSIDE' }, 5, 60), true);
      assert.equal(testHit({ ...shape, strokeAlign: 'OUTSIDE' }, 10, 60), true);
      assert.equal(testHit({ ...shape, strokeAlign: 'OUTSIDE' }, 11, 60), false);
      assert.equal(testHit({ ...shape, strokeWeight: 30 }, 60, 60), true);
      assert.equal(testHit({ ...shape, fills: [paint] }, 60, 60), true);
      assert.equal(testHit({ ...shape, fills: [{ ...paint, visible: false }] }, 60, 60), false);
    }
    const rounded = { ...rect, cornerRadii: { topLeft: 20 } };
    assert.equal(testHit(rounded, 11, 31), false);
    assert.equal(testHit(rounded, 18, 38), true);
    assert.equal(testHit(rounded, 22, 42), false);
    assert.equal(testHit(rounded, 109, 31), true);
    const topOnly = { ...rect, strokeWeight: 0, strokeTopWeight: 7 };
    assert.equal(testHit(topOnly, 60, 36), true);
    assert.equal(testHit(topOnly, 11, 60), false);
    assert.equal(testHit({ ...rect, type: 'FRAME' }, 60, 60), true);

    // A rotated, stretched ellipse has a world box 120×100, local box 100×60.
    const rotated = {
      ...rect, type: 'ELLIPSE', width: 120, height: 100, localWidth: 100, localHeight: 60,
      absoluteTransform: { m00: 0, m01: -2, m02: 130, m10: 1, m11: 0, m12: 30 },
    };
    assert.equal(testHit(rotated, 70, 80), false);
    assert.equal(testHit(rotated, 120, 80), true);
    assert.equal(testHit(rotated, 116, 80), false);
    assert.equal(testHit({ ...rotated, strokeAlign: 'OUTSIDE' }, 140, 80), true);
    assert.equal(testHit({ ...rotated, strokeAlign: 'OUTSIDE' }, 144, 80), false);
  }
});
