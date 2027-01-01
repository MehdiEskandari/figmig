import { renderHeader } from './react-chrome-test-support.mjs';
import {createInspectorExportNativeTestHarness,renderInspectorExportHost} from './inspector-export-react-test-support.mjs';
import {layerRow,renderLayersRows} from './layers-test-support.mjs';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { createSelectionController } from '../state/selection-controller.js';
import { createLocalObjectRecordUtils } from './local-object-record-utils.js';
import { applyNativeNodeStableDefaults } from './native-node-default-utils.js';
import { createParentResolutionUtils } from './parent-resolution-utils.js';

const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
const viewerCss = await readFile(new URL('../viewer.css', import.meta.url), 'utf8');
const fillSectionSource = await readFile(new URL('../inspector/fill-section.js', import.meta.url), 'utf8');

function sourceBetween(startMarker, endMarker) {
  const start = viewerSource.indexOf(startMarker);
  const end = viewerSource.indexOf(endMarker, start + startMarker.length);
  assert.notEqual(start, -1, `missing source marker: ${startMarker}`);
  assert.notEqual(end, -1, `missing source marker: ${endMarker}`);
  return viewerSource.slice(start, end);
}

test('Rectangle uses the native crosshair cursor', () => {
  assert.match(viewerCss, /--figma-cursor-frame: crosshair;/);
  assert.match(viewerCss, /\.viewport\.is-tool-shape\.is-shape-rectangle\s*\{[^}]*cursor:\s*var\(--figma-cursor-frame\)/s);
});

test('Rectangle radius handles follow the live Figma inside-hover lifecycle without rerendering', () => {
  assert.match(viewerCss, /\.document-radius-handle\s*\{[^}]*display:\s*none;/s);
  assert.match(viewerCss, /\.document-selection-frame\.is-radius-hovered \.document-radius-handle\s*\{[^}]*display:\s*block;/s);
  assert.match(viewerCss, /\.local-object\.is-active-local\.is-radius-hovered \.local-radius-handle/);
  assert.match(viewerSource, /function radiusHandleAtClientPoint\(ownerEl, selector, clientX, clientY\)/);
  assert.match(viewerSource, /function syncSelectionRadiusHandleHover\(clientX, clientY, buttons = 0\)/);
  assert.match(viewerSource, /selectionFrame\?\.classList\.toggle\('is-radius-hovered', documentHovered\)/);
  assert.match(viewerSource, /localObjectEl\?\.classList\.toggle\('is-radius-hovered', localHovered\)/);
  assert.match(viewerSource, /document\.addEventListener\('pointermove', \(event\) => \{\s*if \(clientPointInsideElement\(event\.clientX, event\.clientY, el\.viewport\)\) \{\s*syncSelectionRadiusHandleHover\(event\.clientX, event\.clientY, event\.buttons\);/);
  assert.doesNotMatch(
    sourceBetween('function syncSelectionRadiusHandleHover(', 'function clearSelectionRadiusHandleHover('),
    /renderCanvas|renderInspector|refreshSelectionChrome/,
  );
});

test('Rectangle radius drag follows Figma absolute corner inset geometry and live DOM feedback', () => {
  const geometry = sourceBetween(
    'function updateDocumentNodeCornerRadius(',
    'function startLocalPointDrag(',
  );
  assert.match(geometry, /const nextRadius = utils\.clamp\(currentDistance, 0, maxDocumentCornerRadius\(node\)\)/);
  assert.match(geometry, /const nextRadius = utils\.clamp\(currentDistance, 0, maxLocalCornerRadius\(item\)\)/);
  assert.doesNotMatch(geometry, /startRadius \+ currentDistance - startDistance/);
  assert.match(viewerSource, /function syncDocumentRadiusDragTooltip\(node = selectedNode\(\)\)/);
  assert.match(viewerSource, /function syncLocalRadiusDragTooltip\(item = localObjectForId\(state\.activeLocalObjectId\)\)/);
  assert.doesNotMatch(viewerSource, /activeLocalObject\(\)/);
  assert.match(viewerSource, /tooltip\.textContent = radiusDragTooltipText\(radius\)/);
  assert.match(viewerSource, /return `Radius \$\{utils\.formatMetric\(Math\.max\(Number\(radius\) \|\| 0, 0\)\)\}`/);
  assert.match(viewerSource, /const minimumOffset = 12 \* localChromeInverseScale\(\)/);
  assert.match(
    sourceBetween('function syncDocumentCornerRadiusInspectorDom(', 'function commitSelectedBranchPositionValue('),
    /publishInspectorAppearance\(\);\s*return true/,
  );
  assert.match(viewerCss, /\.corner-radius-drag-pill\s*\{[^}]*background:\s*var\(--document-selection-color, #0d99ff\);[^}]*font-size:\s*calc\(11px/s);
});

test('ordinary Rectangle resize preserves radius while Scale mode scales it', () => {
  const resize = sourceBetween(
    'function resizeNodeRecord(node, handle, point, modifiers = {})',
    'function normalizedNodeConstraintValue(',
  );
  const update = sourceBetween(
    'function updateNodeResize(event)',
    'function finishNodeResize(event)',
  );
  assert.match(resize, /if \(modifiers\.scaleCornerRadius && node\.cornerRadii\)/);
  assert.match(resize, /if \(modifiers\.scaleCornerRadius && typeof node\.cornerRadius === 'number'/);
  assert.match(update, /scaleCornerRadius:\s*scaleMode/);
});

test('native Rectangle preview cleanup removes orphaned source covers independently of the preview root', () => {
  const cleanup = sourceBetween(
    'function documentNodePreviewBoard()',
    'function syncMutationPreviewReleaseAfterDocumentDraw()',
  );
  const paintRelease = sourceBetween(
    'function endPaintMutationPreview(options = {})',
    'function beginInspectorMutationPreview(',
  );

  assert.match(cleanup, /function removeDocumentNodePreviewDom\(\)/);
  assert.match(cleanup, /node\?\.id === 'document-node-preview-root'/);
  assert.match(cleanup, /node\?\.classList\?\.contains\('document-node-preview-source-cover'\)/);
  assert.match(cleanup, /function pruneOrphanedDocumentNodePreviewDom\(\)/);
  assert.match(cleanup, /board\.querySelector\(':scope > #document-node-preview-root'\)/);
  assert.match(cleanup, /state\.documentNodePreview = null;\s*removeDocumentNodePreviewDom\(\);/);
  assert.match(paintRelease, /pruneOrphanedDocumentNodePreviewDom\(\);/);
});

test('Rectangle Fill Color uses the Figma variable autocomplete interaction path', () => {
  assert.match(viewerSource, /function fillHexAutocompleteMarkup\(input\)/);
  assert.match(viewerSource, /function fillHexAutocompleteVariables\(node, collection = 'fills', resources = null\)/);
  assert.match(viewerSource, /function moveFillHexAutocompleteSelection\(delta\)/);
  assert.match(viewerSource, /event\.key === 'ArrowDown' \|\| event\.key === 'ArrowUp'/);
  assert.match(viewerSource, /data-fill-hex-autocomplete-raw="true"/);
  assert.match(viewerSource, /data-color-picker-variable-id=/);
  assert.match(viewerCss, /\.design-fill-hex-autocomplete\s*\{[^}]*border-radius:\s*13px;[^}]*background:\s*#2c2c2c;/s);
  assert.match(viewerCss, /\.design-fill-hex-autocomplete-option\s*\{[^}]*height:\s*32px;/s);
  assert.match(viewerCss, /\.design-fill-hex-autocomplete-painted-row\s*\{[^}]*height:\s*24px;[^}]*border-radius:\s*5px;/s);
});

test('Rectangle Fill detaches a bound color variable through the shared paint mutation path', () => {
  const clickOwner = sourceBetween(
    "const paintVariableDetach = event.target.closest('[data-design-fill-variable-detach]');",
    "const paintOpenButton = event.target.closest('[data-design-paint-editor-open]');",
  );

  assert.match(clickOwner, /event\.preventDefault\(\);/);
  assert.match(clickOwner, /updatePaintCollection\(collection, index/);
  assert.match(clickOwner, /variableResolver\.resolveColor\(paintColorVariableId\(paint\), activeModes\)/);
  assert.match(clickOwner, /paintWithoutColorVariableBinding\(paint, resolvedColor\)/);
  assert.match(clickOwner, /colorPickerCommitOptionsForCollection\(collection/);
  assert.match(viewerCss, /\.design-fill-value-button\.has-variable\s*\{[^}]*width:\s*128px;/s);
  assert.match(viewerCss, /\.design-fill-variable-detach\s*\{[^}]*grid-column:\s*1;[^}]*justify-self:\s*end;[^}]*width:\s*24px;/s);
});

test('Rectangle Fill opacity matches the Figma text-input and percent-scrub lifecycle', () => {
  const opacityCommit = sourceBetween(
    'function commitDesignFillRowOpacityInput(input, options = {})',
    'function mediaAdjustmentPatch(',
  );
  const pointerOwner = sourceBetween(
    "el.inspectorBody.addEventListener('pointerdown', (event) => {",
    "el.inspectorBody.addEventListener('pointerover', (event) => {",
  );

  assert.match(opacityCommit, /updatePaintCollection\(collection, index/);
  assert.match(opacityCommit, /colorPickerRealtimeOptions/);
  assert.match(opacityCommit, /schedulePaintMutationRefresh/);
  assert.match(viewerSource, /data-design-fill-opacity-input/);
  assert.match(viewerSource, /fillOpacityInput\.select\(\)/);
  assert.match(viewerSource, /event\.key === 'Enter'[\s\S]*commitDesignFillRowOpacityInput\(fillOpacityInput/s);
  assert.match(viewerSource, /event\.key === 'Escape'[\s\S]*commitDesignFillRowOpacityInput\(fillOpacityInput/s);
  assert.doesNotMatch(viewerSource, /event\.key === 'Escape'[\s\S]{0,240}fillOpacityInput\.dataset\.lastCommittedValue/);
  assert.match(pointerOwner, /event\.target\.closest\('\.design-fill-opacity-handle'\)/);
  assert.doesNotMatch(pointerOwner, /event\.target\.closest\([^\n]*\.design-fill-opacity-scrub\.is-scrubbable/);
  assert.match(viewerCss, /\.design-fill-value-button\.is-color-fill\s*\{[^}]*width:\s*156px;[^}]*grid-template-columns:\s*14px 5px 77px 54px;/s);
  assert.match(viewerCss, /\.design-fill-opacity-input\s*\{[^}]*width:\s*38px;[^}]*font-size:\s*11px;[^}]*font-weight:\s*450;/s);
  assert.match(fillSectionSource, /data-design-action="paint-opacity"[\s\S]*data-design-step="0\.004"/);
});

test('Rectangle Fill visibility dims only the opacity number and preserves the row controls', () => {
  assert.doesNotMatch(viewerCss, /\.design-fill-row\.is-hidden\s*\{[^}]*opacity:/s);
  assert.match(viewerCss, /\.design-fill-row\.is-hidden \.design-fill-opacity-input\s*\{[^}]*color:\s*rgba\(var\(--ui-neutral-channel, 255, 255, 255\), 0\.4\);/s);
  assert.match(fillSectionSource, /title="Toggle visibility"[\s\S]*role="checkbox"[\s\S]*aria-checked=/);
  assert.match(fillSectionSource, /figmaIconMarkup\(paint\?\.visible === false \? 'paintEyeDisabled' : 'paintEye'\)/);
});

test('Rectangle Fill remove refreshes the skipped inspector path without losing scroll', () => {
  const removeOwner = sourceBetween(
    'function removePaintLayer(collection, index)',
    'function removeEffectLayer(index)',
  );
  const paintPreviewOwner = sourceBetween(
    'function beginPaintMutationPreview(collection, index, options = {})',
    'function endPaintMutationPreview(options = {})',
  );
  const addOwner = sourceBetween(
    'function addPaintLayer(collection)',
    'function addEffectLayer(',
  );

  assert.match(removeOwner, /skipSidebarPanel:\s*collection === 'fills'/);
  assert.match(removeOwner, /previewRealtime:\s*collection !== 'fills'/);
  assert.match(removeOwner, /if \(collection === 'fills'\) \{[\s\S]*preserveInspectorScrollAcrossDiscreteMutation\(\(\) => renderInspectorForDiscreteLiveMutation\(\)\);/);
  assert.match(addOwner, /previewRealtime:\s*collection !== 'fills'/);
  assert.match(paintPreviewOwner, /endInspectorMutationPreview\(\);[\s\S]*state\.paintMutationPreview = \{/);
});

test('Ellipse shares the native crosshair cursor', () => {
  assert.match(viewerCss, /\.viewport\.is-tool-shape\.is-shape-ellipse\s*\{[^}]*cursor:\s*var\(--figma-cursor-frame\)/s);
});

test('Rectangle mask and multi-edit buttons expose the live selection state', () => {
  const masked = renderHeader({ node: { isMask: true } });
  assert.match(masked, /aria-label="Remove mask"/);
  assert.match(masked, /aria-checked="true"/);
  assert.doesNotMatch(masked, /Boolean operations|design-header-mask-toggle-row/);
  for (const active of [true, false]) {
    const variant = renderHeader({ ports: { primitiveMulti: () => true, multiEdit: () => active } });
    assert.ok(variant.includes(active ? 'Stop multi-editing' : 'Multi-edit variants'));
    assert.doesNotMatch(variant, /Create component/);
  }
});

test('Rectangle and Ellipse offer Boolean operations and Edit object for unmasked selections', () => {
  for (const family of ['rectangle', 'ellipse']) {
    const header = renderHeader({ ports: { primitiveFamily: () => family } });
    for (const label of ['Create component', 'Use as mask', 'Boolean operations', 'Edit object']) {
      assert.ok(header.includes('aria-label="' + label + '"'), label);
    }
    assert.match(header, /data-design-action="toggle-vector-edit-mode"/);
    assert.doesNotMatch(header, /aria-label="More actions"/);
  }
});

test('Ellipse Edit object stays synthetic until the first vector point mutation', () => {
  const geometry = sourceBetween(
    'function editableEllipseVectorPath(node)',
    'function vectorEditSelectedPointSet(',
  );
  const pointMutation = sourceBetween(
    'function documentVectorNodeWithPoint(node, pointIndex, worldX, worldY)',
    'function documentVectorPointMarkup(node)',
  );

  assert.match(geometry, /const syntheticShape = node\.type === 'ELLIPSE'[\s\S]*isFigmaNativeLineNode\(node\)[\s\S]*'LINE'/);
  assert.match(geometry, /const svgPath = syntheticShape === 'ELLIPSE'[\s\S]*editableEllipseVectorPath\(node\)[\s\S]*syntheticShape === 'LINE'/);
  assert.match(geometry, /const hasClosedSeamDuplicate = !!\([\s\S]*pathGeometry\.closed[\s\S]*handles\.slice\(0, -1\)/);
  assert.match(viewerSource, /function editableVectorMutationHandles\(pathGeometry\)[\s\S]*pathGeometry\?\.handles[\s\S]*pathGeometry\?\.points/);
  assert.match(viewerSource, /for \(const subpath of pathGeometry\.subpaths \|\| \[\]\)[\s\S]*const closedSeam = !!\([\s\S]*subpath\?\.closed === true[\s\S]*resolvedPointMoves\.set\(lastHandleIndex, resolvedPointMoves\.get\(firstHandleIndex\)\)/);
  assert.match(viewerSource, /const attachedToAnchor = \([\s\S]*handle\.pointKey === 'control1'[\s\S]*segment\?\.start[\s\S]*handle\.pointKey === 'control2'[\s\S]*segment\?\.end/);
  assert.match(viewerSource, /resolvedPointMoves\.set\(attachedIndex, \{[\s\S]*handle\.x[\s\S]*deltaX[\s\S]*handle\.y[\s\S]*deltaY/);
  assert.match(viewerSource, /function editableVectorPathNormalizedToBounds\(nextPath, bounds, geometry\)[\s\S]*editableVectorPathFromSegments\(segments\)/);
  assert.match(viewerSource, /const bounds = vectorPathApproxBounds\(nextPath\)[\s\S]*const normalizedPath = editableVectorPathNormalizedToBounds\(nextPath, bounds, geometry\)/);
  assert.match(viewerSource, /const normalizedGeometry = \{[\s\S]*localWidth: width[\s\S]*vectorViewHeight: height[\s\S]*localTransform:[\s\S]*absoluteTransform:/);
  assert.match(viewerSource, /function documentVectorNodeWithEditablePath\(node, geometry, nextPath\)[\s\S]*const convertedVector = geometry\.syntheticShape === 'ELLIPSE' \|\| geometry\.syntheticShape === 'LINE'[\s\S]*if \(convertedVector\) \{[\s\S]*type: 'VECTOR'[\s\S]*nativeToolKind: 'vector'[\s\S]*nativeVectorPathRecord\(normalizedPath/);
  assert.match(viewerSource, /function createDocumentVectorPointHistorySnapshot\(label = '', options = \{\}\)[\s\S]*snapshot\.kind = 'document-vector-point'[\s\S]*snapshot\.vectorEditNodeId = nodeId/);
  assert.match(viewerSource, /function startDocumentVectorPointDrag\(nodeId, pointIndex, event\)[\s\S]*pushDocumentVectorPointHistorySnapshot\('edit vector point', \{[\s\S]*nodeId: node\.id/);
  assert.match(viewerSource, /function restoreDocumentVectorEditContextBeforeUndo\(\)[\s\S]*snapshot\?\.kind === 'document-vector-point'[\s\S]*enterDocumentVectorEditMode\(nodeId,[\s\S]*selectedPointIndices: snapshot\.selectedVectorPointIndices/);
  assert.match(viewerSource, /function enterDocumentVectorEditMode\(nodeId = state\.selectedId, options = \{\}\)[\s\S]*state\.selectedVectorPointIndices = Array\.isArray\(options\.selectedPointIndices\)/);
  assert.match(viewerSource, /case 'history\.undo':[\s\S]*restoreDocumentVectorEditContextBeforeUndo\(\)[\s\S]*shouldPreferLocalHistoryUndo\(\)/);
  assert.match(viewerSource, /snapshot\.kind === 'document-vector-point'[\s\S]*state\.vectorEditNodeId = restoredVectorEditNode && restoredVectorGeometry/);
  assert.match(pointMutation, /return documentVectorNodeWithEditablePath\(node, geometry, nextPath\)/);
  assert.match(pointMutation, /function documentVectorNodeWithPointWorldPosition\(node, pointIndices, property, worldValue\)/);
  assert.match(viewerSource, /state\.documentVectorPointDrag = \{[\s\S]*setPointerCaptureSafe\(el\.sceneStage, event\.pointerId\)/);
  assert.match(viewerSource, /captured\.vector\.source === 'document'[\s\S]*documentVectorNodeWithPointWorldPosition\(cloneNodeRecord\(current\), captured\.pointIndices, captured\.property, value\)[\s\S]*syncSelectedNodeFast\(\(\) => next/);
  assert.match(viewerSource, /state\.vectorEditNodeId === designTarget\.id && isDocumentVectorEditMode\(\)[\s\S]*inspectorPositionSlotMarkup\(\)/);
});

test('Rectangle mask action uses the shared click and mutation pipeline', () => {
  assert.match(viewerSource, /const maskSelectionAction = event\.target\.closest\('\[data-design-action="toggle-mask-selection"\]'\)/);
  assert.match(viewerSource, /setNodeChoice\('toggle-mask-selection', '', ''\)/);
  assert.match(viewerSource, /const enabled = !\(node\.mask === true \|\| node\.isMask === true\);\s*return \{ \.\.\.node, mask: enabled, isMask: enabled, maskType: normalizedMaskType\(node\) \};/);
  assert.match(viewerSource, /choiceNode && \(action === 'toggle-mask-selection' \|\| action === 'set-mask-type'\)[\s\S]*renderInspectorForDiscreteLiveMutation\(\)/);
});

test('masked primitives share Figma layer glyph and trailing Mask marker ownership', () => {
  assert.match(viewerSource, /case 'mask':[\s\S]*M3\.5 11a\.5\.5/);
  const masked=renderLayersRows([layerRow('mask',{mask:true,glyph:{kind:'static',key:'mask'}})]);
  assert.match(masked,/layer-icon--mask/); assert.match(masked,/layer-row-trail[\s\S]*Mask/);
  assert.match(viewerCss, /\.layer-row-trail\s*\{[^}]*width:\s*66px;[^}]*height:\s*24px;[^}]*padding-left:\s*10px;/s);
  assert.match(viewerCss, /\.layer-row\.has-trail \.layer-row-controls\s*\{[^}]*right:\s*27px;/s);
  assert.match(viewerCss, /\.layer-row\.has-trail:hover \.layer-row-trail\s*\{[^}]*visibility:\s*hidden;/s);
  assert.match(viewerCss, /\.layer-row-trail span\s*\{[^}]*font-size:\s*11px;[^}]*font-weight:\s*450;[^}]*line-height:\s*16px;/s);
  assert.match(viewerSource, /function syncLayerRowMaskPresentation\(node\)[\s\S]*insertAdjacentHTML\('beforebegin',[\s\S]*layer-row-trail/);
  assert.match(viewerSource, /action === 'toggle-mask-selection' \|\| action === 'set-mask-type'\)[\s\S]*syncLayerRowMaskPresentation\(choiceNode\)/);
});

function rectangleDefaults() {
  const page = { id: 'page:cover', type: 'PAGE', backgroundColor: '#FFFFFF' };
  const utils = createLocalObjectRecordUtils({
    state: { localObjects: [] },
    pageById: new Map([[page.id, page]]),
    sanitizeLocalObjectParentId: (value, selfId) => (
      typeof value === 'string' && value !== selfId ? value : null
    ),
    currentPage: () => page,
    worldRectForItem: (item) => item,
    currentPageBackgroundColor: () => '#FFFFFF',
    rgbaParts: () => ({ r: 255, g: 255, b: 255, a: 1 }),
  });
  return utils.localObjectDefaultsForKind('rectangle', page);
}

test('mirrored rectangle gesture resolves to the containing Cover frame', () => {
  const cover = {
    id: 'cover-frame',
    pageId: 'page:cover',
    type: 'FRAME',
    name: 'Cover',
    x: 100,
    y: 100,
    width: 1600,
    height: 960,
  };
  const nodeById = new Map([[cover.id, cover]]);
  const resolver = createParentResolutionUtils({
    state: { localObjects: [] },
    nodeById,
    pageNodeIds: new Map([['page:cover', [cover.id]]]),
    normalizedInteractionRect: (rect) => ({
      x: Number(rect.x) || 0,
      y: Number(rect.y) || 0,
      w: Number(rect.width) || 0,
      h: Number(rect.height) || 0,
    }),
    rectContainsRect: (outer, inner) => (
      inner.x >= outer.x
      && inner.y >= outer.y
      && inner.x + inner.width <= outer.x + outer.width
      && inner.y + inner.height <= outer.y + outer.height
    ),
    rectArea: (rect) => rect.width * rect.height,
    worldRectForItem: (item) => item,
    displayRectForNode: (node) => node,
    localObjectLookupForPage: () => new Map(),
    localObjectAcceptsChildren: () => false,
    localObjectEffectivelyVisible: () => true,
    localObjectContainerDepth: () => 0,
    documentNodeAcceptsLocalChildren: (node) => node.type === 'FRAME',
    nodeEffectivelyVisible: (node) => node.visible !== false,
    nodeDepth: () => 1,
  });

  assert.equal(
    resolver.bestDocumentParentIdForRect('page:cover', { x: 320, y: 240, width: 120, height: 80 }),
    cover.id,
  );
});

test('rectangle tool defaults match the stable Figma creation contract', () => {
  const defaults = rectangleDefaults();

  assert.equal(defaults.type, 'RECTANGLE');
  assert.equal(defaults.opacity, 1);
  assert.equal(defaults.cornerRadius, 0);
  assert.deepEqual(defaults.fills, [{
    type: 'SOLID',
    color: '#D9D9D9',
    opacity: 1,
    visible: true,
    blendMode: 'NORMAL',
  }]);
  assert.deepEqual(defaults.strokes, []);
  assert.equal(defaults.strokeWeight, 0);
  assert.equal(defaults.strokeAlign, 'INSIDE');
});

test('created rectangle names are one-based and scoped to the containing frame', () => {
  const namingSource = sourceBetween(
    'function nextDocumentNodeName(',
    'function addNodeToPageIndex(',
  );
  const resolveName = Function(
    'nodes',
    `'use strict'; ${namingSource}; return nextDocumentNodeName;`,
  )([
    { id: 'cover', parentId: 'page:cover', name: 'Cover' },
    { id: 'other-rectangle', parentId: 'other-frame', name: 'Rectangle 1' },
    { id: 'cover-rectangle-1', parentId: 'cover', name: 'Rectangle 1' },
    { id: 'cover-rectangle-2', parentId: 'cover', name: 'Rectangle 2' },
  ]);

  assert.equal(resolveName('Rectangle', 'empty-frame'), 'Rectangle 1');
  assert.equal(resolveName('Rectangle', 'cover'), 'Rectangle 3');

  const rectangleCreation = sourceBetween(
    'function nativeDocumentNodeFromDraft(draft)',
    'function nativeDocumentNodeRecord(options = {})',
  );
  assert.match(
    rectangleCreation,
    /:\s*nextDocumentNodeName\(\s*localObjectKindLabel\(kind\),\s*kind === 'frame' \? null : parentId/,
  );
});

test('created rectangle declares all stable non-geometry semantics', () => {
  const node = applyNativeNodeStableDefaults({
    opacity: 0.2,
    blendMode: 'MULTIPLY',
    effects: [{ type: 'DROP_SHADOW' }],
    exportSettings: [{ format: 'PNG' }],
    reactions: [{ action: 'NAVIGATE' }],
    mask: true,
    isMask: true,
  }, 'rectangle');

  assert.equal(node.opacity, 1);
  assert.equal(node.blendMode, 'NORMAL');
  assert.deepEqual(node.effects, []);
  assert.deepEqual(node.exportSettings, []);
  assert.deepEqual(node.reactions, []);
  assert.equal(node.mask, false);
  assert.equal(node.isMask, false);
});

test('imported templates cannot overwrite stable rectangle creation semantics', () => {
  const templateApplication = sourceBetween(
    'function applyImportedNodeSchemaTemplate(node, kind',
    'function nativeStarPoints(',
  );

  for (const field of ['effects', 'blendMode', 'opacity', 'exportSettings', 'reactions', 'isMask']) {
    assert.doesNotMatch(
      templateApplication,
      new RegExp(`['\"]${field}['\"]`),
      `${field} must remain owned by the tool-created node`,
    );
  }
});

test('native nodes with no export settings do not fabricate a default export row', () => {
  const node={id:'native',pageId:'page',type:'RECTANGLE',width:100,height:60},h=createInspectorExportNativeTestHarness({documents:[node],locals:[]});
  assert.equal(h.store.getState().snapshot.settings.length,0);assert.doesNotMatch(renderInspectorExportHost(h.store),/design-export-row/);assert.equal(Object.hasOwn(h.env.nodeById.get(node.id),'exportSettings'),false);
});

test('rectangle creation converges canvas, layers, and inspector selection state', () => {
  const creationSource = sourceBetween(
    'function createNativeDocumentNodeFromDraft(draft, options = {})',
    'function nativeVectorPathRecord(',
  );
  const finalizeSource = sourceBetween(
    'function structuralMutationFinalize(selectedId, options = {})',
    'function wrapNodeSelection(',
  );
  const focusSource = sourceBetween(
    'function focusDocumentSelection(nodeId, options = {})',
    'function selectCurrentPageForInspector(options = {})',
  );

  assert.match(creationSource, /structuralMutationFinalize\(nextNode\.id/);
  assert.match(finalizeSource, /focusDocumentSelection\(selectedId/);
  assert.match(focusSource, /selectionController\.commit\(\{/);
  assert.match(focusSource, /selectedId:\s*node\.id/);
  assert.match(focusSource, /selectedLayerTreeId:\s*node\.id/);
  assert.match(focusSource, /selectedLayerTreeIds:\s*\[node\.id\]/);
  assert.match(focusSource, /syncSelectionSurfaces\(\{/);

  const state = {
    selectedId: null,
    selectedLayerTreeId: null,
    selectedLayerTreeIds: [],
    layerSelectionAnchorId: null,
    activeLocalObjectId: null,
    activeCommentId: null,
    pendingScrollNodeId: null,
    pendingCenterNodeId: null,
    layerKeyboardNavigationActive: false,
  };
  createSelectionController(state).commit({
    targetKind: 'doc',
    selectedId: 'rectangle:1',
    pendingScrollNodeId: 'rectangle:1',
  });

  assert.equal(state.selectedId, 'rectangle:1');
  assert.equal(state.selectedLayerTreeId, 'rectangle:1');
  assert.deepEqual(state.selectedLayerTreeIds, ['rectangle:1']);
  assert.equal(state.layerSelectionAnchorId, 'rectangle:1');
  assert.equal(state.activeLocalObjectId, null);
});

test('page-root creation prepends the new node while nested creation appends it', () => {
  const insertion = sourceBetween(
    'function insertNativeDocumentNode(nextNode, options = {})',
    'function nativeVectorPathRecord(',
  );

  assert.match(insertion, /if \(parentId === nextNode\.pageId\)/);
  assert.match(insertion, /siblingIds\.unshift\(nextNode\.id\)/);
  assert.match(insertion, /else \{\s*siblingIds\.push\(nextNode\.id\)/);
  assert.match(insertion, /normalizeSiblingOrder\(parentId\)/);

  const normalization = sourceBetween(
    'function normalizeSiblingOrder(parentId)',
    'function siblingOrderState(nodeId)',
  );
  assert.match(normalization, /const pageRoot = pageById\.has\(parentId\)/);
  assert.match(normalization, /layerTreeSceneIndexForStoredSibling\(storedIndex, nextChildIds\.length, pageRoot\)/);
});

test('frame, rectangle, and ellipse share reverse, Shift-square, and Alt-center draft geometry', () => {
  const update = sourceBetween(
    'function updateDraft(event)',
    'function finishDocumentTextDraft(',
  );

  assert.match(update, /draftKind === 'frame' \|\| draftKind === 'ellipse' \|\| draftKind === 'rectangle'/);
  assert.match(update, /fromCenter:\s*event\.altKey/);
  assert.match(update, /state\.draftObject\.startX = draftRect\.startX/);
  assert.match(update, /state\.draftObject\.endX = draftRect\.endX/);
});

test('draft start clears selection through the shared pipeline and patches overlay DOM first', () => {
  const start = sourceBetween(
    'function startDraft(event)',
    'function updateDraft(event)',
  );

  assert.match(start, /selectCurrentPageForInspector\(\{ render: false \}\)/);
  assert.match(start, /syncSelectionSurfaces\(\{/);
  assert.match(start, /skipInspector:\s*true/);
  assert.match(start, /skipCanvas:\s*true/);
  assert.match(start, /const draftPatched = syncDraftObjectDom\(\)/);
  assert.match(start, /const selectionPatched = refreshSelectionChromeFast\(\{ skipInspector: true \}\)/);
  assert.match(start, /if \(!draftPatched \|\| !selectionPatched\)/);
});

test('rectangular native nodes retain the owner-qualified parent selected by the mixed scene resolver', () => {
  const creation = sourceBetween(
    'function nativeDocumentNodeFromDraft(draft)',
    'function nativeDocumentNodeRecord(options = {})',
  );

  assert.match(creation, /const parentProbeRect = frameParentProbePoint/);
  assert.match(creation, /bestSceneParentForRect\(page\.id, parentProbeRect\)/);
  assert.match(creation, /nativeDocumentLocalPosition\(/);
  assert.match(creation, /m02:\s*localPosition\.x/);
  assert.match(creation, /m12:\s*localPosition\.y/);
  assert.match(creation, /parentOwner:\s*parentId === page\.id \? undefined : parent\.owner/);
});

test('native insertion reflows an eligible auto-layout parent and returns the reflowed record', () => {
  const insertion = sourceBetween(
    'function createNativeDocumentNodeFromDraft(draft',
    'function nativeVectorPathRecord(',
  );

  assert.match(insertion, /const insertedNode = insertNativeDocumentNode\(nextNode\) \|\| nextNode/);
  assert.match(insertion, /autoLayoutInfo\(parentDraft\)/);
  assert.match(insertion, /autoLayoutReflowEntriesForDraft\(cloneNodeRecord\(parentDraft\)/);
  assert.match(insertion, /includeAncestors:\s*true/);
  assert.match(insertion, /const insertedNode = nodeById\.get\(nextNode\.id\) \|\| nextNode/);
  assert.match(insertion, /return insertedNode/);
});

test('native tool geometry bypasses the generic incremental scene re-link path', () => {
  const eligibility = sourceBetween(
    'function incrementalDeriveNodeIsSafe(prev, next, options = {})',
    'function refreshAfterNodeMutation(options = {})',
  );

  assert.match(eligibility, /if \(isNativeToolDocumentNode\(next, currentPage\(\)\)\) return false/);
});

test('click-only shapes feed centered geometry into the existing native finalize owner', () => {
  const finish = sourceBetween(
    'function finishDraft(event)',
    'function cancelDraftInteraction(',
  );

  assert.match(finish, /event\?\.type === 'pointerup'/);
  assert.match(finish, /nativeShapeClickCreationRect\(\{/);
  assert.match(finish, /dragThreshold:\s*CONST\.MOVE_MARQUEE_DRAG_THRESHOLD_PX/);
  assert.match(finish, /clickCreation:\s*true/);
  assert.match(finish, /startX:\s*clickRect\.startX/);
  assert.match(finish, /endY:\s*clickRect\.endY/);
  assert.match(finish, /parentProbePoint:\s*\{/);
  assert.match(finish, /x:\s*draft\.anchorX/);
  assert.match(finish, /y:\s*draft\.anchorY/);
  assert.match(finish, /createNativeDocumentNodeFromDraft\(draft/);
});

test('Section and Slice click creation remain top-level regions', () => {
  const creation = sourceBetween(
    'function buildLocalObjectFromDraft(draft)',
    'function nativeDocumentNodeFromDraft(draft)',
  );

  assert.match(creation, /parentId: kind === 'section' \|\| kind === 'slice'\s*\? null\s*:\s*bestLocalObjectParentIdForRect/);
});

test('click-only and dragged Frames share the white native default', () => {
  const creation = sourceBetween(
    'function nativeDocumentNodeFromDraft(draft)',
    'function nativeDocumentNodeRecord(options = {})',
  );

  assert.match(creation, /return applyImportedNodeSchemaTemplate\(node, kind, page\)/);
  assert.doesNotMatch(creation, /stableNode\.fills/);
});

test('click-only Frame uses the page root while dragged Frame keeps parent resolution', () => {
  const creation = sourceBetween(
    'function nativeDocumentNodeFromDraft(draft)',
    'function nativeDocumentNodeRecord(options = {})',
  );

  assert.match(creation, /const clickFrameRoot = kind === 'frame' && draft\.clickCreation === true/);
  assert.match(creation, /const pointParent = clickFrameRoot \|\| sectionRoot\s*\? \{ id: page\.id, owner: 'document' \}/);
  assert.match(creation, /const extentParent = kind === 'frame' && !clickFrameRoot/);
});
