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
  assert.equal((sceneHits.match(/connectorPointHit\(/g) || []).length >= 2, true);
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
