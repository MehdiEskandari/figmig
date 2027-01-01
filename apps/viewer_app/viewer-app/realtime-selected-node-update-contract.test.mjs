import { createLayersDisclosureHarness } from './layers-disclosure-test-harness.mjs';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { createTextInputHistory } from './text-input-history.js';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import * as Y from 'yjs';

import {
  decodedTextGlyphOutlines,
  decodedTextLineSegments,
} from './decoded-text-line-utils.js';
import { canvasSelectionAccessibilitySemantics } from './canvas-accessibility-utils.js';
import {
  decodedTextLineHeight,
  normalizedTextMetricLetterSpacingAdjustmentPx,
  normalizedTextMetricScaleX,
} from './text-editor-metric-continuity.js';
import {
  remapTextSelection,
  sharedRecordKeysFromEvents,
  sharedRecordToPlain,
  writeSharedRecord,
} from './realtime-record-map.js';
import {
  normalizeTextStyleRuns,
  textStyleRunsFromDecodedSegments,
} from './text-style-run-utils.js';
import { createDocumentAssetResolver } from './document-asset-resolver.js';
import { decodedCornerRadiiValues } from './corner-smoothing-geometry.js';
import { linearGradientProjectionAttrs } from './gradient-utils.js';
import { imageEditorScaleMode } from './image-toolbar-presets.js';
import { createNodeTypeUtils } from './node-type-utils.js';
import { createVectorShapeMetadataUtils } from './vector-shape-utils.js';
import { createComponentPropertyHelpers } from '../core/component-properties.js';
import {
  nodeWithTextTruncationChoice,
  textTruncationEnabled,
  visibleTruncatedTextLines,
} from './text-truncation.js';

const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
const iosManifest = JSON.parse(await readFile(
  new URL('../../converter_app/jobs/f5c80a10fdcd499e89d2ffc532415f60/manifest.json', import.meta.url),
  'utf8',
));
const iosNodeById = new Map(iosManifest.nodes.map((node) => [node.id, node]));
const videosManifest = JSON.parse(await readFile(
  new URL('../../converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest.json', import.meta.url),
  'utf8',
));
const videosNodeById = new Map(videosManifest.nodes.map((node) => [node.id, node]));

function sourceBetween(startMarker, endMarker) {
  const start = viewerSource.indexOf(startMarker);
  const end = viewerSource.indexOf(endMarker, start + startMarker.length);
  assert.notEqual(start, -1, `missing source marker: ${startMarker}`);
  assert.notEqual(end, -1, `missing source marker: ${endMarker}`);
  return viewerSource.slice(start, end);
}

function connectDocs(left, right) {
  Y.applyUpdateV2(right, Y.encodeStateAsUpdateV2(left), 'remote-bootstrap');
  Y.applyUpdateV2(left, Y.encodeStateAsUpdateV2(right), 'remote-bootstrap');
}

function injectedRealtimeNodeObserver({
  nodeById,
  initialNodeById,
  rt,
  caches,
  commitNodeRecord,
  renderSidebarPanel,
  renderCanvas,
  applyNodeStyleRefs,
  syncActiveDocumentTextEditorFromRealtime = () => {},
  reconcileActiveGradientEditorAfterRealtimeNode = () => {},
  rebuildRealtimeNodeCollections = () => {
    throw new Error('ordinary visible-property updates must not rebuild structural collections');
  },
  reconcileSelectionAfterRealtimeNodeStructure = () => {
    throw new Error('ordinary visible-property updates must not reconcile selection');
  },
  renderQuickToolbar = () => {},
}) {
  const rebuildPredicateSource = sourceBetween(
    'function realtimeNodeCollectionsNeedRebuild(previousNode, nextNode)',
    'function rebuildRealtimeNodeCollections()',
  );
  const applySnapshotSource = sourceBetween(
    'function applyRealtimeNodeSnapshot(nodesMap)',
    'function applyRealtimeNodeEntry(nodeId, value)',
  );
  const applySource = sourceBetween(
    'function applyRealtimeNodeEntry(nodeId, value)',
    'function handleRealtimeMutationsAcknowledged(event)',
  );
  const clearCachesSource = sourceBetween(
    'function clearDerivedNodeCaches(options = {})',
    'function finalizeInteractiveDerivedCaches()',
  );
  const realtimeBinding = sourceBetween(
    'function bindRealtimeMutationMirror()',
    'function renderAfterRealtimePageMutation(previousPageId)',
  );
  const nodeObserverSource = realtimeBinding.slice(
    realtimeBinding.indexOf('rt.nodes.observeDeep'),
    realtimeBinding.indexOf('rt.meta.observeDeep'),
  );

  return Function(
    'nodeById',
    'initialNodeById',
    'rt',
    'sharedRecordKeysFromEvents',
    'sharedRecordToPlain',
    'repairLegacyEmptyDetachedInstance',
    'applyNodeStyleRefs',
    'syncActiveDocumentTextEditorFromRealtime',
    'reconcileActiveGradientEditorAfterRealtimeNode',
    'cloneNodeRecord',
    'textContentForNode',
    'commitNodeRecord',
    'rebuildRealtimeNodeCollections',
    'reconcileSelectionAfterRealtimeNodeStructure',
    'renderQuickToolbar',
    'renderSidebarPanel',
    'renderCanvas',
    'clearSceneDocumentTileDeferredBackfill',
    'clearSceneDocumentTileImageCache',
    'clearSceneDocumentNodeImageCache',
    'depthCache',
    'orderPathCache',
    'overridePathCache',
    'instanceDataCache',
    'vectorWrapperShapeKindCache',
    'symbolDefaultComponentPropsCache',
    'symbolVariantTextCache',
    'layerTreeCacheByPageId',
    `"use strict";
      let applyingRealtimeUpdate = false;
      let sceneGraphView = { revision: "stale" };
      const orderedVisiblePageDocumentNodesCache = new Map([["stale-page", []]]);
      let documentContentRevision = 12;
      let vectorWrapperShapeKindNodeCache = new WeakMap();
      function syncNodeRecord(nodeId, nextNode) {
        return commitNodeRecord(nodeId, nextNode, applyingRealtimeUpdate);
      }
      function autoLayoutInfo() { return null; }
      function applyRealtimeAutoLayoutContainerReflows() { return []; }
      function reconcilePrototypeInteractionStateAfterHistoryRestore() {}
      ${rebuildPredicateSource}
      ${applySnapshotSource}
      ${applySource}
      ${clearCachesSource}
      ${nodeObserverSource}
      return {
        applyRealtimeNodeSnapshot,
        applyingRealtimeUpdate: () => applyingRealtimeUpdate,
        documentContentRevision: () => documentContentRevision,
        sceneGraphView: () => sceneGraphView,
        orderedVisibleNodesCacheSize: () => orderedVisiblePageDocumentNodesCache.size,
      };`,
  )(
    nodeById,
    initialNodeById,
    rt,
    sharedRecordKeysFromEvents,
    sharedRecordToPlain,
    (record) => record,
    applyNodeStyleRefs,
    syncActiveDocumentTextEditorFromRealtime,
    reconcileActiveGradientEditorAfterRealtimeNode,
    (record) => structuredClone(record),
    (node) => String(node?.characters || node?.text || ''),
    commitNodeRecord,
    rebuildRealtimeNodeCollections,
    reconcileSelectionAfterRealtimeNodeStructure,
    renderQuickToolbar,
    renderSidebarPanel,
    renderCanvas,
    caches.clearDeferred,
    caches.clearTileImages,
    caches.clearNodeImages,
    caches.depth,
    caches.order,
    caches.override,
    caches.instance,
    caches.vectorShape,
    caches.symbolDefaults,
    caches.symbolText,
    caches.layerTree,
  );
}

function selectedStatusMessage() {
  return canvasSelectionAccessibilitySemantics({
    targetKind: 'doc',
    selectionEntries: [{ owner: 'document', sourceId: 'selected-node' }],
    zoomPercent: 100,
  }).statusMessage;
}

function actualRealtimeGradientEditorReconciler(state) {
  const source = sourceBetween(
    'function reconcileActiveGradientEditorAfterRealtimeNode(nextNode)',
    'function textNodeEditableForInlineEdit(',
  );
  return Function(
    'state',
    `"use strict";
      ${source}
      return reconcileActiveGradientEditorAfterRealtimeNode;`,
  )(state);
}

function actualComponentPropRefsApplier(helpers) {
  const source = sourceBetween(
    'function applyComponentPropRefs(clone, source, componentProps)',
    'function resolveInstanceVariant(',
  );
  return Function(
    'canonicalComponentPropId',
    'componentPropValueBoolean',
    'componentPropValueSymbolId',
    'componentPropValueText',
    `"use strict";
      ${source}
      return applyComponentPropRefs;`,
  )(
    helpers.canonicalComponentPropId,
    helpers.componentPropValueBoolean,
    helpers.componentPropValueSymbolId,
    helpers.componentPropValueText,
  );
}

function actualTextEditorRealtimeSync({ state, textarea, autosizeCalls }) {
  class FakeTextAreaElement {}
  Object.setPrototypeOf(textarea, FakeTextAreaElement.prototype);
  const syncSource = sourceBetween(
    'function syncActiveDocumentTextEditorFromRealtime(nextNode)',
    'function textNodeEditableForInlineEdit(node, page = currentPage())',
  );
  const calibrationSource = sourceBetween(
    'function documentTextEditorMetricCalibration(node)',
    'function documentTextEditorLiveOwnerMetricCalibration(node, textarea)',
  );
  const lineMetricsSource = sourceBetween(
    'function documentTextEditorLineHeight(node)',
    'function textNodeWithEditorMetricCalibration(node, editor)',
  );
  const sceneTextAuthoredStyleRuns = (node) => (
    normalizeTextStyleRuns(node?.textStyleRuns, String(node?.text || '').length)
  );
  const sceneTextEditableStyleRuns = (node) => (
    normalizeTextStyleRuns([
      ...textStyleRunsFromDecodedSegments(
        node?.textStyledLineSegments,
        String(node?.text || '').length,
      ),
      ...sceneTextAuthoredStyleRuns(node),
    ], String(node?.text || '').length)
  );
  return Function(
    'state',
    'el',
    'nativeTextHistory',
    'HTMLTextAreaElement',
    'remapTextSelection',
    'autosizeSceneTextarea',
    'textContentForNode',
    'sceneTextEditableStyleRuns',
    'textStyleRunsFromDecodedSegments',
    'sceneTextAuthoredStyleRuns',
    'clonePaintEntries',
    'lineHeightCss',
    'letterSpacingCss',
    'textFontWeight',
    'normalizeTextAutoResizeMode',
    'normalizedTextMetricScaleX',
    'normalizedTextMetricLetterSpacingAdjustmentPx',
    'decodedTextLineHeight',
    'decodedTextLineSegments',
    `"use strict";
      // This ingress harness has no browser measurement canvas. Execute the
      // real calibration fallback and decoded line metrics under that condition.
      const sceneDocumentTextMeasureContext = null;
      const isTextOnPathNode = () => false;
      const sceneTextHasAuthoredStyleRuns = (node) => sceneTextAuthoredStyleRuns(node).length > 0;
      const sceneTextMetricCalibrationCurrent = () => false;
      const documentTextEditorDecodedLines = (node) => decodedTextLineSegments(node, { initialNode: node });
      const documentTextEditorMetricBaseline = (node) => ({ sourceText: node.text, sourceWidth: node.width, sourceLineWidth: 0 });
      const roundMetric = (value) => Math.round(value * 100) / 100;
      ${calibrationSource}
      ${lineMetricsSource}
      ${syncSource}
      return syncActiveDocumentTextEditorFromRealtime;`,
  )(
    state,
    {
      sceneStageContent: {
        querySelector: () => textarea,
      },
    },
    createTextInputHistory(),
    FakeTextAreaElement,
    remapTextSelection,
    (input) => autosizeCalls.push(input.value),
    (node) => String(node?.text || ''),
    sceneTextEditableStyleRuns,
    textStyleRunsFromDecodedSegments,
    sceneTextAuthoredStyleRuns,
    (paints) => structuredClone(paints || []),
    (node) => {
      const fontSize = Math.max(Number(node?.fontSize) || 14, 1);
      const unit = String(node?.lineHeightUnit || '').toUpperCase();
      if (unit === 'PERCENT') {
        return `${((Number(node?.lineHeightPercent ?? node?.lineHeight) || 100) / 100) * fontSize}px`;
      }
      return `${Math.max(Number(node?.lineHeightPx ?? node?.lineHeight) || fontSize * 1.4, 1)}px`;
    },
    (node) => {
      const fontSize = Math.max(Number(node?.fontSize) || 14, 1);
      return String(node?.letterSpacingUnit || '').toUpperCase() === 'PERCENT'
        ? `${((Number(node?.letterSpacing) || 0) / 100) * fontSize}px`
        : `${Number(node?.letterSpacing) || 0}px`;
    },
    (node) => Math.max(Number(node?.fontWeight) || 400, 100),
    (value) => {
      const normalized = String(value || '').trim().toUpperCase();
      return ['NONE', 'WIDTH_AND_HEIGHT', 'HEIGHT'].includes(normalized)
        ? normalized
        : 'NONE';
    },
    normalizedTextMetricScaleX,
    normalizedTextMetricLetterSpacingAdjustmentPx,
    decodedTextLineHeight,
    decodedTextLineSegments,
  );
}

function textRenderSignature(node) {
  return [
    node.id,
    node.text,
    node.x,
    node.y,
    node.width,
    node.height,
    node.fontFamily,
    node.fontStyle,
    node.fontWeight,
    node.fontSize,
    node.lineHeight,
    node.lineHeightUnit,
    node.letterSpacing,
    node.letterSpacingUnit,
    node.fills?.[0]?.color,
    JSON.stringify(node.textStyleRuns || []),
  ].join('|');
}

function actualDocumentTileSpatialIndex() {
  const source = sourceBetween(
    'function documentSpatialCellsForRect(rect, fn)',
    '// Unique sceneNodes whose buckets overlap a rect, preserving scene order.',
  );
  return Function(
    'CONST',
    'sceneNodeEffectiveVisibleBounds',
    `"use strict";
      const documentTileSpatialRev = new Map();
      let documentTileBoundsMap = new Map();
      let documentTileBoundsPageId = '';
      let documentTileMaskScopeSignature = '';
      let documentTileMaskScopePageId = '';
      ${source}
      return {
        rebuildDocumentTileSpatialIndex,
        documentTileEffectiveRev,
      };`,
  )(
    { SCENE_DOC_SPATIAL_CELL: 512 },
    (sceneNode) => sceneNode?.worldBounds || null,
  );
}

function actualNodeBlendProjection(node) {
  const source = sourceBetween(
    'function gpuBlendModeForNode(node)',
    'function nodeRequiresRasterBackdropCompositing(node)',
  );
  return Function(
    'node',
    'escapeHtml',
    `"use strict";
      ${source}
      return {
        mode: gpuBlendModeForNode(node),
        styleAttr: sceneDocumentNodeBlendStyleAttr(node),
      };`,
  )(node, (value) => String(value));
}

function actualEditableVectorGeometry(node) {
  const source = sourceBetween(
    'function parseEditableVectorPath(svgPath, width, height)',
    'function editableVectorPathFromSegments(segments)',
  );
  const { vectorPathTokens } = createVectorShapeMetadataUtils();
  const parseEditableVectorPath = Function(
    'vectorPathTokens',
    'roundMetric',
    `"use strict";
      ${source}
      return parseEditableVectorPath;`,
  )(
    vectorPathTokens,
    (value) => Math.round((Number(value) || 0) * 1000) / 1000,
  );
  const width = Math.max(Number(node?.vectorViewWidth || node?.width) || 0, 1);
  const height = Math.max(Number(node?.vectorViewHeight || node?.height) || 0, 1);
  const path = node?.vectorPaths?.[0];
  const geometry = parseEditableVectorPath(
    String(path?.svgPath || '').trim(),
    width,
    height,
  );
  if (!geometry) return null;
  const firstHandle = geometry.handles[0];
  const lastHandle = geometry.handles[geometry.handles.length - 1];
  const hasClosedSeamDuplicate = !!(
    geometry.closed
    && geometry.handles.length > 1
    && firstHandle?.kind === 'anchor'
    && lastHandle?.kind === 'anchor'
    && Math.abs((Number(firstHandle.x) || 0) - (Number(lastHandle.x) || 0)) < 0.001
    && Math.abs((Number(firstHandle.y) || 0) - (Number(lastHandle.y) || 0)) < 0.001
  );
  return {
    ...geometry,
    points: hasClosedSeamDuplicate
      ? geometry.handles.slice(0, -1)
      : geometry.handles,
    windingRule: path?.windingRule || 'NONZERO',
  };
}

function actualSelectionHandlePositions(screenRect) {
  const source = sourceBetween(
    'function selectionHandlePositionsForScreenRect(screenRect, mode = \'all\')',
    'function selectionHandlePositionsForScreenQuad(',
  );
  return Function(
    `"use strict";
      ${source}
      return selectionHandlePositionsForScreenRect;`,
  )()(screenRect, 'all');
}

function actualStretchImagePaintRect(paint, width, height) {
  const source = sourceBetween(
    'function stretchImagePaintRect(paint, width, height)',
    'function imageAdjustmentValues(paint)',
  );
  return Function(
    `"use strict";
      ${source}
      return stretchImagePaintRect;`,
  )()(paint, width, height);
}

test('one peer transaction publishes a selected node update from the real ingress in one turn', () => {
  const baseline = {
    id: 'selected-node',
    pageId: 'page-1',
    parentId: 'frame-1',
    type: 'RECTANGLE',
    name: 'Before peer update',
    visible: true,
    locked: false,
    x: 10,
    y: 20,
    width: 100,
    height: 80,
    fills: [{ type: 'SOLID', color: '#ff0000' }],
  };
  const inbound = {
    ...baseline,
    name: 'Updated by peer',
    visible: false,
    locked: true,
    x: 31,
    y: 42,
    width: 160,
    height: 90,
    fills: [{ type: 'SOLID', color: '#3366ff' }],
  };
  const left = new Y.Doc();
  const right = new Y.Doc();
  const leftNodes = left.getMap('nodes');
  const rightNodes = right.getMap('nodes');
  left.transact(() => {
    writeSharedRecord(leftNodes, baseline.id, baseline, {
      createMap: () => new Y.Map(),
      createText: () => new Y.Text(),
    });
  }, 'baseline');
  connectDocs(left, right);

  const nodeById = new Map([[baseline.id, structuredClone(baseline)]]);
  const initialNodeById = new Map([[baseline.id, structuredClone(baseline)]]);
  const state = {
    pageId: 'page-1',
    selectedId: baseline.id,
    selectedLayerTreeId: baseline.id,
    selectedLayerTreeIds: [baseline.id],
  };
  const localHistory = {
    entries: [{ label: 'baseline' }],
    index: 0,
  };
  const publishOrder = [];
  const surfaceSnapshots = [];
  const caches = {
    clearDeferred: () => publishOrder.push('clear-derived'),
    clearTileImages: () => publishOrder.push('clear-tile-images'),
    clearNodeImages: () => publishOrder.push('clear-node-images'),
    depth: new Map([['selected-node', 2]]),
    order: new Map([['selected-node', [0, 1]]]),
    override: new Map([['selected-node', ['stale']]]),
    instance: new Map([['selected-node', { stale: true }]]),
    vectorShape: new Map([['selected-node', 'stale']]),
    symbolDefaults: new Map([['selected-node', { stale: true }]]),
    symbolText: new Map([['selected-node', { stale: true }]]),
    layerTree: new Map([['page-1', { rowName: baseline.name }]]),
  };
  const captureNode = () => {
    const node = nodeById.get(state.selectedId);
    return {
      name: node.name,
      visible: node.visible,
      locked: node.locked,
      bounds: {
        x: node.x,
        y: node.y,
        width: node.width,
        height: node.height,
      },
      fill: node.fills[0].color,
    };
  };
  const harness = injectedRealtimeNodeObserver({
    nodeById,
    initialNodeById,
    rt: { nodes: leftNodes },
    caches,
    commitNodeRecord(nodeId, nextNode, applyingRealtimeUpdate) {
      assert.equal(applyingRealtimeUpdate, true);
      if (!applyingRealtimeUpdate) {
        localHistory.entries.splice(localHistory.index + 1);
        localHistory.entries.push({ label: 'node' });
        localHistory.index = localHistory.entries.length - 1;
      }
      nodeById.set(nodeId, nextNode);
      publishOrder.push('sync-node');
      return true;
    },
    renderSidebarPanel() {
      publishOrder.push('layers');
      surfaceSnapshots.push({
        surface: 'layers',
        row: captureNode(),
      });
    },
    renderCanvas(forceFit, options) {
      publishOrder.push('canvas-inspector-status');
      const node = captureNode();
      surfaceSnapshots.push({
        surface: 'canvas-inspector-status',
        forceFit,
        options,
        inspector: node,
        canvasPaint: {
          visible: node.visible,
          fill: node.fill,
        },
        selectionChrome: {
          locked: node.locked,
          bounds: node.bounds,
        },
        status: selectedStatusMessage(),
      });
    },
    applyNodeStyleRefs(node) {
      return node;
    },
  });

  const leftVector = Y.encodeStateVector(left);
  right.transact(() => {
    writeSharedRecord(rightNodes, inbound.id, inbound, {
      createMap: () => new Y.Map(),
      createText: () => new Y.Text(),
    });
  }, 'peer-node');
  Y.applyUpdateV2(
    left,
    Y.encodeStateAsUpdateV2(right, leftVector),
    'remote-peer',
  );

  assert.deepEqual(publishOrder, [
    'sync-node',
    'clear-derived',
    'layers',
    'canvas-inspector-status',
  ]);
  assert.equal(harness.applyingRealtimeUpdate(), false);
  assert.equal(harness.documentContentRevision(), 13);
  assert.equal(harness.sceneGraphView(), null);
  assert.equal(harness.orderedVisibleNodesCacheSize(), 0);
  assert.deepEqual(
    Object.fromEntries(
      Object.entries(caches)
        .filter(([, value]) => value instanceof Map)
        .map(([key, value]) => [key, value.size]),
    ),
    {
      depth: 0,
      order: 0,
      override: 0,
      instance: 0,
      vectorShape: 0,
      symbolDefaults: 0,
      symbolText: 0,
      layerTree: 0,
    },
  );
  assert.deepEqual(surfaceSnapshots, [
    {
      surface: 'layers',
      row: {
        name: 'Updated by peer',
        visible: false,
        locked: true,
        bounds: { x: 31, y: 42, width: 160, height: 90 },
        fill: '#3366ff',
      },
    },
    {
      surface: 'canvas-inspector-status',
      forceFit: false,
      options: { preserveCurrentCanvasOnPendingRaster: true },
      inspector: {
        name: 'Updated by peer',
        visible: false,
        locked: true,
        bounds: { x: 31, y: 42, width: 160, height: 90 },
        fill: '#3366ff',
      },
      canvasPaint: {
        visible: false,
        fill: '#3366ff',
      },
      selectionChrome: {
        locked: true,
        bounds: { x: 31, y: 42, width: 160, height: 90 },
      },
      status: '1 item selected. Zoom 100%.',
    },
  ]);
  assert.equal(state.selectedId, 'selected-node');
  assert.equal(state.selectedLayerTreeId, 'selected-node');
  assert.deepEqual(state.selectedLayerTreeIds, ['selected-node']);
  assert.deepEqual(localHistory, {
    entries: [{ label: 'baseline' }],
    index: 0,
  });
  assert.deepEqual(nodeById.get('selected-node'), inbound);

  left.destroy();
  right.destroy();
});

test('SignInWithApple peer variant value publishes the Canvas navigation hint in the same observer turn', () => {
  const decoded = iosNodeById.get('802:16679');
  assert.ok(decoded, 'exact SignInWithApple variant fixture must exist');
  const baseline = structuredClone(decoded);
  const inbound = {
    ...baseline,
    name: 'Style=Black, Type=Continue, Edge=Default',
    variantProps: baseline.variantProps.map((entry) => (
      entry.defId === '3969357393:1450502972'
        ? { ...entry, value: 'Continue' }
        : { ...entry }
    )),
  };
  const left = new Y.Doc();
  const right = new Y.Doc();
  const leftNodes = left.getMap('nodes');
  const rightNodes = right.getMap('nodes');
  left.transact(() => {
    writeSharedRecord(leftNodes, baseline.id, baseline, {
      createMap: () => new Y.Map(),
      createText: () => new Y.Text(),
    });
  }, 'baseline');
  connectDocs(left, right);

  const nodeById = new Map([[baseline.id, structuredClone(baseline)]]);
  const initialNodeById = new Map([[baseline.id, structuredClone(baseline)]]);
  const publishOrder = [];
  const canvasHintValues = [];
  const caches = {
    clearDeferred: () => publishOrder.push('clear-derived'),
    clearTileImages: () => publishOrder.push('clear-tile-images'),
    clearNodeImages: () => publishOrder.push('clear-node-images'),
    depth: new Map([[baseline.id, 1]]),
    order: new Map([[baseline.id, ['stale']]]),
    override: new Map([[baseline.id, ['stale']]]),
    instance: new Map([[baseline.id, { stale: true }]]),
    vectorShape: new Map([[baseline.id, 'stale']]),
    symbolDefaults: new Map([[baseline.id, { stale: true }]]),
    symbolText: new Map([[baseline.id, { stale: true }]]),
    layerTree: new Map([[baseline.pageId, { stale: true }]]),
  };
  injectedRealtimeNodeObserver({
    nodeById,
    initialNodeById,
    rt: { nodes: leftNodes },
    caches,
    commitNodeRecord(nodeId, nextNode, applyingRealtimeUpdate) {
      assert.equal(applyingRealtimeUpdate, true);
      nodeById.set(nodeId, nextNode);
      publishOrder.push('sync-node');
      return true;
    },
    renderQuickToolbar() {
      publishOrder.push('canvas-hint');
      canvasHintValues.push(
        nodeById.get(baseline.id)?.variantProps
          ?.find((entry) => entry.defId === '3969357393:1450502972')
          ?.value || '',
      );
    },
    renderSidebarPanel() {
      publishOrder.push('layers');
    },
    renderCanvas() {
      publishOrder.push('canvas-inspector');
    },
    applyNodeStyleRefs(node) {
      return node;
    },
  });

  const leftVector = Y.encodeStateVector(left);
  right.transact(() => {
    writeSharedRecord(rightNodes, inbound.id, inbound, {
      createMap: () => new Y.Map(),
      createText: () => new Y.Text(),
    });
  }, 'peer-variant-value');
  Y.applyUpdateV2(
    left,
    Y.encodeStateAsUpdateV2(right, leftVector),
    'remote-peer',
  );

  assert.deepEqual(publishOrder, [
    'sync-node',
    'clear-derived',
    'canvas-hint',
    'layers',
    'canvas-inspector',
  ]);
  assert.deepEqual(canvasHintValues, ['Continue']);
  assert.equal(
    nodeById.get(baseline.id).variantProps
      .find((entry) => entry.defId === '3969357393:1450502972')
      .value,
    'Continue',
  );

  left.destroy();
  right.destroy();
});

test('Videos fixture peer move, resize, and same-bounds rotation publish selected geometry atomically', () => {
  // Exact decoded node from Videos job 1f0f7e9c9d20417a80896ff80c4d9f9c,
  // page 32:1262. Polygon 1 is a visible triangle nested in Group 2 under
  // the clipped Illustration frame, and arrives rotated -90 degrees.
  const baseline = {
    id: '524:1766',
    pageId: '32:1262',
    parentId: '524:1762',
    parentPosition: '#',
    index: 1519,
    type: 'REGULAR_POLYGON',
    kind: 'REGULAR_POLYGON',
    name: 'Polygon 1',
    visible: true,
    locked: false,
    opacity: 1,
    x: 946,
    y: 308,
    width: 84,
    height: 84,
    localWidth: 84,
    localHeight: 84,
    localTransform: {
      m00: 0,
      m01: -1,
      m02: 170,
      m10: -1,
      m11: 0,
      m12: 284,
    },
    absoluteTransform: {
      m00: 0,
      m01: -1,
      m02: 1030,
      m10: -1,
      m11: 0,
      m12: 392,
    },
    rotation: -90,
    childCount: 0,
    mask: false,
    fills: [{
      type: 'SOLID',
      opacity: 1,
      color: 'rgba(255, 255, 255, 1)',
      blendMode: 'NORMAL',
    }],
    strokes: [{
      type: 'SOLID',
      opacity: 1,
      color: 'rgba(0, 0, 0, 1)',
      blendMode: 'NORMAL',
    }],
    vectorPaths: [{
      blobId: 1315,
      windingRule: 'NONZERO',
      styleID: 0,
      svgPath: 'M 38.54 6 C 40.08 3.33 43.92 3.33 45.46 6 L 74.91 57 C 76.45 59.67 74.52 63 71.44 63 L 12.56 63 C 9.48 63 7.55 59.67 9.09 57 L 38.54 6 Z',
      segmentCount: 8,
    }],
    strokeWeight: 3,
    strokeAlign: 'OUTSIDE',
    strokeJoin: 'MITER',
    cornerRadius: 4,
  };
  const moved = {
    ...baseline,
    x: 986,
    y: 338,
    localTransform: {
      ...baseline.localTransform,
      m02: 210,
      m12: 314,
    },
    absoluteTransform: {
      ...baseline.absoluteTransform,
      m02: 1070,
      m12: 422,
    },
  };
  const resized = {
    ...moved,
    width: 112,
    height: 112,
    localWidth: 112,
    localHeight: 112,
    localTransform: {
      ...moved.localTransform,
      m02: 238,
      m12: 342,
    },
    absoluteTransform: {
      ...moved.absoluteTransform,
      m02: 1098,
      m12: 450,
    },
  };
  const rotatedSameBounds = {
    ...resized,
    rotation: 90,
    localTransform: {
      m00: 0,
      m01: 1,
      m02: 126,
      m10: 1,
      m11: 0,
      m12: 230,
    },
    absoluteTransform: {
      m00: 0,
      m01: 1,
      m02: 986,
      m10: 1,
      m11: 0,
      m12: 338,
    },
  };
  const siblingSceneOrder = ['524:1763', '524:1764', '524:1765', baseline.id];
  const siblingLayerOrder = siblingSceneOrder.slice().reverse();
  const disclosure = createLayersDisclosureHarness(baseline.pageId, ['524:1755', '524:1760', '524:1762']);
  const left = new Y.Doc();
  const right = new Y.Doc();
  const leftNodes = left.getMap('nodes');
  const rightNodes = right.getMap('nodes');
  left.transact(() => {
    writeSharedRecord(leftNodes, baseline.id, baseline, {
      createMap: () => new Y.Map(),
      createText: () => new Y.Text(),
    });
  }, 'baseline');
  connectDocs(left, right);

  const nodeById = new Map([[baseline.id, structuredClone(baseline)]]);
  const initialNodeById = new Map([[baseline.id, structuredClone(baseline)]]);
  const state = {
    pageId: baseline.pageId,
    selectedId: baseline.id,
    selectedLayerTreeId: baseline.id,
    selectedLayerTreeIds: [baseline.id],
    viewport: { scale: 1.25, panX: 75, panY: -40 },
  };
  const localHistory = {
    entries: [{ label: 'baseline' }],
    index: 0,
  };
  let localPersistenceWrites = 0;
  let localOutboxWrites = 0;
  const publishOrder = [];
  const surfaceSnapshots = [];
  const surfaceCallbackErrors = [];
  const caches = {
    clearDeferred: () => publishOrder.push('clear-derived'),
    clearTileImages: () => publishOrder.push('clear-tile-images'),
    clearNodeImages: () => publishOrder.push('clear-node-images'),
    depth: new Map([[baseline.id, 4]]),
    order: new Map([[baseline.id, ['0', '"', '#']]]),
    override: new Map([[baseline.id, ['stale']]]),
    instance: new Map([[baseline.id, { stale: true }]]),
    vectorShape: new Map([[baseline.id, 'polygon']]),
    symbolDefaults: new Map([[baseline.id, { stale: true }]]),
    symbolText: new Map([[baseline.id, { stale: true }]]),
    layerTree: new Map([[baseline.pageId, { stale: true }]]),
  };
  const spatial = actualDocumentTileSpatialIndex();
  const tileRect = { x: 512, y: 0, width: 1024, height: 512 };
  const sceneNodeForCurrentRecord = () => {
    const node = nodeById.get(baseline.id);
    return {
      id: node.id,
      sourceId: node.id,
      sourceNode: node,
      worldBounds: {
        x: node.x,
        y: node.y,
        width: node.width,
        height: node.height,
      },
    };
  };
  spatial.rebuildDocumentTileSpatialIndex(
    baseline.pageId,
    [sceneNodeForCurrentRecord()],
  );
  assert.equal(spatial.documentTileEffectiveRev(tileRect), 0);

  const roundMetric = (value) => Math.round((Number(value) || 0) * 1000) / 1000;
  const screenRectForNode = (node) => ({
    x: roundMetric((node.x * state.viewport.scale) + state.viewport.panX),
    y: roundMetric((node.y * state.viewport.scale) + state.viewport.panY),
    width: roundMetric(node.width * state.viewport.scale),
    height: roundMetric(node.height * state.viewport.scale),
  });
  const captureSurface = () => {
    const node = nodeById.get(baseline.id);
    spatial.rebuildDocumentTileSpatialIndex(
      baseline.pageId,
      [sceneNodeForCurrentRecord()],
    );
    const screenRect = screenRectForNode(node);
    return {
      layers: {
        selectedRowId: node.id,
        parentId: node.parentId,
        sceneOrder: siblingSceneOrder.slice(),
        displayOrder: siblingLayerOrder.slice(),
        expanded: disclosure.snapshot().sort(),
      },
      inspector: {
        x: node.x,
        y: node.y,
        width: node.width,
        height: node.height,
        rotation: -node.rotation,
      },
      canvas: {
        tileRevision: spatial.documentTileEffectiveRev(tileRect),
        paintSignature: JSON.stringify({
          rotation: node.rotation,
          localTransform: node.localTransform,
          absoluteTransform: node.absoluteTransform,
          vectorPath: node.vectorPaths[0].svgPath,
        }),
      },
      selectionChrome: {
        worldBounds: {
          x: node.x,
          y: node.y,
          width: node.width,
          height: node.height,
        },
        screenRect,
        handles: actualSelectionHandlePositions(screenRect),
        rotation: node.rotation,
        absoluteTransform: structuredClone(node.absoluteTransform),
      },
      selection: {
        selectedId: state.selectedId,
        selectedLayerTreeId: state.selectedLayerTreeId,
        selectedLayerTreeIds: state.selectedLayerTreeIds.slice(),
      },
      camera: { ...state.viewport },
      url: `#page=${state.pageId}&selection=${state.selectedId}`,
      status: canvasSelectionAccessibilitySemantics({
        targetKind: 'doc',
        selectionEntries: [{ owner: 'document', sourceId: state.selectedId }],
        zoomPercent: Math.round(state.viewport.scale * 100),
      }).statusMessage,
    };
  };
  const harness = injectedRealtimeNodeObserver({
    nodeById,
    initialNodeById,
    rt: { nodes: leftNodes },
    caches,
    commitNodeRecord(nodeId, nextNode, applyingRealtimeUpdate) {
      assert.equal(applyingRealtimeUpdate, true);
      if (!applyingRealtimeUpdate) {
        localHistory.entries.push({ label: 'geometry' });
        localPersistenceWrites += 1;
      }
      nodeById.set(nodeId, nextNode);
      publishOrder.push('sync-node');
      return true;
    },
    renderSidebarPanel() {
      publishOrder.push('layers');
      try {
        surfaceSnapshots.push({ surface: 'layers', snapshot: captureSurface() });
      } catch (error) {
        surfaceCallbackErrors.push({ surface: 'layers', error });
      }
    },
    renderCanvas(forceFit, options) {
      publishOrder.push('canvas-inspector-status');
      try {
        surfaceSnapshots.push({
          surface: 'canvas-inspector-status',
          forceFit,
          options,
          snapshot: captureSurface(),
        });
      } catch (error) {
        surfaceCallbackErrors.push({ surface: 'canvas-inspector-status', error });
      }
    },
    applyNodeStyleRefs(node) {
      return node;
    },
  });
  const localUndo = new Y.UndoManager([leftNodes], {
    trackedOrigins: new Set(['viewer-node']),
  });
  left.on('updateV2', (_update, origin) => {
    if (origin === 'viewer-node') {
      localOutboxWrites += 1;
    }
  });

  const applyPeerGeometry = (record, origin, previousTileRevision) => {
    publishOrder.length = 0;
    surfaceSnapshots.length = 0;
    const stateVector = Y.encodeStateVector(left);
    right.transact(() => {
      writeSharedRecord(rightNodes, record.id, record, {
        createMap: () => new Y.Map(),
        createText: () => new Y.Text(),
      });
    }, origin);
    Y.applyUpdateV2(
      left,
      Y.encodeStateAsUpdateV2(right, stateVector),
      'remote-peer',
    );
    assert.deepEqual(publishOrder, [
      'sync-node',
      'clear-derived',
      'layers',
      'canvas-inspector-status',
    ]);
    assert.deepEqual(
      surfaceCallbackErrors.map(({ surface, error }) => [surface, error?.stack || String(error)]),
      [],
    );
    assert.equal(surfaceSnapshots.length, 2);
    assert.deepEqual(surfaceSnapshots[0].snapshot, surfaceSnapshots[1].snapshot);
    const snapshot = surfaceSnapshots[1].snapshot;
    assert.ok(
      snapshot.canvas.tileRevision > previousTileRevision,
      `${origin} must invalidate the retained document tile`,
    );
    assert.deepEqual(snapshot.layers, {
      selectedRowId: baseline.id,
      parentId: baseline.parentId,
      sceneOrder: siblingSceneOrder,
      displayOrder: siblingLayerOrder,
      expanded: disclosure.snapshot().sort(),
    });
    assert.deepEqual(snapshot.inspector, {
      x: record.x,
      y: record.y,
      width: record.width,
      height: record.height,
      rotation: -record.rotation,
    });
    const expectedScreenRect = screenRectForNode(record);
    assert.deepEqual(snapshot.selectionChrome, {
      worldBounds: {
        x: record.x,
        y: record.y,
        width: record.width,
        height: record.height,
      },
      screenRect: expectedScreenRect,
      handles: actualSelectionHandlePositions(expectedScreenRect),
      rotation: record.rotation,
      absoluteTransform: record.absoluteTransform,
    });
    assert.deepEqual(snapshot.selection, {
      selectedId: baseline.id,
      selectedLayerTreeId: baseline.id,
      selectedLayerTreeIds: [baseline.id],
    });
    assert.deepEqual(snapshot.camera, {
      scale: 1.25,
      panX: 75,
      panY: -40,
    });
    assert.equal(
      snapshot.url,
      `#page=${baseline.pageId}&selection=${baseline.id}`,
    );
    assert.equal(snapshot.status, '1 item selected. Zoom 125%.');
    assert.equal(
      snapshot.canvas.paintSignature,
      JSON.stringify({
        rotation: record.rotation,
        localTransform: record.localTransform,
        absoluteTransform: record.absoluteTransform,
        vectorPath: record.vectorPaths[0].svgPath,
      }),
    );
    return snapshot.canvas.tileRevision;
  };

  let tileRevision = applyPeerGeometry(moved, 'peer-geometry-move', 0);
  tileRevision = applyPeerGeometry(
    resized,
    'peer-geometry-resize',
    tileRevision,
  );
  tileRevision = applyPeerGeometry(
    rotatedSameBounds,
    'peer-geometry-same-bounds-rotation',
    tileRevision,
  );
  assert.ok(tileRevision > 0);
  assert.equal(harness.documentContentRevision(), 15);
  assert.equal(harness.sceneGraphView(), null);
  assert.equal(harness.orderedVisibleNodesCacheSize(), 0);
  assert.equal(localPersistenceWrites, 0);
  assert.equal(localOutboxWrites, 0);
  assert.deepEqual(localHistory, {
    entries: [{ label: 'baseline' }],
    index: 0,
  });
  assert.equal(localUndo.undoStack.length, 0);
  assert.equal(localUndo.redoStack.length, 0);
  assert.deepEqual(nodeById.get(baseline.id), rotatedSameBounds);

  localUndo.destroy();
  left.destroy();
  right.destroy();
});

test('one peer media replacement invalidates a same-bounds tile and publishes its crop atomically', () => {
  const documentId = 'document-1';
  const oldRef = `${'a'.repeat(64)}.png`;
  const posterRef = `${'b'.repeat(64)}.png`;
  const videoRef = `${'c'.repeat(64)}.mp4`;
  const assetUrl = (ref) => `https://assets.example/assets/${documentId}/${ref}`;
  const baseline = {
    id: 'selected-media',
    pageId: 'page-1',
    parentId: 'frame-1',
    type: 'RECTANGLE',
    name: 'Selected media',
    visible: true,
    locked: false,
    x: 40,
    y: 60,
    width: 200,
    height: 100,
    fills: [{
      type: 'IMAGE',
      visible: true,
      imageRef: oldRef,
      imageUrl: assetUrl(oldRef),
      imageScaleMode: 'FILL',
    }],
  };
  const inbound = {
    ...baseline,
    fills: [{
      type: 'VIDEO',
      visible: true,
      imageRef: posterRef,
      imageUrl: assetUrl(posterRef),
      posterRef,
      posterUrl: assetUrl(posterRef),
      videoRef,
      videoUrl: assetUrl(videoRef),
      imageScaleMode: 'CROP',
      scaleMode: 'CROP',
      transform: {
        m00: 0.5,
        m01: 0,
        m02: 0.25,
        m10: 0,
        m11: 0.8,
        m12: 0.1,
      },
    }],
  };
  const left = new Y.Doc();
  const right = new Y.Doc();
  const leftNodes = left.getMap('nodes');
  const rightNodes = right.getMap('nodes');
  left.transact(() => {
    writeSharedRecord(leftNodes, baseline.id, baseline, {
      createMap: () => new Y.Map(),
      createText: () => new Y.Text(),
    });
  }, 'baseline');
  connectDocs(left, right);

  const imageMap = {};
  const queuedAssetRequests = [];
  const assetResolver = createDocumentAssetResolver({
    documentId,
    imageMap,
    getApiFetch: () => null,
    queueMicrotaskFn: (callback) => queuedAssetRequests.push(callback),
    setTimeoutFn: () => 1,
    clearTimeoutFn: () => {},
    eventTarget: null,
    visibilityTarget: null,
  });
  assetResolver.registerNode(baseline);
  assert.equal(assetResolver.snapshot().bindingCount, 1);

  const nodeById = new Map([[baseline.id, structuredClone(baseline)]]);
  const initialNodeById = new Map([[baseline.id, structuredClone(baseline)]]);
  const state = {
    pageId: 'page-1',
    selectedId: baseline.id,
    selectedLayerTreeId: baseline.id,
    selectedLayerTreeIds: [baseline.id],
    viewport: { scale: 1, panX: 125, panY: -50 },
  };
  const localHistory = {
    entries: [{ label: 'baseline' }],
    index: 0,
  };
  let localPersistenceWrites = 0;
  const publishOrder = [];
  const surfaceSnapshots = [];
  const caches = {
    clearDeferred: () => publishOrder.push('clear-derived'),
    clearTileImages: () => publishOrder.push('clear-tile-images'),
    clearNodeImages: () => publishOrder.push('clear-node-images'),
    depth: new Map([[baseline.id, 2]]),
    order: new Map([[baseline.id, [0, 1]]]),
    override: new Map([[baseline.id, ['stale']]]),
    instance: new Map([[baseline.id, { stale: true }]]),
    vectorShape: new Map([[baseline.id, 'stale']]),
    symbolDefaults: new Map([[baseline.id, { stale: true }]]),
    symbolText: new Map([[baseline.id, { stale: true }]]),
    layerTree: new Map([['page-1', { rowName: baseline.name }]]),
  };
  const spatial = actualDocumentTileSpatialIndex();
  const tileRect = { x: 0, y: 0, width: 512, height: 512 };
  const sceneNodeForCurrentRecord = () => {
    const node = nodeById.get(baseline.id);
    return {
      id: node.id,
      sourceId: node.id,
      sourceNode: node,
      worldBounds: {
        x: node.x,
        y: node.y,
        width: node.width,
        height: node.height,
      },
    };
  };
  spatial.rebuildDocumentTileSpatialIndex('page-1', [sceneNodeForCurrentRecord()]);
  assert.equal(spatial.documentTileEffectiveRev(tileRect), 0);

  const captureSurface = () => {
    const node = nodeById.get(baseline.id);
    const paint = node.fills[0];
    spatial.rebuildDocumentTileSpatialIndex('page-1', [sceneNodeForCurrentRecord()]);
    return {
      layer: {
        id: node.id,
        name: node.name,
      },
      inspector: {
        paintType: paint.type,
        imageRef: paint.imageRef,
        videoRef: paint.videoRef,
        imageScaleMode: paint.imageScaleMode,
        transform: structuredClone(paint.transform),
      },
      canvas: {
        posterRef: paint.imageRef,
        cropRect: actualStretchImagePaintRect(paint, node.width, node.height),
        tileRevision: spatial.documentTileEffectiveRev(tileRect),
      },
      selection: {
        selectedId: state.selectedId,
        selectedLayerTreeId: state.selectedLayerTreeId,
        selectedLayerTreeIds: state.selectedLayerTreeIds.slice(),
      },
      status: selectedStatusMessage(),
      camera: { ...state.viewport },
    };
  };
  const harness = injectedRealtimeNodeObserver({
    nodeById,
    initialNodeById,
    rt: { nodes: leftNodes },
    caches,
    commitNodeRecord(nodeId, nextNode, applyingRealtimeUpdate) {
      assert.equal(applyingRealtimeUpdate, true);
      if (!applyingRealtimeUpdate) {
        localHistory.entries.push({ label: 'media paint' });
        localPersistenceWrites += 1;
      }
      nodeById.set(nodeId, nextNode);
      assetResolver.registerNode(nextNode);
      publishOrder.push('sync-node');
      return true;
    },
    renderSidebarPanel() {
      publishOrder.push('layers');
      surfaceSnapshots.push({ surface: 'layers', snapshot: captureSurface() });
    },
    renderCanvas(forceFit, options) {
      publishOrder.push('canvas-inspector-status');
      surfaceSnapshots.push({
        surface: 'canvas-inspector-status',
        forceFit,
        options,
        snapshot: captureSurface(),
      });
    },
    applyNodeStyleRefs(node) {
      return node;
    },
  });
  const localUndo = new Y.UndoManager([leftNodes], {
    trackedOrigins: new Set(['viewer-node']),
  });

  const leftVector = Y.encodeStateVector(left);
  right.transact(() => {
    writeSharedRecord(rightNodes, inbound.id, inbound, {
      createMap: () => new Y.Map(),
      createText: () => new Y.Text(),
    });
  }, 'peer-media');
  Y.applyUpdateV2(
    left,
    Y.encodeStateAsUpdateV2(right, leftVector),
    'remote-peer',
  );

  assert.deepEqual(publishOrder, [
    'sync-node',
    'clear-derived',
    'layers',
    'canvas-inspector-status',
  ]);
  assert.equal(harness.documentContentRevision(), 13);
  assert.equal(harness.sceneGraphView(), null);
  assert.equal(harness.orderedVisibleNodesCacheSize(), 0);
  assert.equal(assetResolver.snapshot().bindingCount, 2);
  assert.ok(queuedAssetRequests.length >= 1);
  for (const publication of surfaceSnapshots) {
    assert.deepEqual(publication.snapshot.layer, {
      id: baseline.id,
      name: baseline.name,
    });
    assert.deepEqual(publication.snapshot.inspector, {
      paintType: 'VIDEO',
      imageRef: posterRef,
      videoRef,
      imageScaleMode: 'CROP',
      transform: inbound.fills[0].transform,
    });
    assert.deepEqual(publication.snapshot.canvas, {
      posterRef,
      cropRect: {
        x: -100,
        y: -12.5,
        width: 400,
        height: 125,
      },
      tileRevision: 2,
    });
    assert.deepEqual(publication.snapshot.selection, {
      selectedId: baseline.id,
      selectedLayerTreeId: baseline.id,
      selectedLayerTreeIds: [baseline.id],
    });
    assert.equal(publication.snapshot.status, '1 item selected. Zoom 100%.');
    assert.deepEqual(publication.snapshot.camera, {
      scale: 1,
      panX: 125,
      panY: -50,
    });
  }
  publishOrder.length = 0;
  surfaceSnapshots.length = 0;
  const cropOnlyInbound = {
    ...inbound,
    fills: [{
      ...inbound.fills[0],
      transform: {
        m00: 0.75,
        m01: 0,
        m02: 0.1,
        m10: 0,
        m11: 0.5,
        m12: 0.2,
      },
    }],
  };
  const cropVector = Y.encodeStateVector(left);
  right.transact(() => {
    writeSharedRecord(rightNodes, cropOnlyInbound.id, cropOnlyInbound, {
      createMap: () => new Y.Map(),
      createText: () => new Y.Text(),
    });
  }, 'peer-crop');
  Y.applyUpdateV2(
    left,
    Y.encodeStateAsUpdateV2(right, cropVector),
    'remote-peer',
  );
  assert.deepEqual(publishOrder, [
    'sync-node',
    'clear-derived',
    'layers',
    'canvas-inspector-status',
  ]);
  assert.equal(assetResolver.snapshot().bindingCount, 2);
  for (const publication of surfaceSnapshots) {
    assert.deepEqual(publication.snapshot.inspector.transform, cropOnlyInbound.fills[0].transform);
    assert.equal(publication.snapshot.canvas.posterRef, posterRef);
    assert.equal(publication.snapshot.canvas.tileRevision, 4);
    assert.ok(Math.abs(publication.snapshot.canvas.cropRect.x + (80 / 3)) < 1e-9);
    assert.equal(publication.snapshot.canvas.cropRect.y, -40);
    assert.ok(Math.abs(publication.snapshot.canvas.cropRect.width - (800 / 3)) < 1e-9);
    assert.equal(publication.snapshot.canvas.cropRect.height, 200);
    assert.deepEqual(publication.snapshot.camera, {
      scale: 1,
      panX: 125,
      panY: -50,
    });
  }
  assert.equal(localPersistenceWrites, 0);
  assert.deepEqual(localHistory, {
    entries: [{ label: 'baseline' }],
    index: 0,
  });
  assert.equal(localUndo.undoStack.length, 0);
  assert.equal(localUndo.redoStack.length, 0);

  localUndo.destroy();
  assetResolver.destroy();
  left.destroy();
  right.destroy();
});

test('iOS Image Fill scale, crop, and replacement converge through peer undo, redo, and stale reload', () => {
  const nodeId = '23:3133';
  const baseline = structuredClone(iosNodeById.get(nodeId));
  const replacementSource = structuredClone(iosNodeById.get('23:3035')?.fills?.[0]);
  assert.deepEqual({
    id: baseline?.id,
    name: baseline?.name,
    type: baseline?.type,
    pageId: baseline?.pageId,
    parentId: baseline?.parentId,
    parentPosition: baseline?.parentPosition,
    bounds: [baseline?.x, baseline?.y, baseline?.width, baseline?.height],
    fillTypes: baseline?.fills?.map((paint) => paint.type),
    imageMode: baseline?.fills?.[1]?.imageScaleMode,
    editorMode: imageEditorScaleMode(baseline?.fills?.[1]),
    imageRef: baseline?.fills?.[1]?.imageRef,
    imageSize: [
      baseline?.fills?.[1]?.originalImageWidth,
      baseline?.fills?.[1]?.originalImageHeight,
    ],
    transform: baseline?.fills?.[1]?.transform,
  }, {
    id: '23:3133',
    name: 'Photo',
    type: 'RECTANGLE',
    pageId: '5:54',
    parentId: '23:3132',
    parentPosition: '!',
    bounds: [19174.13, 1564, 63, 63],
    fillTypes: ['SOLID', 'IMAGE'],
    imageMode: 'STRETCH',
    editorMode: 'CROP',
    imageRef: '83c6bb442d39dde1fee60f931dab6bd24171ba95',
    imageSize: [1600, 1600],
    transform: {
      m00: 1.657894,
      m01: 0,
      m02: -0.328947,
      m10: 0,
      m11: 1.803466,
      m12: -0.401733,
    },
  });
  assert.equal(replacementSource?.type, 'IMAGE');
  assert.equal(
    replacementSource?.imageRef,
    '90ddf17897348211e1ab87b25aae60cf0223e2eb',
  );

  const authorDoc = new Y.Doc();
  const receiverDoc = new Y.Doc();
  const authorNodes = authorDoc.getMap('nodes');
  const receiverNodes = receiverDoc.getMap('nodes');
  authorDoc.transact(() => {
    writeSharedRecord(authorNodes, baseline.id, baseline, {
      createMap: () => new Y.Map(),
      createText: () => new Y.Text(),
    });
  }, 'baseline');
  connectDocs(authorDoc, receiverDoc);

  let authorRecord = structuredClone(baseline);
  const nodeById = new Map([[baseline.id, structuredClone(baseline)]]);
  const initialNodeById = new Map([[baseline.id, structuredClone(baseline)]]);
  const state = {
    pageId: baseline.pageId,
    selectedId: baseline.id,
    selectedLayerTreeId: baseline.id,
    selectedLayerTreeIds: [baseline.id],
    viewport: { scale: 1.25, panX: 75, panY: -40 },
  };
  const localHistory = {
    entries: [{ label: 'receiver baseline' }],
    index: 0,
  };
  let localPersistenceWrites = 0;
  let localOutboxWrites = 0;
  const publishOrder = [];
  const surfaces = [];
  const caches = {
    clearDeferred: () => publishOrder.push('clear-derived'),
    clearTileImages: () => publishOrder.push('clear-tile-images'),
    clearNodeImages: () => publishOrder.push('clear-node-images'),
    depth: new Map(),
    order: new Map(),
    override: new Map(),
    instance: new Map(),
    vectorShape: new Map(),
    symbolDefaults: new Map(),
    symbolText: new Map(),
    layerTree: new Map(),
  };
  const spatial = actualDocumentTileSpatialIndex();
  const tileRect = { x: 18944, y: 1536, width: 512, height: 512 };
  const sceneNode = () => {
    const node = nodeById.get(baseline.id);
    return {
      id: node.id,
      sourceId: node.id,
      sourceNode: node,
      worldBounds: {
        x: node.x,
        y: node.y,
        width: node.width,
        height: node.height,
      },
    };
  };
  spatial.rebuildDocumentTileSpatialIndex(baseline.pageId, [sceneNode()]);

  const imagePaintSnapshot = (record) => {
    const paint = record.fills[1];
    const mode = String(paint.imageScaleMode || paint.scaleMode || 'FILL').toUpperCase();
    return {
      index: 1,
      paintType: paint.type,
      imageRef: paint.imageRef,
      imageHash: paint.imageHash,
      thumbnailRef: paint.thumbnailRef,
      imageName: paint.imageName,
      imageScaleMode: mode,
      editorScaleMode: imageEditorScaleMode(paint),
      transform: structuredClone(paint.transform),
      originalImageWidth: paint.originalImageWidth,
      originalImageHeight: paint.originalImageHeight,
    };
  };
  const canvasCropRect = (record) => {
    const paint = record.fills[1];
    const mode = String(paint.imageScaleMode || paint.scaleMode || 'FILL').toUpperCase();
    return mode === 'STRETCH' || mode === 'CROP'
      ? actualStretchImagePaintRect(paint, record.width, record.height)
      : { x: 0, y: 0, width: record.width, height: record.height };
  };
  const captureSurface = () => {
    const node = nodeById.get(baseline.id);
    spatial.rebuildDocumentTileSpatialIndex(baseline.pageId, [sceneNode()]);
    return {
      inspector: {
        selectedId: state.selectedId,
        fillCount: node.fills.length,
        solidBase: structuredClone(node.fills[0]),
        image: imagePaintSnapshot(node),
      },
      canvas: {
        bounds: {
          x: node.x,
          y: node.y,
          width: node.width,
          height: node.height,
        },
        fillTypes: node.fills.map((paint) => paint.type),
        cropRect: canvasCropRect(node),
        imageRef: node.fills[1].imageRef,
        tileRevision: spatial.documentTileEffectiveRev(tileRect),
      },
      layers: {
        selectedRowId: state.selectedLayerTreeId,
        row: {
          id: node.id,
          name: node.name,
          parentId: node.parentId,
          parentPosition: node.parentPosition,
        },
        siblingOrder: [node.id],
      },
      selection: {
        selectedId: state.selectedId,
        selectedLayerTreeId: state.selectedLayerTreeId,
        selectedLayerTreeIds: state.selectedLayerTreeIds.slice(),
      },
      camera: { ...state.viewport },
      url: `#page=${state.pageId}&selection=${state.selectedId}`,
      status: canvasSelectionAccessibilitySemantics({
        targetKind: 'doc',
        selectionEntries: [{ owner: 'document', sourceId: state.selectedId }],
        zoomPercent: Math.round(state.viewport.scale * 100),
      }).statusMessage,
    };
  };

  const harness = injectedRealtimeNodeObserver({
    nodeById,
    initialNodeById,
    rt: { nodes: receiverNodes },
    caches,
    commitNodeRecord(changedNodeId, nextNode, applyingRealtimeUpdate) {
      assert.equal(applyingRealtimeUpdate, true);
      assert.equal(changedNodeId, baseline.id);
      if (!applyingRealtimeUpdate) {
        localHistory.entries.push({ label: 'image paint' });
        localPersistenceWrites += 1;
      }
      nodeById.set(changedNodeId, nextNode);
      publishOrder.push('sync-node');
      return true;
    },
    renderSidebarPanel() {
      publishOrder.push('layers');
      surfaces.push({ surface: 'layers', snapshot: captureSurface() });
    },
    renderCanvas(forceFit, options) {
      publishOrder.push('canvas-inspector-status');
      surfaces.push({
        surface: 'canvas-inspector-status',
        forceFit,
        options,
        snapshot: captureSurface(),
      });
    },
    applyNodeStyleRefs(node) {
      return node;
    },
  });
  const authorUndo = new Y.UndoManager([authorNodes], {
    trackedOrigins: new Set(['viewer-node']),
  });
  const receiverUndo = new Y.UndoManager([receiverNodes], {
    trackedOrigins: new Set(['viewer-node']),
  });
  receiverDoc.on('updateV2', (_update, origin) => {
    if (origin === 'viewer-node') {
      localOutboxWrites += 1;
    }
  });

  const expected = new Map([
    ['fill', {
      imageRef: baseline.fills[1].imageRef,
      imageScaleMode: 'FILL',
      editorScaleMode: 'FILL',
      cropRect: { x: 0, y: 0, width: 63, height: 63 },
    }],
    ['crop', {
      imageRef: baseline.fills[1].imageRef,
      imageScaleMode: 'CROP',
      editorScaleMode: 'CROP',
      cropRect: { x: -8.4, y: -25.200000000000003, width: 84, height: 126 },
    }],
    ['replacement', {
      imageRef: replacementSource.imageRef,
      imageScaleMode: 'CROP',
      editorScaleMode: 'CROP',
      cropRect: { x: -8.4, y: -25.200000000000003, width: 84, height: 126 },
    }],
  ]);

  function assertPublication(step, previousTileRevision) {
    const expectation = expected.get(step);
    assert.ok(expectation, `missing ${step} expectation`);
    assert.deepEqual(publishOrder, [
      'sync-node',
      'clear-derived',
      'layers',
      'canvas-inspector-status',
    ]);
    assert.equal(surfaces.length, 2);
    assert.deepEqual(surfaces[0].snapshot, surfaces[1].snapshot);
    const snapshot = surfaces[0].snapshot;
    assert.deepEqual(snapshot.inspector.image, imagePaintSnapshot(authorRecord));
    assert.deepEqual(snapshot.inspector.solidBase, baseline.fills[0]);
    assert.equal(snapshot.inspector.fillCount, 2);
    assert.deepEqual({
      imageRef: snapshot.canvas.imageRef,
      imageScaleMode: snapshot.inspector.image.imageScaleMode,
      editorScaleMode: snapshot.inspector.image.editorScaleMode,
      cropRect: snapshot.canvas.cropRect,
    }, expectation);
    assert.ok(
      snapshot.canvas.tileRevision > previousTileRevision,
      `${step} must invalidate the same-bounds document tile`,
    );
    assert.deepEqual(snapshot.canvas.bounds, {
      x: 19174.13,
      y: 1564,
      width: 63,
      height: 63,
    });
    assert.deepEqual(snapshot.canvas.fillTypes, ['SOLID', 'IMAGE']);
    assert.deepEqual(snapshot.layers, {
      selectedRowId: baseline.id,
      row: {
        id: baseline.id,
        name: 'Photo',
        parentId: '23:3132',
        parentPosition: '!',
      },
      siblingOrder: [baseline.id],
    });
    assert.deepEqual(snapshot.selection, {
      selectedId: baseline.id,
      selectedLayerTreeId: baseline.id,
      selectedLayerTreeIds: [baseline.id],
    });
    assert.deepEqual(snapshot.camera, {
      scale: 1.25,
      panX: 75,
      panY: -40,
    });
    assert.equal(snapshot.url, '#page=5:54&selection=23:3133');
    assert.equal(snapshot.status, '1 item selected. Zoom 125%.');
    assert.deepEqual(localHistory, {
      entries: [{ label: 'receiver baseline' }],
      index: 0,
    });
    assert.equal(localPersistenceWrites, 0);
    assert.equal(localOutboxWrites, 0);
    assert.equal(receiverUndo.undoStack.length, 0);
    assert.equal(receiverUndo.redoStack.length, 0);
    Object.values(caches)
      .filter((value) => value instanceof Map)
      .forEach((cache) => assert.equal(cache.size, 0));
  }

  function applyAuthorMutation(step, mutator) {
    const previousTileRevision = spatial.documentTileEffectiveRev(tileRect);
    const receiverVector = Y.encodeStateVector(receiverDoc);
    authorRecord = mutator(structuredClone(authorRecord));
    authorDoc.transact(() => {
      writeSharedRecord(authorNodes, authorRecord.id, authorRecord, {
        createMap: () => new Y.Map(),
        createText: () => new Y.Text(),
      });
    }, 'viewer-node');
    authorUndo.stopCapturing();
    publishOrder.length = 0;
    surfaces.length = 0;
    Object.values(caches)
      .filter((value) => value instanceof Map)
      .forEach((cache) => cache.set(`stale-${step}`, true));
    Y.applyUpdateV2(
      receiverDoc,
      Y.encodeStateAsUpdateV2(authorDoc, receiverVector),
      'remote-peer',
    );
    assertPublication(step, previousTileRevision);
  }

  applyAuthorMutation('fill', (record) => ({
    ...record,
    fills: record.fills.map((paint, index) => index === 1 ? {
      ...paint,
      scaleMode: 'FILL',
      imageScaleMode: 'FILL',
    } : paint),
  }));
  applyAuthorMutation('crop', (record) => ({
    ...record,
    fills: record.fills.map((paint, index) => index === 1 ? {
      ...paint,
      scaleMode: 'CROP',
      imageScaleMode: 'CROP',
      transform: {
        m00: 0.75,
        m01: 0,
        m02: 0.1,
        m10: 0,
        m11: 0.5,
        m12: 0.2,
      },
    } : paint),
  }));
  applyAuthorMutation('replacement', (record) => ({
    ...record,
    fills: record.fills.map((paint, index) => index === 1 ? {
      ...paint,
      imageHash: replacementSource.imageHash,
      imageRef: replacementSource.imageRef,
      thumbnailRef: replacementSource.thumbnailRef,
      imageName: replacementSource.imageName,
      originalImageWidth: replacementSource.originalImageWidth,
      originalImageHeight: replacementSource.originalImageHeight,
    } : paint),
  }));

  assert.equal(authorUndo.undoStack.length, 3);
  const applyAuthorHistory = (method, expectedStep) => {
    const previousTileRevision = spatial.documentTileEffectiveRev(tileRect);
    const receiverVector = Y.encodeStateVector(receiverDoc);
    publishOrder.length = 0;
    surfaces.length = 0;
    authorUndo[method]();
    authorRecord = sharedRecordToPlain(authorNodes.get(baseline.id));
    Y.applyUpdateV2(
      receiverDoc,
      Y.encodeStateAsUpdateV2(authorDoc, receiverVector),
      'remote-peer',
    );
    assertPublication(expectedStep, previousTileRevision);
  };
  applyAuthorHistory('undo', 'crop');
  assert.equal(authorUndo.redoStack.length, 1);
  applyAuthorHistory('redo', 'replacement');
  assert.equal(authorUndo.redoStack.length, 0);

  nodeById.set(baseline.id, structuredClone(baseline));
  publishOrder.length = 0;
  surfaces.length = 0;
  caches.depth.set('stale-reload', true);
  harness.applyRealtimeNodeSnapshot(authorNodes);
  assert.deepEqual(imagePaintSnapshot(nodeById.get(baseline.id)), imagePaintSnapshot(authorRecord));
  assert.deepEqual(canvasCropRect(nodeById.get(baseline.id)), expected.get('replacement').cropRect);
  assert.deepEqual(nodeById.get(baseline.id).fills[0], baseline.fills[0]);
  assert.deepEqual({
    selectedId: state.selectedId,
    selectedLayerTreeId: state.selectedLayerTreeId,
    selectedLayerTreeIds: state.selectedLayerTreeIds,
    camera: state.viewport,
    url: `#page=${state.pageId}&selection=${state.selectedId}`,
    status: canvasSelectionAccessibilitySemantics({
      targetKind: 'doc',
      selectionEntries: [{ owner: 'document', sourceId: state.selectedId }],
      zoomPercent: Math.round(state.viewport.scale * 100),
    }).statusMessage,
  }, {
    selectedId: baseline.id,
    selectedLayerTreeId: baseline.id,
    selectedLayerTreeIds: [baseline.id],
    camera: { scale: 1.25, panX: 75, panY: -40 },
    url: '#page=5:54&selection=23:3133',
    status: '1 item selected. Zoom 125%.',
  });
  assert.deepEqual(localHistory, {
    entries: [{ label: 'receiver baseline' }],
    index: 0,
  });
  assert.equal(localPersistenceWrites, 0);
  assert.equal(localOutboxWrites, 0);
  assert.equal(receiverUndo.undoStack.length, 0);
  assert.equal(receiverUndo.redoStack.length, 0);
  assert.ok(publishOrder.includes('clear-tile-images'));
  assert.ok(publishOrder.includes('clear-node-images'));

  receiverUndo.destroy();
  authorUndo.destroy();
  authorDoc.destroy();
  receiverDoc.destroy();
});

test('one peer corner, clip, and mask update invalidates a same-bounds tile atomically', () => {
  const baseline = {
    id: 'selected-clip',
    pageId: 'page-1',
    parentId: 'page-1',
    type: 'FRAME',
    name: 'Selected clipping frame',
    visible: true,
    locked: false,
    x: 20,
    y: 30,
    width: 160,
    height: 120,
    cornerRadius: 0,
    cornerRadii: {
      topLeft: 0,
      topRight: 0,
      bottomRight: 0,
      bottomLeft: 0,
    },
    cornerSmoothing: 0,
    clipsContent: false,
    mask: false,
    isMask: false,
    maskType: 'ALPHA',
    fills: [{ type: 'SOLID', color: '#ff8844' }],
  };
  const roundedClip = {
    ...baseline,
    cornerRadius: 18,
    cornerRadii: {
      topLeft: 12,
      topRight: 24,
      bottomRight: 8,
      bottomLeft: 16,
    },
    cornerSmoothing: 0.6,
    clipsContent: true,
  };
  const inboundMask = {
    ...roundedClip,
    mask: true,
    isMask: true,
    maskType: 'LUMINANCE',
  };
  const maskedTarget = {
    id: 'masked-target',
    pageId: baseline.pageId,
    parentId: baseline.parentId,
    type: 'RECTANGLE',
    name: 'Wide masked target',
    visible: true,
    x: 20,
    y: 30,
    width: 900,
    height: 120,
    fills: [{ type: 'SOLID', color: '#3366ff' }],
  };
  const left = new Y.Doc();
  const right = new Y.Doc();
  const leftNodes = left.getMap('nodes');
  const rightNodes = right.getMap('nodes');
  left.transact(() => {
    writeSharedRecord(leftNodes, baseline.id, baseline, {
      createMap: () => new Y.Map(),
      createText: () => new Y.Text(),
    });
  }, 'baseline');
  connectDocs(left, right);

  const nodeById = new Map([
    [baseline.id, structuredClone(baseline)],
    [maskedTarget.id, structuredClone(maskedTarget)],
  ]);
  const initialNodeById = new Map([
    [baseline.id, structuredClone(baseline)],
    [maskedTarget.id, structuredClone(maskedTarget)],
  ]);
  const state = {
    pageId: baseline.pageId,
    selectedId: baseline.id,
    selectedLayerTreeId: baseline.id,
    selectedLayerTreeIds: [baseline.id],
    viewport: { scale: 1.25, panX: 90, panY: -35 },
  };
  const localHistory = {
    entries: [{ label: 'baseline' }],
    index: 0,
  };
  let localPersistenceWrites = 0;
  const publishOrder = [];
  const surfaceSnapshots = [];
  const caches = {
    clearDeferred: () => publishOrder.push('clear-derived'),
    clearTileImages: () => publishOrder.push('clear-tile-images'),
    clearNodeImages: () => publishOrder.push('clear-node-images'),
    depth: new Map([[baseline.id, 1]]),
    order: new Map([[baseline.id, [0]]]),
    override: new Map([[baseline.id, ['stale']]]),
    instance: new Map([[baseline.id, { stale: true }]]),
    vectorShape: new Map([[baseline.id, 'stale']]),
    symbolDefaults: new Map([[baseline.id, { stale: true }]]),
    symbolText: new Map([[baseline.id, { stale: true }]]),
    layerTree: new Map([[baseline.pageId, { rowName: baseline.name }]]),
  };
  const spatial = actualDocumentTileSpatialIndex();
  const nearTileRect = { x: 0, y: 0, width: 512, height: 512 };
  const farTargetTileRect = { x: 512, y: 0, width: 512, height: 512 };
  const sceneNodesForCurrentRecords = () => [
    nodeById.get(baseline.id),
    nodeById.get(maskedTarget.id),
  ].map((node) => ({
      id: node.id,
      sourceId: node.id,
      sourceNode: node,
      worldBounds: {
        x: node.x,
        y: node.y,
        width: node.width,
        height: node.height,
      },
    }));
  spatial.rebuildDocumentTileSpatialIndex(baseline.pageId, sceneNodesForCurrentRecords());
  assert.equal(spatial.documentTileEffectiveRev(nearTileRect), 0);
  assert.equal(spatial.documentTileEffectiveRev(farTargetTileRect), 0);

  const captureSurface = () => {
    const node = nodeById.get(baseline.id);
    spatial.rebuildDocumentTileSpatialIndex(baseline.pageId, sceneNodesForCurrentRecords());
    return {
      layer: {
        id: node.id,
        name: node.name,
        mask: node.mask === true || node.isMask === true,
      },
      inspector: {
        cornerRadius: node.cornerRadius,
        cornerRadii: decodedCornerRadiiValues(node),
        cornerSmoothing: node.cornerSmoothing,
        clipsContent: node.clipsContent,
        mask: node.mask,
        maskType: node.maskType,
      },
      canvas: {
        clipShape: {
          cornerRadii: decodedCornerRadiiValues(node),
          cornerSmoothing: node.cornerSmoothing,
          clipsContent: node.clipsContent,
          mask: node.mask,
          maskType: node.maskType,
        },
        nearTileRevision: spatial.documentTileEffectiveRev(nearTileRect),
        farTargetTileRevision: spatial.documentTileEffectiveRev(farTargetTileRect),
      },
      selection: {
        selectedId: state.selectedId,
        selectedLayerTreeId: state.selectedLayerTreeId,
        selectedLayerTreeIds: state.selectedLayerTreeIds.slice(),
      },
      status: selectedStatusMessage(),
      camera: { ...state.viewport },
    };
  };
  const harness = injectedRealtimeNodeObserver({
    nodeById,
    initialNodeById,
    rt: { nodes: leftNodes },
    caches,
    commitNodeRecord(nodeId, nextNode, applyingRealtimeUpdate) {
      assert.equal(applyingRealtimeUpdate, true);
      if (!applyingRealtimeUpdate) {
        localHistory.entries.push({ label: 'clip' });
        localPersistenceWrites += 1;
      }
      nodeById.set(nodeId, nextNode);
      publishOrder.push('sync-node');
      return true;
    },
    renderSidebarPanel() {
      publishOrder.push('layers');
      surfaceSnapshots.push({ surface: 'layers', snapshot: captureSurface() });
    },
    renderCanvas(forceFit, options) {
      publishOrder.push('canvas-inspector-status');
      surfaceSnapshots.push({
        surface: 'canvas-inspector-status',
        forceFit,
        options,
        snapshot: captureSurface(),
      });
    },
    applyNodeStyleRefs(node) {
      return node;
    },
  });
  const localUndo = new Y.UndoManager([leftNodes], {
    trackedOrigins: new Set(['viewer-node']),
  });

  const applyPeerRecord = (record, origin) => {
    publishOrder.length = 0;
    surfaceSnapshots.length = 0;
    const stateVector = Y.encodeStateVector(left);
    right.transact(() => {
      writeSharedRecord(rightNodes, record.id, record, {
        createMap: () => new Y.Map(),
        createText: () => new Y.Text(),
      });
    }, origin);
    Y.applyUpdateV2(
      left,
      Y.encodeStateAsUpdateV2(right, stateVector),
      'remote-peer',
    );
  };

  applyPeerRecord(roundedClip, 'peer-corner-clip');
  assert.deepEqual(publishOrder, [
    'sync-node',
    'clear-derived',
    'layers',
    'canvas-inspector-status',
  ]);
  for (const publication of surfaceSnapshots) {
    assert.deepEqual(publication.snapshot.layer, {
      id: baseline.id,
      name: baseline.name,
      mask: false,
    });
    assert.deepEqual(publication.snapshot.inspector, {
      cornerRadius: 18,
      cornerRadii: roundedClip.cornerRadii,
      cornerSmoothing: 0.6,
      clipsContent: true,
      mask: false,
      maskType: 'ALPHA',
    });
    assert.deepEqual(publication.snapshot.canvas.clipShape, {
      cornerRadii: roundedClip.cornerRadii,
      cornerSmoothing: 0.6,
      clipsContent: true,
      mask: false,
      maskType: 'ALPHA',
    });
    assert.equal(publication.snapshot.canvas.nearTileRevision, 2);
    assert.equal(publication.snapshot.canvas.farTargetTileRevision, 0);
    assert.deepEqual(publication.snapshot.selection, {
      selectedId: baseline.id,
      selectedLayerTreeId: baseline.id,
      selectedLayerTreeIds: [baseline.id],
    });
    assert.equal(publication.snapshot.status, '1 item selected. Zoom 100%.');
    assert.deepEqual(publication.snapshot.camera, {
      scale: 1.25,
      panX: 90,
      panY: -35,
    });
  }

  applyPeerRecord(inboundMask, 'peer-mask');
  assert.deepEqual(publishOrder, [
    'sync-node',
    'clear-derived',
    'layers',
    'canvas-inspector-status',
  ]);
  for (const publication of surfaceSnapshots) {
    assert.equal(publication.snapshot.layer.mask, true);
    assert.equal(publication.snapshot.inspector.mask, true);
    assert.equal(publication.snapshot.inspector.maskType, 'LUMINANCE');
    assert.equal(publication.snapshot.canvas.clipShape.mask, true);
    assert.equal(publication.snapshot.canvas.clipShape.maskType, 'LUMINANCE');
    assert.equal(publication.snapshot.canvas.nearTileRevision, 4);
    assert.equal(publication.snapshot.canvas.farTargetTileRevision, 1);
    assert.deepEqual(publication.snapshot.camera, {
      scale: 1.25,
      panX: 90,
      panY: -35,
    });
  }
  assert.equal(harness.documentContentRevision(), 14);
  assert.equal(harness.sceneGraphView(), null);
  assert.equal(harness.orderedVisibleNodesCacheSize(), 0);
  assert.equal(localPersistenceWrites, 0);
  assert.deepEqual(localHistory, {
    entries: [{ label: 'baseline' }],
    index: 0,
  });
  assert.equal(localUndo.undoStack.length, 0);
  assert.equal(localUndo.redoStack.length, 0);

  localUndo.destroy();
  left.destroy();
  right.destroy();
});

test('one peer text transaction rebuilds selected TEXT paint and keeps its active DOM editor coherent', () => {
  const baseline = {
    id: 'selected-text',
    pageId: 'page-1',
    parentId: 'frame-1',
    type: 'TEXT',
    name: 'Hello',
    visible: true,
    locked: false,
    x: 10,
    y: 20,
    width: 80,
    height: 20,
    localWidth: 80,
    localHeight: 20,
    text: 'Hello',
    fontFamily: 'Inter',
    fontStyle: 'Regular',
    fontWeight: 400,
    fontSize: 16,
    lineHeight: 20,
    lineHeightPx: 20,
    lineHeightUnit: 'PIXELS',
    letterSpacing: 0,
    letterSpacingUnit: 'PIXELS',
    textAutoResize: 'WIDTH_AND_HEIGHT',
    fills: [{ type: 'SOLID', color: '#111111' }],
    textLineSegments: [{
      startCharacter: 0,
      endCharacter: 5,
      baselineX: 0,
      baselineY: 15,
      lineWidth: 40,
      lineHeight: 20,
      lineAscent: 15,
    }],
    textGlyphs: [{
      pathId: 1,
      firstCharacter: 0,
      x: 0,
      y: 15,
      fontSize: 16,
      advance: 8,
    }],
    textStyleRuns: [{ start: 0, end: 5, fontWeight: 400 }],
  };
  const nextText = 'Remote hello\nSecond line';
  const inbound = {
    ...baseline,
    name: baseline.name,
    x: 30,
    y: 40,
    width: 180,
    height: 56,
    localWidth: 180,
    localHeight: 56,
    text: nextText,
    fontFamily: 'ABC Whyte',
    fontStyle: 'Italic',
    fontWeight: 600,
    fontSize: 20,
    lineHeight: 28,
    lineHeightPx: 28,
    lineHeightUnit: 'PIXELS',
    letterSpacing: 1.5,
    letterSpacingUnit: 'PIXELS',
    textAutoResize: 'HEIGHT',
    fills: [{ type: 'SOLID', color: '#3366ff' }],
    textStyleRuns: [{
      start: 0,
      end: nextText.length,
      fontFamily: 'ABC Whyte',
      fontStyle: 'Italic',
      fontWeight: 600,
      fontSize: 20,
      lineHeight: 28,
      lineHeightPx: 28,
    }],
  };
  const left = new Y.Doc();
  const right = new Y.Doc();
  const leftNodes = left.getMap('nodes');
  const rightNodes = right.getMap('nodes');
  left.transact(() => {
    writeSharedRecord(leftNodes, baseline.id, baseline, {
      createMap: () => new Y.Map(),
      createText: () => new Y.Text(),
    });
  }, 'baseline');
  connectDocs(left, right);

  const nodeById = new Map([[baseline.id, structuredClone(baseline)]]);
  const initialNodeById = new Map([[baseline.id, structuredClone(baseline)]]);
  const state = {
    pageId: 'page-1',
    selectedId: baseline.id,
    selectedLayerTreeId: baseline.id,
    selectedLayerTreeIds: [baseline.id],
    viewport: { scale: 1, panX: 150, panY: -75 },
    localTextEditor: {
      pageId: 'page-1',
      documentNodeId: baseline.id,
      x: baseline.x,
      y: baseline.y,
      width: baseline.width,
      height: baseline.height,
      text: baseline.text,
      originalText: baseline.text,
      fontFamily: baseline.fontFamily,
      fontStyle: baseline.fontStyle,
      fontWeight: baseline.fontWeight,
      fontSize: baseline.fontSize,
      lineHeight: baseline.lineHeight,
      lineHeightPx: baseline.lineHeightPx,
      lineHeightUnit: baseline.lineHeightUnit,
      letterSpacingPx: baseline.letterSpacing,
      textAutoResize: baseline.textAutoResize,
      fills: structuredClone(baseline.fills),
      textStyleRuns: structuredClone(baseline.textStyleRuns),
      decodedTextStyleRuns: [],
      authoredTextStyleRuns: structuredClone(baseline.textStyleRuns),
      originalTextStyleRuns: structuredClone(baseline.textStyleRuns),
      textMetricBaseline: {
        sourceText: baseline.text,
        sourceWidth: baseline.width,
        sourceLineWidth: 40,
      },
      selectionStart: baseline.text.length,
      selectionEnd: baseline.text.length,
      liveHistoryCaptured: false,
    },
  };
  const textarea = {
    value: baseline.text,
    selectionStart: baseline.text.length,
    selectionEnd: baseline.text.length,
    setSelectionRange(start, end) {
      this.selectionStart = start;
      this.selectionEnd = end;
    },
  };
  const autosizeCalls = [];
  const syncActiveDocumentTextEditorFromRealtime = actualTextEditorRealtimeSync({
    state,
    textarea,
    autosizeCalls,
  });
  const localHistory = {
    entries: [{ label: 'baseline' }],
    index: 0,
  };
  let localPersistenceWrites = 0;
  const publishOrder = [];
  const surfaceSnapshots = [];
  const renderCache = {
    signature: textRenderSignature(baseline),
    revision: 1,
  };
  const fontAvailabilityCache = new Map([['Inter', { installed: true }]]);
  const caches = {
    clearDeferred: () => publishOrder.push('clear-derived'),
    clearTileImages: () => publishOrder.push('clear-tile-images'),
    clearNodeImages: () => publishOrder.push('clear-node-images'),
    depth: new Map([[baseline.id, 2]]),
    order: new Map([[baseline.id, [0, 1]]]),
    override: new Map([[baseline.id, ['stale']]]),
    instance: new Map([[baseline.id, { stale: true }]]),
    vectorShape: new Map([[baseline.id, 'stale']]),
    symbolDefaults: new Map([[baseline.id, { stale: true }]]),
    symbolText: new Map([[baseline.id, { stale: true }]]),
    layerTree: new Map([['page-1', { rowName: baseline.name }]]),
  };
  const glyphPaths = { 1: 'M 0 0 L 1 0 L 1 1 Z' };
  const captureSurface = () => {
    const node = nodeById.get(baseline.id);
    const signature = textRenderSignature(node);
    if (signature !== renderCache.signature) {
      renderCache.signature = signature;
      renderCache.revision += 1;
    }
    if (!fontAvailabilityCache.has(node.fontFamily)) {
      fontAvailabilityCache.set(node.fontFamily, { installed: true });
    }
    return {
      layer: {
        id: node.id,
        name: node.name,
      },
      inspector: {
        text: node.text,
        fontFamily: node.fontFamily,
        fontStyle: node.fontStyle,
        fontWeight: node.fontWeight,
        fontSize: node.fontSize,
        lineHeight: node.lineHeight,
        lineHeightUnit: node.lineHeightUnit,
        letterSpacing: node.letterSpacing,
      },
      canvas: {
        signature,
        bounds: {
          x: node.x,
          y: node.y,
          width: node.width,
          height: node.height,
        },
        fill: node.fills[0].color,
        decodedLineCount: decodedTextLineSegments(node, {
          sourceText: node.text,
          renderedText: node.text,
          initialNode: baseline,
          initialText: baseline.text,
        }).length,
        decodedGlyphCount: decodedTextGlyphOutlines(node, glyphPaths, {
          sourceText: node.text,
          renderedText: node.text,
          initialNode: baseline,
          initialText: baseline.text,
        }).length,
        renderRevision: renderCache.revision,
      },
      selection: {
        selectedId: state.selectedId,
        selectedLayerTreeId: state.selectedLayerTreeId,
        selectedLayerTreeIds: state.selectedLayerTreeIds.slice(),
      },
      status: selectedStatusMessage(),
      camera: { ...state.viewport },
    };
  };
  const harness = injectedRealtimeNodeObserver({
    nodeById,
    initialNodeById,
    rt: { nodes: leftNodes },
    caches,
    syncActiveDocumentTextEditorFromRealtime,
    commitNodeRecord(nodeId, nextNode, applyingRealtimeUpdate) {
      assert.equal(applyingRealtimeUpdate, true);
      if (!applyingRealtimeUpdate) {
        localHistory.entries.push({ label: 'text' });
        localPersistenceWrites += 1;
      }
      nodeById.set(nodeId, nextNode);
      publishOrder.push('sync-node');
      return true;
    },
    renderSidebarPanel() {
      publishOrder.push('layers');
      surfaceSnapshots.push({ surface: 'layers', snapshot: captureSurface() });
    },
    renderCanvas(forceFit, options) {
      publishOrder.push('canvas-inspector-status');
      surfaceSnapshots.push({
        surface: 'canvas-inspector-status',
        forceFit,
        options,
        snapshot: captureSurface(),
      });
    },
    applyNodeStyleRefs(node) {
      return node;
    },
  });
  const localUndo = new Y.UndoManager([leftNodes], {
    trackedOrigins: new Set(['viewer-node']),
  });

  const leftVector = Y.encodeStateVector(left);
  right.transact(() => {
    writeSharedRecord(rightNodes, inbound.id, inbound, {
      createMap: () => new Y.Map(),
      createText: () => new Y.Text(),
    });
  }, 'peer-text');
  Y.applyUpdateV2(
    left,
    Y.encodeStateAsUpdateV2(right, leftVector),
    'remote-peer',
  );

  assert.deepEqual(publishOrder, [
    'sync-node',
    'clear-derived',
    'layers',
    'canvas-inspector-status',
  ]);
  assert.equal(harness.documentContentRevision(), 13);
  assert.equal(harness.sceneGraphView(), null);
  assert.equal(harness.orderedVisibleNodesCacheSize(), 0);
  assert.deepEqual(
    surfaceSnapshots.map((entry) => entry.surface),
    ['layers', 'canvas-inspector-status'],
  );
  for (const publication of surfaceSnapshots) {
    assert.deepEqual(publication.snapshot.layer, {
      id: baseline.id,
      name: nextText,
    });
    assert.deepEqual(publication.snapshot.inspector, {
      text: nextText,
      fontFamily: 'ABC Whyte',
      fontStyle: 'Italic',
      fontWeight: 600,
      fontSize: 20,
      lineHeight: 28,
      lineHeightUnit: 'PIXELS',
      letterSpacing: 1.5,
    });
    assert.deepEqual(publication.snapshot.canvas.bounds, {
      x: 30,
      y: 40,
      width: 180,
      height: 56,
    });
    assert.equal(publication.snapshot.canvas.fill, '#3366ff');
    assert.equal(publication.snapshot.canvas.decodedLineCount, 0);
    assert.equal(publication.snapshot.canvas.decodedGlyphCount, 0);
    assert.equal(publication.snapshot.canvas.renderRevision, 2);
    assert.deepEqual(publication.snapshot.selection, {
      selectedId: baseline.id,
      selectedLayerTreeId: baseline.id,
      selectedLayerTreeIds: [baseline.id],
    });
    assert.equal(publication.snapshot.status, '1 item selected. Zoom 100%.');
    assert.deepEqual(publication.snapshot.camera, {
      scale: 1,
      panX: 150,
      panY: -75,
    });
  }
  assert.equal(textarea.value, nextText);
  assert.deepEqual(autosizeCalls, [nextText]);
  assert.deepEqual({
    x: state.localTextEditor.x,
    y: state.localTextEditor.y,
    width: state.localTextEditor.width,
    height: state.localTextEditor.height,
    fontFamily: state.localTextEditor.fontFamily,
    fontStyle: state.localTextEditor.fontStyle,
    fontWeight: state.localTextEditor.fontWeight,
    fontSize: state.localTextEditor.fontSize,
    lineHeight: state.localTextEditor.lineHeight,
    lineHeightPx: state.localTextEditor.lineHeightPx,
    lineHeightUnit: state.localTextEditor.lineHeightUnit,
    letterSpacingPx: state.localTextEditor.letterSpacingPx,
    textAutoResize: state.localTextEditor.textAutoResize,
    fills: state.localTextEditor.fills,
    textStyleRuns: state.localTextEditor.textStyleRuns,
    textMetricBaseline: state.localTextEditor.textMetricBaseline,
  }, {
    x: 30,
    y: 40,
    width: 180,
    height: 56,
    fontFamily: 'ABC Whyte',
    fontStyle: 'Italic',
    fontWeight: 600,
    fontSize: 20,
    lineHeight: 28,
    lineHeightPx: 28,
    lineHeightUnit: 'PIXELS',
    letterSpacingPx: 1.5,
    textAutoResize: 'HEIGHT',
    fills: [{ type: 'SOLID', color: '#3366ff' }],
    textStyleRuns: normalizeTextStyleRuns(inbound.textStyleRuns, nextText.length),
    textMetricBaseline: {
      sourceText: nextText,
      sourceWidth: 180,
      sourceLineWidth: 0,
    },
  });
  assert.equal(fontAvailabilityCache.has('Inter'), true);
  assert.equal(fontAvailabilityCache.has('ABC Whyte'), true);
  assert.equal(localPersistenceWrites, 0);
  assert.deepEqual(localHistory, {
    entries: [{ label: 'baseline' }],
    index: 0,
  });
  assert.equal(localUndo.undoStack.length, 0);
  assert.equal(localUndo.redoStack.length, 0);
  assert.deepEqual(
    Object.fromEntries(
      Object.entries(caches)
        .filter(([, value]) => value instanceof Map)
        .map(([key, value]) => [key, value.size]),
    ),
    {
      depth: 0,
      order: 0,
      override: 0,
      instance: 0,
      vectorShape: 0,
      symbolDefaults: 0,
      symbolText: 0,
      layerTree: 0,
    },
  );

  localUndo.destroy();
  left.destroy();
  right.destroy();
});

test('selected-node peer updates keep the real publication and history owners synchronous', () => {
  const applyNode = sourceBetween(
    'function applyRealtimeNodeEntry(nodeId, value)',
    'function handleRealtimeMutationsAcknowledged(event)',
  );
  const syncNode = viewerFunctionSource(viewerSource, 'syncNodeRecord');
  const realtimeBinding = sourceBetween(
    'function bindRealtimeMutationMirror()',
    'function renderAfterRealtimePageMutation(previousPageId)',
  );
  const nodeObserver = realtimeBinding.slice(
    realtimeBinding.indexOf('rt.nodes.observeDeep'),
    realtimeBinding.indexOf('rt.meta.observeDeep'),
  );
  const clearCaches = sourceBetween(
    'function clearDerivedNodeCaches(options = {})',
    'function finalizeInteractiveDerivedCaches()',
  );
  const selectedNode = sourceBetween(
    'function selectedNode()',
    'function rememberTextToolTypography(node)',
  );
  const layerDisplay = sourceBetween(
    'function buildLayerDisplayNode(sourceNode, options = {})',
    'function buildLocalLayerDisplayNode(item, options = {})',
  );
  const renderCanvas = sourceBetween(
    'function renderCanvas(forceFit = false, options = {})',
    'function render(forceFit = false, canvasOptions = {})',
  );
  const textEditorSync = sourceBetween(
    'function syncActiveDocumentTextEditorFromRealtime(nextNode)',
    'function textNodeEditableForInlineEdit(node, page = currentPage())',
  );
  const textAtlasEntry = sourceBetween(
    'function documentTextAtlasEntry(sceneNode, index = 0)',
    'function buildSceneGpuTextSnapshotWithState(',
  );
  const textSvg = sourceBetween(
    'function renderTextSvgNode(',
    'function renderLineSvgNode(',
  );
  const tilePaintGeometry = sourceBetween(
    'function documentTilePaintGeometrySignature(node)',
    'function documentTileVisualSignature(sceneNode)',
  );
  const tileSpatialIndex = sourceBetween(
    'function documentTileVisualSignature(sceneNode)',
    '// Unique sceneNodes whose buckets overlap a rect, preserving scene order.',
  );
  const nodeImageRequest = sourceBetween(
    'function requestSceneDocumentNodeImage(sceneNode, worldRect, svgMarkup, imageId)',
    'function sceneDocumentGpuPrimitiveVersion(sceneNode, node, index, suffix = \'\')',
  );
  const mediaPaintMarkup = sourceBetween(
    'function sceneDocumentImagePaintMarkup(node, paint, shapeKind, width, height, scopeId)',
    'function sceneDocumentCanvasPaintEntry(node, options = {})',
  );

  assert.match(
    applyNode,
    /applyingRealtimeUpdate = true;[\s\S]*nextNode = applyNodeStyleRefs\(clone\);[\s\S]*syncNodeRecord\(nextNode\.id, nextNode\);[\s\S]*applyingRealtimeUpdate = wasApplyingRealtimeUpdate/,
  );
  assert.match(
    syncNode,
    /if \(!applyingRealtimeUpdate && !localHistory\.applying && localHistory\.suppressRecordDepth === 0\) \{\s*pushLocalHistorySnapshot/,
  );
  assert.match(syncNode, /nodeById\.set\(nodeId, nextNode\);\s*documentAssetResolver\.registerNode\(nextNode\)/);
  assert.match(
    nodeObserver,
    /applyRealtimeNodeEntry\(key, rt\.nodes\.get\(key\)\)[\s\S]*clearDerivedNodeCaches\(\{ preserveRasterAssets: true \}\);\s*sceneGraphView = null;[\s\S]*renderSidebarPanel\(\)[\s\S]*renderCanvas\(false, \{ preserveCurrentCanvasOnPendingRaster: true \}\)/,
  );
  assert.doesNotMatch(
    nodeObserver,
    /requestAnimationFrame|queueMicrotask|setTimeout|pushLocalHistorySnapshot|persistLocalScene/,
  );
  assert.match(clearCaches, /documentContentRevision\+\+/);
  assert.match(clearCaches, /depthCache\.clear\(\)/);
  assert.match(clearCaches, /orderPathCache\.clear\(\)/);
  assert.match(clearCaches, /overridePathCache\.clear\(\)/);
  assert.match(clearCaches, /instanceDataCache\.clear\(\)/);
  assert.match(clearCaches, /layerTreeCacheByPageId\.clear\(\)/);
  assert.match(selectedNode, /return nodeById\.get\(state\.selectedId\) \|\| null/);
  assert.match(layerDisplay, /let displayNode = \{\s*\.\.\.sourceNode/);
  assert.match(renderCanvas, /const selected = selectedNode\(\)/);
  assert.match(
    renderCanvas,
    /if \(!shouldSkipInspectorForCanvasRender\(options\)\) \{\s*renderInspector\(\)/,
  );
  assert.match(textEditorSync, /fontFamily: nextNode\.fontFamily \|\| 'Inter'/);
  assert.match(textEditorSync, /lineHeightPx,/);
  assert.match(textEditorSync, /textStyleRuns: nextTextStyleRuns/);
  assert.match(textEditorSync, /textMetricBaseline: documentTextEditorMetricBaseline\(nextNode\)/);
  assert.doesNotMatch(textEditorSync, /if \(currentText === nextText\) return false/);
  assert.match(
    textAtlasEntry,
    /fontFamily,[\s\S]*fontStyle,[\s\S]*fontWeight,[\s\S]*roundMetric\(fontSize\),[\s\S]*roundMetric\(lineHeightPx\),[\s\S]*renderedText/,
  );
  assert.match(
    textSvg,
    /const renderedText = renderedTextContent\(node\)[\s\S]*font-size="\$\{fontSize\}"[\s\S]*line-height:\$\{roundMetric\(lineHeightPx\)\}px/,
  );
  assert.match(
    tilePaintGeometry,
    /textTruncation: String\(node\?\.textTruncation \|\| ''\)\.trim\(\)\.toUpperCase\(\)/,
  );
  assert.match(
    tileSpatialIndex,
    /return type === 'IMAGE' \|\| type === 'VIDEO'[\s\S]*cornerRadius: Number\(node\?\.cornerRadius\)[\s\S]*clipsContent: node\?\.clipsContent === true[\s\S]*function documentTileMaskScopeSignatureForNodes[\s\S]*node\?\.mask === true \|\| node\?\.isMask === true[\s\S]*maskScopeChanged[\s\S]*visualSignature: documentTileVisualSignature\(sceneNode\)[\s\S]*ob\.visualSignature !== nb\.visualSignature[\s\S]*if \(maskScopeChanged\) \{[\s\S]*bumpDocumentSpatialRev\(bounds\)/,
  );
  assert.match(
    tileSpatialIndex,
    /rotation: Number\(node\?\.rotation\) \|\| 0,[\s\S]*absoluteTransform: node\?\.absoluteTransform \? \[[\s\S]*Number\(node\.absoluteTransform\.m12\) \|\| 0/,
  );
  assert.match(
    nodeImageRequest,
    /const embeddedMarkup = embeddedSceneDocumentMarkup\(svgMarkup\)[\s\S]*const signature = \[[\s\S]*embeddedMarkup,[\s\S]*\]\.join\('\|'\)/,
  );
  assert.match(
    mediaPaintMarkup,
    /const href = sceneDocumentImageHref\(paint\)[\s\S]*paint\.imageScaleMode === 'STRETCH' \|\| paint\.imageScaleMode === 'CROP'[\s\S]*stretchImagePaintRect\(paint, width, height\)/,
  );
});

test('iOS Boolean operation and mask state converge through peer undo, redo, and stale reload', () => {
  const maskBaseline = structuredClone(iosNodeById.get('1173:8513'));
  const xorBaseline = structuredClone(iosNodeById.get('839:7146'));
  assert.deepEqual({
    id: maskBaseline?.id,
    name: maskBaseline?.name,
    type: maskBaseline?.type,
    pageId: maskBaseline?.pageId,
    parentId: maskBaseline?.parentId,
    parentPosition: maskBaseline?.parentPosition,
    visible: maskBaseline?.visible,
    mask: maskBaseline?.mask,
    operation: maskBaseline?.booleanOperation,
    bounds: [
      maskBaseline?.x,
      maskBaseline?.y,
      maskBaseline?.width,
      maskBaseline?.height,
    ],
  }, {
    id: '1173:8513',
    name: 'Mask',
    type: 'BOOLEAN_OPERATION',
    pageId: '1002:6666',
    parentId: '1324:19278',
    parentPosition: '"',
    visible: false,
    mask: true,
    operation: 'SUBTRACT',
    bounds: [96, 1140, 393, 320],
  });
  assert.deepEqual({
    id: xorBaseline?.id,
    name: xorBaseline?.name,
    type: xorBaseline?.type,
    pageId: xorBaseline?.pageId,
    parentId: xorBaseline?.parentId,
    parentPosition: xorBaseline?.parentPosition,
    visible: xorBaseline?.visible,
    mask: xorBaseline?.mask,
    operation: xorBaseline?.booleanOperation,
    bounds: [
      xorBaseline?.x,
      xorBaseline?.y,
      xorBaseline?.width,
      xorBaseline?.height,
    ],
  }, {
    id: '839:7146',
    name: 'Wifi',
    type: 'BOOLEAN_OPERATION',
    pageId: '5:54',
    parentId: '839:7141',
    parentPosition: '"',
    visible: true,
    mask: false,
    operation: 'XOR',
    bounds: [3828, 1394, 17, 11.83],
  });

  const maskChildOrder = iosManifest.nodes
    .filter((node) => node.parentId === maskBaseline.id)
    .sort((left, right) => left.parentPosition.localeCompare(right.parentPosition))
    .map((node) => node.id);
  const maskSiblingOrder = iosManifest.nodes
    .filter((node) => node.parentId === maskBaseline.parentId)
    .sort((left, right) => left.parentPosition.localeCompare(right.parentPosition))
    .map((node) => node.id);
  const xorChildOrder = iosManifest.nodes
    .filter((node) => node.parentId === xorBaseline.id)
    .sort((left, right) => left.parentPosition.localeCompare(right.parentPosition))
    .map((node) => node.id);
  const xorSiblingOrder = iosManifest.nodes
    .filter((node) => node.parentId === xorBaseline.parentId)
    .sort((left, right) => left.parentPosition.localeCompare(right.parentPosition))
    .map((node) => node.id);
  assert.deepEqual(maskChildOrder, ['1173:8514', '1173:8515']);
  assert.deepEqual(maskSiblingOrder, ['1324:18083', '1173:8513', '36:6837']);
  assert.deepEqual(xorChildOrder, ['839:7147', '839:7148', '839:7149']);
  assert.deepEqual(xorSiblingOrder, ['1015:6223', '839:7146', '839:7150']);

  const authorDoc = new Y.Doc();
  const receiverDoc = new Y.Doc();
  const authorNodes = authorDoc.getMap('nodes');
  const receiverNodes = receiverDoc.getMap('nodes');
  authorDoc.transact(() => {
    for (const record of [maskBaseline, xorBaseline]) {
      writeSharedRecord(authorNodes, record.id, record, {
        createMap: () => new Y.Map(),
        createText: () => new Y.Text(),
      });
    }
  }, 'baseline');
  connectDocs(authorDoc, receiverDoc);

  const nodeById = new Map(iosManifest.nodes
    .filter((node) => (
      node.id === maskBaseline.id
      || node.parentId === maskBaseline.id
      || node.id === xorBaseline.id
      || node.parentId === xorBaseline.id
    ))
    .map((node) => [node.id, structuredClone(node)]));
  const initialNodeById = new Map(
    Array.from(nodeById, ([id, node]) => [id, structuredClone(node)]),
  );
  const childrenById = new Map([
    [maskBaseline.id, maskChildOrder],
    [xorBaseline.id, xorChildOrder],
  ]);
  const {
    booleanOperationLabel,
    layerIconKey,
    normalizeBooleanOperation,
  } = createNodeTypeUtils({
    nodeById,
    childrenById,
    state: { activeTool: 'move', activeShape: 'rectangle' },
    hasVectorData: (node) => Array.isArray(node?.vectorPaths) && node.vectorPaths.length > 0,
    BOOLEAN_OPERATION_VALUES: new Set(['UNION', 'SUBTRACT', 'INTERSECT', 'EXCLUDE']),
    SHAPE_TOOL_CONFIG: {},
    currentShapeTool: () => null,
  });
  assert.equal(normalizeBooleanOperation(xorBaseline.booleanOperation), 'EXCLUDE');
  assert.equal(booleanOperationLabel(xorBaseline.booleanOperation), 'Exclude');

  const state = {
    pageId: xorBaseline.pageId,
    selectedId: xorBaseline.id,
    selectedLayerTreeId: xorBaseline.id,
    selectedLayerTreeIds: [xorBaseline.id],
    viewport: { scale: 1.5, panX: 80, panY: -45 },
  };
  const localHistory = {
    entries: [{ label: 'receiver baseline' }],
    index: 0,
  };
  let localPersistenceWrites = 0;
  let localOutboxWrites = 0;
  const publishOrder = [];
  const surfaces = [];
  const caches = {
    clearDeferred: () => publishOrder.push('clear-derived'),
    clearTileImages: () => publishOrder.push('clear-tile-images'),
    clearNodeImages: () => publishOrder.push('clear-node-images'),
    depth: new Map(),
    order: new Map(),
    override: new Map(),
    instance: new Map(),
    vectorShape: new Map(),
    symbolDefaults: new Map(),
    symbolText: new Map(),
    layerTree: new Map(),
  };
  const maskSpatial = actualDocumentTileSpatialIndex();
  const xorSpatial = actualDocumentTileSpatialIndex();
  const maskTileRect = { x: 0, y: 1024, width: 512, height: 512 };
  const xorTileRect = { x: 3584, y: 1024, width: 512, height: 512 };
  const sceneNodeFor = (id) => {
    const node = nodeById.get(id);
    return {
      id: node.id,
      sourceId: node.id,
      sourceNode: node,
      worldBounds: {
        x: node.x,
        y: node.y,
        width: node.width,
        height: node.height,
      },
    };
  };
  maskSpatial.rebuildDocumentTileSpatialIndex(maskBaseline.pageId, [
    sceneNodeFor(maskBaseline.id),
  ]);
  xorSpatial.rebuildDocumentTileSpatialIndex(xorBaseline.pageId, [
    sceneNodeFor(xorBaseline.id),
  ]);
  const flattenedPathSignature = JSON.stringify(xorBaseline.vectorPaths);

  const captureSurface = () => {
    const node = nodeById.get(state.selectedId);
    const isMaskFixture = node.id === maskBaseline.id;
    const spatial = isMaskFixture ? maskSpatial : xorSpatial;
    const tileRect = isMaskFixture ? maskTileRect : xorTileRect;
    spatial.rebuildDocumentTileSpatialIndex(node.pageId, [sceneNodeFor(node.id)]);
    const masked = node.mask === true || node.isMask === true;
    const operation = normalizeBooleanOperation(node.booleanOperation);
    return {
      layers: {
        selectedRowId: state.selectedLayerTreeId,
        row: {
          id: node.id,
          name: node.name,
          icon: layerIconKey(node),
          marker: masked ? 'Mask' : '',
          parentId: node.parentId,
          parentPosition: node.parentPosition,
        },
        childOrder: isMaskFixture ? maskChildOrder : xorChildOrder,
        siblingOrder: isMaskFixture ? maskSiblingOrder : xorSiblingOrder,
      },
      inspector: {
        selectedId: state.selectedId,
        operation,
        operationLabel: booleanOperationLabel(operation),
        childCount: (childrenById.get(node.id) || []).length,
        maskChecked: masked,
        maskAction: masked ? 'Remove mask' : 'Use as mask',
      },
      canvas: {
        bounds: [node.x, node.y, node.width, node.height],
        operation,
        mask: masked,
        vectorPathSignature: JSON.stringify(node.vectorPaths),
        tileRevision: spatial.documentTileEffectiveRev(tileRect),
      },
      selection: {
        selectedId: state.selectedId,
        selectedLayerTreeId: state.selectedLayerTreeId,
        selectedLayerTreeIds: state.selectedLayerTreeIds.slice(),
      },
      camera: { ...state.viewport },
      url: `#page=${state.pageId}&selection=${state.selectedId}`,
      status: canvasSelectionAccessibilitySemantics({
        targetKind: 'doc',
        selectionEntries: [{ owner: 'document', sourceId: state.selectedId }],
        zoomPercent: Math.round(state.viewport.scale * 100),
      }).statusMessage,
    };
  };
  const harness = injectedRealtimeNodeObserver({
    nodeById,
    initialNodeById,
    rt: { nodes: receiverNodes },
    caches,
    commitNodeRecord(nodeId, nextNode, applyingRealtimeUpdate) {
      assert.equal(applyingRealtimeUpdate, true);
      if (!applyingRealtimeUpdate) {
        localHistory.entries.push({ label: 'boolean or mask' });
        localPersistenceWrites += 1;
      }
      nodeById.set(nodeId, nextNode);
      publishOrder.push('sync-node');
      return true;
    },
    renderSidebarPanel() {
      publishOrder.push('layers');
      surfaces.push({ surface: 'layers', snapshot: captureSurface() });
    },
    renderCanvas(forceFit, options) {
      publishOrder.push('canvas-inspector-status');
      surfaces.push({
        surface: 'canvas-inspector-status',
        forceFit,
        options,
        snapshot: captureSurface(),
      });
    },
    applyNodeStyleRefs(node) {
      return node;
    },
  });
  const authorUndo = new Y.UndoManager([authorNodes], {
    trackedOrigins: new Set(['viewer-node']),
  });
  const receiverUndo = new Y.UndoManager([receiverNodes], {
    trackedOrigins: new Set(['viewer-node']),
  });
  receiverDoc.on('updateV2', (_update, origin) => {
    if (origin === 'viewer-node') {
      localOutboxWrites += 1;
    }
  });

  const assertReceiverIsolation = () => {
    assert.deepEqual(localHistory, {
      entries: [{ label: 'receiver baseline' }],
      index: 0,
    });
    assert.equal(localPersistenceWrites, 0);
    assert.equal(localOutboxWrites, 0);
    assert.equal(receiverUndo.undoStack.length, 0);
    assert.equal(receiverUndo.redoStack.length, 0);
    Object.values(caches)
      .filter((value) => value instanceof Map)
      .forEach((cache) => assert.equal(cache.size, 0));
  };
  const assertPublication = ({
    expectedId,
    operation,
    mask,
    icon,
    marker,
    previousTileRevision,
    tileMustAdvance,
  }) => {
    assert.deepEqual(publishOrder, [
      'sync-node',
      'clear-derived',
      'layers',
      'canvas-inspector-status',
    ]);
    assert.equal(surfaces.length, 2);
    assert.deepEqual(surfaces[0].snapshot, surfaces[1].snapshot);
    assert.equal(surfaces[1].forceFit, false);
    assert.deepEqual(surfaces[1].options, {
      preserveCurrentCanvasOnPendingRaster: true,
    });
    const snapshot = surfaces[0].snapshot;
    assert.equal(snapshot.layers.selectedRowId, expectedId);
    assert.equal(snapshot.layers.row.icon, icon);
    assert.equal(snapshot.layers.row.marker, marker);
    assert.equal(snapshot.inspector.operation, operation);
    assert.equal(snapshot.inspector.operationLabel, booleanOperationLabel(operation));
    assert.equal(snapshot.inspector.maskChecked, mask);
    assert.equal(snapshot.inspector.maskAction, mask ? 'Remove mask' : 'Use as mask');
    assert.equal(snapshot.canvas.operation, operation);
    assert.equal(snapshot.canvas.mask, mask);
    if (expectedId === xorBaseline.id) {
      assert.equal(snapshot.canvas.vectorPathSignature, flattenedPathSignature);
    }
    if (tileMustAdvance) {
      assert.ok(snapshot.canvas.tileRevision > previousTileRevision);
    } else {
      assert.equal(snapshot.canvas.tileRevision, previousTileRevision);
    }
    assert.deepEqual(snapshot.selection, {
      selectedId: expectedId,
      selectedLayerTreeId: expectedId,
      selectedLayerTreeIds: [expectedId],
    });
    assert.deepEqual(snapshot.camera, { scale: 1.5, panX: 80, panY: -45 });
    assert.equal(snapshot.url, `#page=${state.pageId}&selection=${expectedId}`);
    assert.equal(snapshot.status, '1 item selected. Zoom 150%.');
    assertReceiverIsolation();
  };
  const selectFixture = (record) => {
    state.pageId = record.pageId;
    state.selectedId = record.id;
    state.selectedLayerTreeId = record.id;
    state.selectedLayerTreeIds = [record.id];
  };
  const clearForInbound = (step) => {
    publishOrder.length = 0;
    surfaces.length = 0;
    Object.values(caches)
      .filter((value) => value instanceof Map)
      .forEach((cache) => cache.set(`stale-${step}`, true));
  };
  const writeAuthorRecord = (record) => {
    authorDoc.transact(() => {
      writeSharedRecord(authorNodes, record.id, record, {
        createMap: () => new Y.Map(),
        createText: () => new Y.Text(),
      });
    }, 'viewer-node');
    authorUndo.stopCapturing();
  };
  const deliverAuthorDelta = (receiverVector) => {
    Y.applyUpdateV2(
      receiverDoc,
      Y.encodeStateAsUpdateV2(authorDoc, receiverVector),
      'remote-peer',
    );
  };
  const authorHistory = (method, selectedRecord, assertion) => {
    selectFixture(selectedRecord);
    const selectedSpatial = selectedRecord.id === maskBaseline.id ? maskSpatial : xorSpatial;
    const selectedTile = selectedRecord.id === maskBaseline.id ? maskTileRect : xorTileRect;
    const previousTileRevision = selectedSpatial.documentTileEffectiveRev(selectedTile);
    const receiverVector = Y.encodeStateVector(receiverDoc);
    clearForInbound(`author-${method}-${selectedRecord.id}`);
    authorUndo[method]();
    deliverAuthorDelta(receiverVector);
    assertion(previousTileRevision);
  };

  selectFixture(xorBaseline);
  let previousTileRevision = xorSpatial.documentTileEffectiveRev(xorTileRect);
  let receiverVector = Y.encodeStateVector(receiverDoc);
  clearForInbound('operation-union');
  writeAuthorRecord({
    ...sharedRecordToPlain(authorNodes.get(xorBaseline.id)),
    booleanOperation: 'UNION',
  });
  deliverAuthorDelta(receiverVector);
  assertPublication({
    expectedId: xorBaseline.id,
    operation: 'UNION',
    mask: false,
    icon: 'boolean',
    marker: '',
    previousTileRevision,
    tileMustAdvance: false,
  });
  authorHistory('undo', xorBaseline, (tileRevision) => assertPublication({
    expectedId: xorBaseline.id,
    operation: 'EXCLUDE',
    mask: false,
    icon: 'boolean',
    marker: '',
    previousTileRevision: tileRevision,
    tileMustAdvance: false,
  }));
  authorHistory('redo', xorBaseline, (tileRevision) => assertPublication({
    expectedId: xorBaseline.id,
    operation: 'UNION',
    mask: false,
    icon: 'boolean',
    marker: '',
    previousTileRevision: tileRevision,
    tileMustAdvance: false,
  }));

  selectFixture(maskBaseline);
  previousTileRevision = maskSpatial.documentTileEffectiveRev(maskTileRect);
  receiverVector = Y.encodeStateVector(receiverDoc);
  clearForInbound('mask-off');
  writeAuthorRecord({
    ...sharedRecordToPlain(authorNodes.get(maskBaseline.id)),
    mask: false,
    isMask: false,
    maskType: 'ALPHA',
  });
  deliverAuthorDelta(receiverVector);
  assertPublication({
    expectedId: maskBaseline.id,
    operation: 'SUBTRACT',
    mask: false,
    icon: 'boolean',
    marker: '',
    previousTileRevision,
    tileMustAdvance: true,
  });

  previousTileRevision = maskSpatial.documentTileEffectiveRev(maskTileRect);
  receiverVector = Y.encodeStateVector(receiverDoc);
  clearForInbound('mask-on');
  writeAuthorRecord({
    ...sharedRecordToPlain(authorNodes.get(maskBaseline.id)),
    mask: true,
    isMask: true,
    maskType: 'ALPHA',
  });
  deliverAuthorDelta(receiverVector);
  assertPublication({
    expectedId: maskBaseline.id,
    operation: 'SUBTRACT',
    mask: true,
    icon: 'mask',
    marker: 'Mask',
    previousTileRevision,
    tileMustAdvance: true,
  });
  authorHistory('undo', maskBaseline, (tileRevision) => assertPublication({
    expectedId: maskBaseline.id,
    operation: 'SUBTRACT',
    mask: false,
    icon: 'boolean',
    marker: '',
    previousTileRevision: tileRevision,
    tileMustAdvance: true,
  }));
  authorHistory('redo', maskBaseline, (tileRevision) => assertPublication({
    expectedId: maskBaseline.id,
    operation: 'SUBTRACT',
    mask: true,
    icon: 'mask',
    marker: 'Mask',
    previousTileRevision: tileRevision,
    tileMustAdvance: true,
  }));

  nodeById.set(maskBaseline.id, {
    ...structuredClone(maskBaseline),
    mask: false,
    isMask: false,
  });
  nodeById.set(xorBaseline.id, structuredClone(xorBaseline));
  clearForInbound('stale-reload');
  harness.applyRealtimeNodeSnapshot(authorNodes);
  const recoveredMask = nodeById.get(maskBaseline.id);
  const recoveredBoolean = nodeById.get(xorBaseline.id);
  assert.equal(recoveredMask.mask, true);
  assert.equal(recoveredMask.isMask, true);
  assert.equal(recoveredMask.maskType, 'ALPHA');
  assert.equal(normalizeBooleanOperation(recoveredBoolean.booleanOperation), 'UNION');
  assert.equal(JSON.stringify(recoveredBoolean.vectorPaths), flattenedPathSignature);
  assert.deepEqual({
    selectedId: state.selectedId,
    selectedLayerTreeId: state.selectedLayerTreeId,
    selectedLayerTreeIds: state.selectedLayerTreeIds,
    pageId: state.pageId,
    camera: state.viewport,
    url: `#page=${state.pageId}&selection=${state.selectedId}`,
  }, {
    selectedId: maskBaseline.id,
    selectedLayerTreeId: maskBaseline.id,
    selectedLayerTreeIds: [maskBaseline.id],
    pageId: maskBaseline.pageId,
    camera: { scale: 1.5, panX: 80, panY: -45 },
    url: '#page=1002:6666&selection=1173:8513',
  });
  assert.ok(publishOrder.includes('clear-tile-images'));
  assert.ok(publishOrder.includes('clear-node-images'));
  assertReceiverIsolation();

  receiverUndo.destroy();
  authorUndo.destroy();
  authorDoc.destroy();
  receiverDoc.destroy();
});

test('iOS ending truncation invalidates same-bounds text through peer undo, redo, and stale reload', () => {
  const baseline = structuredClone(iosNodeById.get('1310:26380'));
  assert.deepEqual({
    id: baseline?.id,
    name: baseline?.name,
    type: baseline?.type,
    pageId: baseline?.pageId,
    parentId: baseline?.parentId,
    parentPosition: baseline?.parentPosition,
    bounds: [baseline?.x, baseline?.y, baseline?.width, baseline?.height],
    text: baseline?.text,
    typography: [
      baseline?.fontFamily,
      baseline?.fontStyle,
      baseline?.fontSize,
      baseline?.lineHeight,
      baseline?.letterSpacing,
    ],
    truncation: [
      baseline?.textTruncation,
      baseline?.textTruncationStartIndex,
      baseline?.textTruncatedHeight,
    ],
  }, {
    id: '1310:26380',
    name: '✏️ Preview',
    type: 'TEXT',
    pageId: '1002:6666',
    parentId: '1310:26369',
    parentPosition: '"7O',
    bounds: [9293, 538, 362, 40],
    text: 'Here’s a small preview from an email that came in. This preview is usually only between 1 and 3 lines tall.',
    typography: ['SF Pro Text', 'Regular', 15, 20, -0.24],
    truncation: ['ENDING', 102, 40],
  });
  const siblingOrder = iosManifest.nodes
    .filter((node) => node.parentId === baseline.parentId)
    .sort((left, right) => left.parentPosition.localeCompare(right.parentPosition))
    .map((node) => node.id);
  assert.deepEqual(siblingOrder, [
    '1310:26370',
    '1310:26375',
    '1310:26380',
    '1310:26414',
  ]);
  const decodedLines = baseline.textLineSegments.map((line) => (
    baseline.text.slice(line.startCharacter, line.endCharacter)
  ));
  assert.deepEqual(decodedLines, [
    'Here’s a small preview from an email that came in. ',
    'This preview is usually only between 1 and 3 lines ',
    'tall.',
  ]);
  const measureText = (text) => Array.from(String(text || '')).length;
  const paintedLines = (node) => visibleTruncatedTextLines(node, decodedLines, {
    lineHeight: node.lineHeight,
    maxWidth: 51,
    measureText,
  });
  assert.deepEqual(paintedLines(baseline), [
    'Here’s a small preview from an email that came in. ',
    'This preview is usually only between 1 and 3 lines…',
  ]);

  const authorDoc = new Y.Doc();
  const receiverDoc = new Y.Doc();
  const authorNodes = authorDoc.getMap('nodes');
  const receiverNodes = receiverDoc.getMap('nodes');
  authorDoc.transact(() => {
    writeSharedRecord(authorNodes, baseline.id, baseline, {
      createMap: () => new Y.Map(),
      createText: () => new Y.Text(),
    });
  }, 'baseline');
  connectDocs(authorDoc, receiverDoc);

  const nodeById = new Map([[baseline.id, structuredClone(baseline)]]);
  const initialNodeById = new Map([[baseline.id, structuredClone(baseline)]]);
  const state = {
    pageId: baseline.pageId,
    selectedId: baseline.id,
    selectedLayerTreeId: baseline.id,
    selectedLayerTreeIds: [baseline.id],
    viewport: { scale: 1.25, panX: 70, panY: -35 },
  };
  const localHistory = {
    entries: [{ label: 'receiver baseline' }],
    index: 0,
  };
  let localPersistenceWrites = 0;
  let localOutboxWrites = 0;
  const publishOrder = [];
  const surfaces = [];
  const caches = {
    clearDeferred: () => publishOrder.push('clear-derived'),
    clearTileImages: () => publishOrder.push('clear-tile-images'),
    clearNodeImages: () => publishOrder.push('clear-node-images'),
    depth: new Map(),
    order: new Map(),
    override: new Map(),
    instance: new Map(),
    vectorShape: new Map(),
    symbolDefaults: new Map(),
    symbolText: new Map(),
    layerTree: new Map(),
  };
  const spatial = actualDocumentTileSpatialIndex();
  const tileRect = { x: 9216, y: 512, width: 512, height: 512 };
  const sceneNode = () => {
    const node = nodeById.get(baseline.id);
    return {
      id: node.id,
      sourceId: node.id,
      sourceNode: node,
      worldBounds: {
        x: node.x,
        y: node.y,
        width: node.width,
        height: node.height,
      },
    };
  };
  spatial.rebuildDocumentTileSpatialIndex(baseline.pageId, [sceneNode()]);

  const captureSurface = () => {
    const node = nodeById.get(baseline.id);
    spatial.rebuildDocumentTileSpatialIndex(baseline.pageId, [sceneNode()]);
    const truncationEnabled = textTruncationEnabled(node);
    const visibleLines = paintedLines(node);
    return {
      layers: {
        selectedRowId: state.selectedLayerTreeId,
        row: {
          id: node.id,
          name: node.name,
          type: node.type,
          parentId: node.parentId,
          parentPosition: node.parentPosition,
        },
        siblingOrder,
      },
      inspector: {
        selectedId: state.selectedId,
        canonicalField: node.textTruncation,
        legacyEnabledField: node.textTruncateEnabled === true,
        choice: truncationEnabled ? 'TRUNCATE' : 'NONE',
      },
      canvas: {
        text: node.text,
        bounds: [node.x, node.y, node.width, node.height],
        visibleLines,
        ellipsis: visibleLines.some((line) => line.endsWith('…')),
        tileRevision: spatial.documentTileEffectiveRev(tileRect),
      },
      selection: {
        selectedId: state.selectedId,
        selectedLayerTreeId: state.selectedLayerTreeId,
        selectedLayerTreeIds: state.selectedLayerTreeIds.slice(),
      },
      camera: { ...state.viewport },
      url: `#page=${state.pageId}&selection=${state.selectedId}`,
      status: canvasSelectionAccessibilitySemantics({
        targetKind: 'doc',
        selectionEntries: [{ owner: 'document', sourceId: state.selectedId }],
        zoomPercent: Math.round(state.viewport.scale * 100),
      }).statusMessage,
    };
  };
  const harness = injectedRealtimeNodeObserver({
    nodeById,
    initialNodeById,
    rt: { nodes: receiverNodes },
    caches,
    commitNodeRecord(nodeId, nextNode, applyingRealtimeUpdate) {
      assert.equal(applyingRealtimeUpdate, true);
      if (!applyingRealtimeUpdate) {
        localHistory.entries.push({ label: 'text truncation' });
        localPersistenceWrites += 1;
      }
      nodeById.set(nodeId, nextNode);
      publishOrder.push('sync-node');
      return true;
    },
    renderSidebarPanel() {
      publishOrder.push('layers');
      surfaces.push({ surface: 'layers', snapshot: captureSurface() });
    },
    renderCanvas(forceFit, options) {
      publishOrder.push('canvas-inspector-status');
      surfaces.push({
        surface: 'canvas-inspector-status',
        forceFit,
        options,
        snapshot: captureSurface(),
      });
    },
    applyNodeStyleRefs(node) {
      return node;
    },
  });
  const authorUndo = new Y.UndoManager([authorNodes], {
    trackedOrigins: new Set(['viewer-node']),
  });
  const receiverUndo = new Y.UndoManager([receiverNodes], {
    trackedOrigins: new Set(['viewer-node']),
  });
  receiverDoc.on('updateV2', (_update, origin) => {
    if (origin === 'viewer-node') {
      localOutboxWrites += 1;
    }
  });

  const assertReceiverIsolation = () => {
    assert.deepEqual(localHistory, {
      entries: [{ label: 'receiver baseline' }],
      index: 0,
    });
    assert.equal(localPersistenceWrites, 0);
    assert.equal(localOutboxWrites, 0);
    assert.equal(receiverUndo.undoStack.length, 0);
    assert.equal(receiverUndo.redoStack.length, 0);
    Object.values(caches)
      .filter((value) => value instanceof Map)
      .forEach((cache) => assert.equal(cache.size, 0));
  };
  const assertPublication = ({
    enabled,
    previousTileRevision,
  }) => {
    assert.deepEqual(publishOrder, [
      'sync-node',
      'clear-derived',
      'layers',
      'canvas-inspector-status',
    ]);
    assert.equal(surfaces.length, 2);
    assert.deepEqual(surfaces[0].snapshot, surfaces[1].snapshot);
    assert.equal(surfaces[1].forceFit, false);
    assert.deepEqual(surfaces[1].options, {
      preserveCurrentCanvasOnPendingRaster: true,
    });
    const snapshot = surfaces[0].snapshot;
    assert.deepEqual(snapshot.layers, {
      selectedRowId: baseline.id,
      row: {
        id: baseline.id,
        name: '✏️ Preview',
        type: 'TEXT',
        parentId: '1310:26369',
        parentPosition: '"7O',
      },
      siblingOrder,
    });
    assert.deepEqual(snapshot.inspector, {
      selectedId: baseline.id,
      canonicalField: enabled ? 'ENDING' : 'NONE',
      legacyEnabledField: enabled,
      choice: enabled ? 'TRUNCATE' : 'NONE',
    });
    assert.deepEqual(snapshot.canvas.bounds, [9293, 538, 362, 40]);
    assert.equal(snapshot.canvas.text, baseline.text);
    assert.equal(snapshot.canvas.visibleLines.length, enabled ? 2 : 3);
    assert.equal(snapshot.canvas.ellipsis, enabled);
    assert.ok(
      snapshot.canvas.tileRevision > previousTileRevision,
      'truncation state must invalidate the same-bounds text tile',
    );
    assert.deepEqual(snapshot.selection, {
      selectedId: baseline.id,
      selectedLayerTreeId: baseline.id,
      selectedLayerTreeIds: [baseline.id],
    });
    assert.deepEqual(snapshot.camera, { scale: 1.25, panX: 70, panY: -35 });
    assert.equal(snapshot.url, '#page=1002:6666&selection=1310:26380');
    assert.equal(snapshot.status, '1 item selected. Zoom 125%.');
    assertReceiverIsolation();
  };
  const clearForInbound = (step) => {
    publishOrder.length = 0;
    surfaces.length = 0;
    Object.values(caches)
      .filter((value) => value instanceof Map)
      .forEach((cache) => cache.set(`stale-${step}`, true));
  };
  const writeAuthorRecord = (record) => {
    authorDoc.transact(() => {
      writeSharedRecord(authorNodes, record.id, record, {
        createMap: () => new Y.Map(),
        createText: () => new Y.Text(),
      });
    }, 'viewer-node');
    authorUndo.stopCapturing();
  };
  const deliverAuthorDelta = (receiverVector) => {
    Y.applyUpdateV2(
      receiverDoc,
      Y.encodeStateAsUpdateV2(authorDoc, receiverVector),
      'remote-peer',
    );
  };
  const applyAuthorChoice = (choice, enabled) => {
    const previousTileRevision = spatial.documentTileEffectiveRev(tileRect);
    const receiverVector = Y.encodeStateVector(receiverDoc);
    clearForInbound(`choice-${choice}`);
    writeAuthorRecord(nodeWithTextTruncationChoice(
      sharedRecordToPlain(authorNodes.get(baseline.id)),
      choice,
    ));
    deliverAuthorDelta(receiverVector);
    assertPublication({ enabled, previousTileRevision });
  };
  const applyAuthorHistory = (method, enabled) => {
    const previousTileRevision = spatial.documentTileEffectiveRev(tileRect);
    const receiverVector = Y.encodeStateVector(receiverDoc);
    clearForInbound(method);
    authorUndo[method]();
    deliverAuthorDelta(receiverVector);
    assertPublication({ enabled, previousTileRevision });
  };

  applyAuthorChoice('NONE', false);
  applyAuthorChoice('TRUNCATE', true);
  applyAuthorHistory('undo', false);
  applyAuthorHistory('redo', true);

  nodeById.set(baseline.id, nodeWithTextTruncationChoice(
    structuredClone(baseline),
    'NONE',
  ));
  clearForInbound('stale-reload');
  harness.applyRealtimeNodeSnapshot(authorNodes);
  const recovered = nodeById.get(baseline.id);
  assert.equal(recovered.textTruncation, 'ENDING');
  assert.equal(recovered.textTruncateEnabled, true);
  assert.deepEqual(
    [recovered.x, recovered.y, recovered.width, recovered.height],
    [9293, 538, 362, 40],
  );
  assert.deepEqual(paintedLines(recovered), [
    'Here’s a small preview from an email that came in. ',
    'This preview is usually only between 1 and 3 lines…',
  ]);
  assert.ok(publishOrder.includes('clear-tile-images'));
  assert.ok(publishOrder.includes('clear-node-images'));
  assertReceiverIsolation();

  receiverUndo.destroy();
  authorUndo.destroy();
  authorDoc.destroy();
  receiverDoc.destroy();
});

test('iOS component swap rematerializes nested instances through peer undo, redo, and stale reload', () => {
  // Exact iOS 16 UI Kit fixture pair from page 1002:6666:
  // placed ContextualMenu instance 603:6239 swaps between the two SYMBOL
  // siblings in component family 23:1280. Both masters are 254 × 272 and the
  // placed instance remains 244 × 132, so paint/materialization identity must
  // invalidate even though the selected bounds do not change.
  const baseline = structuredClone(iosNodeById.get('603:6239'));
  const lightMaster = iosNodeById.get('23:1300');
  const darkMaster = iosNodeById.get('1101:21200');
  const family = iosNodeById.get('23:1280');
  assert.ok(baseline && lightMaster && darkMaster && family);
  assert.deepEqual(
    [baseline.type, baseline.pageId, baseline.symbolId, baseline.width, baseline.height],
    ['INSTANCE', '1002:6666', lightMaster.id, 244, 132],
  );
  assert.deepEqual(
    [lightMaster.parentId, darkMaster.parentId, lightMaster.width, lightMaster.height, darkMaster.width, darkMaster.height],
    [family.id, family.id, 254, 272, 254, 272],
  );

  const fixtureChildrenById = new Map();
  for (const node of iosManifest.nodes) {
    const parentId = String(node?.parentId || '');
    if (!fixtureChildrenById.has(parentId)) {
      fixtureChildrenById.set(parentId, []);
    }
    fixtureChildrenById.get(parentId).push(node);
  }
  const orderedChildren = (parentId) => (
    (fixtureChildrenById.get(String(parentId)) || [])
      .slice()
      .sort((left, right) => (
        (Number(left.index) || 0) - (Number(right.index) || 0)
      ))
  );
  const familyCandidates = orderedChildren(family.id)
    .filter((node) => node.type === 'SYMBOL');
  assert.deepEqual(
    familyCandidates.map((node) => node.id),
    [lightMaster.id, darkMaster.id],
  );

  const directMasterRows = (instance) => {
    const overrides = new Map(
      (instance.instanceOverrides || [])
        .filter((entry) => entry?.pathKey)
        .map((entry) => [entry.pathKey, entry]),
    );
    return orderedChildren(instance.symbolId).map((source) => ({
      id: source.id,
      name: source.name,
      type: source.type,
      symbolId: source.symbolId || '',
      visible: source.visible !== false && overrides.get(source.id)?.visible !== false,
      virtualLayerId: `layer-virtual:${instance.id}:${source.id}:${source.id}`,
    }));
  };
  const materializedSceneNodes = (instance) => {
    const rows = directMasterRows(instance).filter((row) => row.visible);
    const sceneNodes = [{
      id: `renderable:${instance.pageId}:virtual:${instance.id}:${instance.symbolId}`,
      sourceId: `virtual:${instance.id}:${instance.symbolId}`,
      interactionSourceId: instance.id,
      sourceNode: {
        ...iosNodeById.get(instance.symbolId),
        id: `virtual:${instance.id}:${instance.symbolId}`,
        sourceNodeId: instance.symbolId,
        originInstanceId: instance.id,
      },
      worldBounds: {
        x: instance.x,
        y: instance.y,
        width: instance.width,
        height: instance.height,
      },
    }];
    for (const row of rows) {
      const nestedMaster = iosNodeById.get(row.symbolId);
      const nestedSources = nestedMaster
        ? orderedChildren(nestedMaster.id)
        : [iosNodeById.get(row.id)].filter(Boolean);
      for (const source of nestedSources) {
        const virtualId = `virtual:virtual:${instance.id}:${row.id}:${source.id}`;
        sceneNodes.push({
          id: `renderable:${instance.pageId}:${virtualId}`,
          sourceId: virtualId,
          interactionSourceId: instance.id,
          sourceNode: {
            ...source,
            id: virtualId,
            sourceNodeId: source.id,
            originInstanceId: instance.id,
            parentId: `virtual:${instance.id}:${row.id}`,
          },
          worldBounds: {
            x: instance.x,
            y: instance.y,
            width: instance.width,
            height: instance.height,
          },
        });
      }
    }
    return sceneNodes;
  };

  const authorDoc = new Y.Doc();
  const receiverDoc = new Y.Doc();
  const authorNodes = authorDoc.getMap('nodes');
  const receiverNodes = receiverDoc.getMap('nodes');
  authorDoc.transact(() => {
    writeSharedRecord(authorNodes, baseline.id, baseline, {
      createMap: () => new Y.Map(),
      createText: () => new Y.Text(),
    });
  }, 'baseline');
  connectDocs(authorDoc, receiverDoc);

  const nodeById = new Map(iosNodeById);
  nodeById.set(baseline.id, structuredClone(baseline));
  const initialNodeById = new Map([[baseline.id, structuredClone(baseline)]]);
  const state = {
    pageId: baseline.pageId,
    selectedId: baseline.id,
    selectedLayerTreeId: baseline.id,
    selectedLayerTreeIds: [baseline.id],
    viewport: { scale: 1.5, panX: -910, panY: -1680 },
  };
  const disclosure = createLayersDisclosureHarness(state.pageId, [baseline.parentId, baseline.id]);
  const receiverHistory = {
    entries: [{ label: 'receiver baseline' }],
    index: 0,
  };
  const instancesByMasterId = new Map([[lightMaster.id, [baseline.id]]]);
  let receiverPersistenceWrites = 0;
  let receiverOutboxWrites = 0;
  const publishOrder = [];
  const surfaces = [];
  const caches = {
    clearDeferred: () => publishOrder.push('clear-derived'),
    clearTileImages: () => publishOrder.push('clear-tile-images'),
    clearNodeImages: () => publishOrder.push('clear-node-images'),
    depth: new Map([[baseline.id, 3]]),
    order: new Map([[baseline.id, ['stale']]]),
    override: new Map([[baseline.id, ['stale']]]),
    instance: new Map([[baseline.id, { stale: true }]]),
    vectorShape: new Map([[baseline.id, 'stale']]),
    symbolDefaults: new Map([[lightMaster.id, { stale: true }]]),
    symbolText: new Map([[lightMaster.id, { stale: true }]]),
    layerTree: new Map([[baseline.pageId, { stale: true }]]),
  };
  const spatial = actualDocumentTileSpatialIndex();
  const tileRect = { x: 768, y: 1536, width: 512, height: 512 };
  spatial.rebuildDocumentTileSpatialIndex(
    baseline.pageId,
    materializedSceneNodes(nodeById.get(baseline.id)),
  );
  assert.equal(spatial.documentTileEffectiveRev(tileRect), 0);

  const captureSurface = () => {
    const selected = nodeById.get(state.selectedId);
    const master = nodeById.get(selected.symbolId);
    const rows = directMasterRows(selected);
    const sceneNodes = materializedSceneNodes(selected);
    spatial.rebuildDocumentTileSpatialIndex(selected.pageId, sceneNodes);
    return {
      canvas: {
        bounds: [selected.x, selected.y, selected.width, selected.height],
        materializedMasterId: master.id,
        visibleBranchIds: rows.filter((row) => row.visible).map((row) => row.id),
        nestedSourceIds: sceneNodes
          .slice(1)
          .map((sceneNode) => sceneNode.sourceNode.sourceNodeId),
        tileRevision: spatial.documentTileEffectiveRev(tileRect),
      },
      layers: {
        selectedRowId: state.selectedLayerTreeId,
        instanceRow: {
          id: selected.id,
          name: selected.name,
          type: selected.type,
        },
        directRows: rows,
        expanded: disclosure.snapshot(),
      },
      inspector: {
        selectedId: selected.id,
        familyId: family.id,
        familyName: family.name,
        activeSymbolId: selected.symbolId,
        activeVariantName: master.name,
        chooserCandidates: familyCandidates.map((candidate) => ({
          id: candidate.id,
          name: candidate.name,
          active: candidate.id === selected.symbolId,
        })),
      },
      selection: {
        selectedId: state.selectedId,
        selectedLayerTreeId: state.selectedLayerTreeId,
        selectedLayerTreeIds: state.selectedLayerTreeIds.slice(),
      },
      camera: { ...state.viewport },
      url: `#page=${state.pageId}&selection=${state.selectedId}`,
      status: canvasSelectionAccessibilitySemantics({
        targetKind: 'doc',
        selectionEntries: [{ owner: 'document', sourceId: state.selectedId }],
        zoomPercent: Math.round(state.viewport.scale * 100),
      }).statusMessage,
    };
  };

  const harness = injectedRealtimeNodeObserver({
    nodeById,
    initialNodeById,
    rt: { nodes: receiverNodes },
    caches,
    applyNodeStyleRefs: (node) => node,
    commitNodeRecord(nodeId, nextNode, applyingRealtimeUpdate) {
      assert.equal(applyingRealtimeUpdate, true);
      if (!applyingRealtimeUpdate) {
        receiverHistory.entries.push({ label: 'instance swap' });
        receiverPersistenceWrites += 1;
      }
      if (nextNode) {
        nodeById.set(nodeId, nextNode);
      } else {
        nodeById.delete(nodeId);
      }
      publishOrder.push('sync-node');
      return true;
    },
    rebuildRealtimeNodeCollections() {
      instancesByMasterId.clear();
      const selected = nodeById.get(baseline.id);
      if (selected?.symbolId) {
        instancesByMasterId.set(selected.symbolId, [selected.id]);
      }
      publishOrder.push('rebuild-collections');
    },
    reconcileSelectionAfterRealtimeNodeStructure() {
      assert.equal(nodeById.has(state.selectedId), true);
      assert.equal(state.selectedLayerTreeId, state.selectedId);
      publishOrder.push('reconcile-selection');
      return false;
    },
    renderSidebarPanel() {
      publishOrder.push('layers');
      surfaces.push({ surface: 'layers', snapshot: captureSurface() });
    },
    renderCanvas(forceFit, options) {
      publishOrder.push('canvas-inspector-status');
      surfaces.push({
        surface: 'canvas-inspector-status',
        forceFit,
        options,
        snapshot: captureSurface(),
      });
    },
  });
  const authorUndo = new Y.UndoManager([authorNodes], {
    trackedOrigins: new Set(['viewer-node']),
    captureTimeout: 0,
  });
  const receiverUndo = new Y.UndoManager([receiverNodes], {
    trackedOrigins: new Set(['viewer-node']),
    captureTimeout: 0,
  });
  receiverDoc.on('updateV2', (_update, origin) => {
    if (origin === 'viewer-node') {
      receiverOutboxWrites += 1;
    }
  });

  const assertReceiverIsolation = () => {
    assert.equal(receiverPersistenceWrites, 0);
    assert.equal(receiverOutboxWrites, 0);
    assert.deepEqual(receiverHistory, {
      entries: [{ label: 'receiver baseline' }],
      index: 0,
    });
    assert.equal(receiverUndo.undoStack.length, 0);
    assert.equal(receiverUndo.redoStack.length, 0);
    Object.values(caches)
      .filter((value) => value instanceof Map)
      .forEach((cache) => assert.equal(cache.size, 0));
  };
  const assertPublication = ({
    symbolId,
    visibleBranchCount,
    representativeNestedSourceId,
    previousTileRevision,
  }) => {
    assert.deepEqual(publishOrder, [
      'sync-node',
      'rebuild-collections',
      'reconcile-selection',
      'clear-derived',
      'layers',
      'canvas-inspector-status',
    ]);
    assert.equal(surfaces.length, 2);
    assert.deepEqual(surfaces[0].snapshot, surfaces[1].snapshot);
    assert.equal(surfaces[1].forceFit, false);
    assert.deepEqual(surfaces[1].options, {
      preserveCurrentCanvasOnPendingRaster: true,
    });
    const snapshot = surfaces[0].snapshot;
    assert.deepEqual(snapshot.canvas.bounds, [1020.5, 1806, 244, 132]);
    assert.equal(snapshot.canvas.materializedMasterId, symbolId);
    assert.equal(snapshot.canvas.visibleBranchIds.length, visibleBranchCount);
    assert.ok(snapshot.canvas.nestedSourceIds.includes(representativeNestedSourceId));
    assert.ok(
      snapshot.canvas.tileRevision > previousTileRevision,
      'same-bounds component swaps must invalidate the materialized instance tile',
    );
    assert.equal(snapshot.layers.selectedRowId, baseline.id);
    assert.deepEqual(snapshot.layers.instanceRow, {
      id: baseline.id,
      name: 'ContextualMenu',
      type: 'INSTANCE',
    });
    assert.equal(snapshot.layers.directRows.length, 6);
    assert.equal(snapshot.inspector.activeSymbolId, symbolId);
    assert.equal(snapshot.inspector.familyId, family.id);
    assert.equal(snapshot.inspector.familyName, 'ContextualMenu');
    assert.deepEqual(
      snapshot.inspector.chooserCandidates.map((candidate) => candidate.id),
      [lightMaster.id, darkMaster.id],
    );
    assert.deepEqual(
      snapshot.inspector.chooserCandidates.filter((candidate) => candidate.active).map((candidate) => candidate.id),
      [symbolId],
    );
    assert.deepEqual(snapshot.selection, {
      selectedId: baseline.id,
      selectedLayerTreeId: baseline.id,
      selectedLayerTreeIds: [baseline.id],
    });
    assert.deepEqual(snapshot.camera, {
      scale: 1.5,
      panX: -910,
      panY: -1680,
    });
    assert.equal(snapshot.url, '#page=1002:6666&selection=603:6239');
    assert.equal(snapshot.status, '1 item selected. Zoom 150%.');
    assert.deepEqual(instancesByMasterId, new Map([[symbolId, [baseline.id]]]));
    assertReceiverIsolation();
  };
  const clearForInbound = (label) => {
    publishOrder.length = 0;
    surfaces.length = 0;
    Object.values(caches)
      .filter((value) => value instanceof Map)
      .forEach((cache) => cache.set(`stale-${label}`, true));
  };
  const writeAuthorSymbol = (symbolId) => {
    const current = sharedRecordToPlain(authorNodes.get(baseline.id));
    authorDoc.transact(() => {
      writeSharedRecord(authorNodes, baseline.id, {
        ...current,
        symbolId,
      }, {
        createMap: () => new Y.Map(),
        createText: () => new Y.Text(),
      });
    }, 'viewer-node');
    authorUndo.stopCapturing();
  };
  const deliverAuthorDelta = (receiverVector) => {
    Y.applyUpdateV2(
      receiverDoc,
      Y.encodeStateAsUpdateV2(authorDoc, receiverVector),
      'remote-peer',
    );
  };
  const applyAuthorSwap = (symbolId, expected) => {
    const previousTileRevision = spatial.documentTileEffectiveRev(tileRect);
    const receiverVector = Y.encodeStateVector(receiverDoc);
    clearForInbound(`swap-${symbolId}`);
    writeAuthorSymbol(symbolId);
    deliverAuthorDelta(receiverVector);
    assertPublication({
      symbolId,
      previousTileRevision,
      ...expected,
    });
  };
  const applyAuthorHistory = (method, symbolId, expected) => {
    const previousTileRevision = spatial.documentTileEffectiveRev(tileRect);
    const receiverVector = Y.encodeStateVector(receiverDoc);
    clearForInbound(method);
    authorUndo[method]();
    deliverAuthorDelta(receiverVector);
    assertPublication({
      symbolId,
      previousTileRevision,
      ...expected,
    });
  };
  const lightExpected = {
    visibleBranchCount: 3,
    representativeNestedSourceId: '1101:14559',
  };
  const darkExpected = {
    visibleBranchCount: 6,
    representativeNestedSourceId: '1101:21260',
  };

  applyAuthorSwap(darkMaster.id, darkExpected);
  applyAuthorHistory('undo', lightMaster.id, lightExpected);
  applyAuthorHistory('redo', darkMaster.id, darkExpected);

  // Reload-shaped recovery: local persisted state is stale on the light
  // variant while the authoritative peer record remains the dark variant.
  nodeById.set(baseline.id, structuredClone(baseline));
  instancesByMasterId.clear();
  instancesByMasterId.set(lightMaster.id, [baseline.id]);
  clearForInbound('stale-reload');
  harness.applyRealtimeNodeSnapshot(receiverNodes);
  const recoveredSnapshot = captureSurface();
  assert.equal(nodeById.get(baseline.id).symbolId, darkMaster.id);
  assert.equal(recoveredSnapshot.canvas.materializedMasterId, darkMaster.id);
  assert.equal(recoveredSnapshot.canvas.visibleBranchIds.length, 6);
  assert.ok(recoveredSnapshot.canvas.nestedSourceIds.includes('1101:21260'));
  assert.deepEqual(instancesByMasterId, new Map([[darkMaster.id, [baseline.id]]]));
  assert.ok(publishOrder.includes('clear-tile-images'));
  assert.ok(publishOrder.includes('clear-node-images'));
  assert.deepEqual({
    selection: [
      state.selectedId,
      state.selectedLayerTreeId,
      state.selectedLayerTreeIds,
    ],
    camera: state.viewport,
    url: recoveredSnapshot.url,
    status: recoveredSnapshot.status,
  }, {
    selection: [baseline.id, baseline.id, [baseline.id]],
    camera: { scale: 1.5, panX: -910, panY: -1680 },
    url: '#page=1002:6666&selection=603:6239',
    status: '1 item selected. Zoom 150%.',
  });
  assertReceiverIsolation();

  assert.equal(authorUndo.undoStack.length, 1);
  assert.equal(authorUndo.redoStack.length, 0);
  receiverUndo.destroy();
  authorUndo.destroy();
  authorDoc.destroy();
  receiverDoc.destroy();
});

test('iOS Spectrum gradient converges through peer stop lifecycle, transform, history, and reload', () => {
  const baseline = structuredClone(iosNodeById.get('105:3016'));
  assert.ok(baseline);
  assert.deepEqual(
    [baseline.name, baseline.type, baseline.pageId, baseline.x, baseline.y, baseline.width, baseline.height],
    ['Spectrum', 'FRAME', '5:54', 26297, 1386, 361, 286],
  );
  assert.equal(baseline.fills.length, 1);
  assert.equal(baseline.fills[0].type, 'GRADIENT_LINEAR');
  assert.deepEqual(
    baseline.fills[0].stops.map((stop) => stop.position),
    [0, 0.19, 0.37, 0.51, 0.69, 0.84, 1],
  );
  assert.deepEqual(baseline.fills[0].transform, {
    m00: 0,
    m01: 1,
    m02: 0,
    m10: -1,
    m11: 0,
    m12: 1.001458,
  });

  const authorDoc = new Y.Doc();
  const receiverDoc = new Y.Doc();
  const authorNodes = authorDoc.getMap('nodes');
  const receiverNodes = receiverDoc.getMap('nodes');
  authorDoc.transact(() => {
    writeSharedRecord(authorNodes, baseline.id, baseline, {
      createMap: () => new Y.Map(),
      createText: () => new Y.Text(),
    });
  }, 'baseline');
  connectDocs(authorDoc, receiverDoc);

  const nodeById = new Map([[baseline.id, structuredClone(baseline)]]);
  const initialNodeById = new Map([[baseline.id, structuredClone(baseline)]]);
  const state = {
    pageId: baseline.pageId,
    selectedId: baseline.id,
    selectedLayerTreeId: baseline.id,
    selectedLayerTreeIds: [baseline.id],
    activeColorEditor: {
      nodeId: baseline.id,
      collection: 'fills',
      index: '0',
    },
    colorPickerActiveGradientStop: 6,
    colorPickerGradientStopColorOpen: 6,
    viewport: { scale: 1.25, panX: -26180, panY: -1290 },
  };
  const receiverHistory = {
    entries: [{ label: 'receiver baseline' }],
    index: 0,
  };
  let receiverPersistenceWrites = 0;
  let receiverOutboxWrites = 0;
  const publishOrder = [];
  const surfaces = [];
  const caches = {
    clearDeferred: () => publishOrder.push('clear-derived'),
    clearTileImages: () => publishOrder.push('clear-tile-images'),
    clearNodeImages: () => publishOrder.push('clear-node-images'),
    depth: new Map([[baseline.id, 2]]),
    order: new Map([[baseline.id, ['stale']]]),
    override: new Map([[baseline.id, ['stale']]]),
    instance: new Map([[baseline.id, { stale: true }]]),
    vectorShape: new Map([[baseline.id, 'stale']]),
    symbolDefaults: new Map([['stale', true]]),
    symbolText: new Map([['stale', true]]),
    layerTree: new Map([[baseline.pageId, { stale: true }]]),
  };
  const spatial = actualDocumentTileSpatialIndex();
  const tileRect = { x: 26112, y: 1280, width: 512, height: 512 };
  const gradientStops = (paint) => {
    const stops = Array.isArray(paint?.gradientStops) && paint.gradientStops.length
      ? paint.gradientStops
      : Array.isArray(paint?.stops)
        ? paint.stops
        : [];
    return stops.map((stop) => ({ ...stop }));
  };
  const sceneNodes = () => {
    const node = nodeById.get(baseline.id);
    return [{
      id: `renderable:${node.pageId}:${node.id}`,
      sourceId: node.id,
      interactionSourceId: node.id,
      sourceNode: node,
      worldBounds: {
        x: node.x,
        y: node.y,
        width: node.width,
        height: node.height,
      },
    }];
  };
  spatial.rebuildDocumentTileSpatialIndex(baseline.pageId, sceneNodes());
  assert.equal(spatial.documentTileEffectiveRev(tileRect), 0);

  const captureSurface = () => {
    const node = nodeById.get(baseline.id);
    const paint = node.fills[0];
    const stops = gradientStops(paint);
    const activeStopIndex = Math.max(
      0,
      Math.min(Number(state.colorPickerActiveGradientStop) || 0, Math.max(stops.length - 1, 0)),
    );
    const projection = linearGradientProjectionAttrs(paint);
    spatial.rebuildDocumentTileSpatialIndex(node.pageId, sceneNodes());
    return {
      canvas: {
        bounds: [node.x, node.y, node.width, node.height],
        stops,
        projection,
        tileRevision: spatial.documentTileEffectiveRev(tileRect),
      },
      inspector: {
        selectedId: node.id,
        collection: state.activeColorEditor.collection,
        paintIndex: Number.parseInt(state.activeColorEditor.index, 10),
        stopCount: stops.length,
        rawActiveStopIndex: state.colorPickerActiveGradientStop,
        activeStopIndex,
        activeStop: stops[activeStopIndex] || null,
        openStopIndex: state.colorPickerGradientStopColorOpen,
      },
      layers: {
        selectedRowId: state.selectedLayerTreeId,
        row: {
          id: node.id,
          name: node.name,
          type: node.type,
          parentId: node.parentId,
          parentPosition: node.parentPosition,
        },
      },
      selection: {
        selectedId: state.selectedId,
        selectedLayerTreeId: state.selectedLayerTreeId,
        selectedLayerTreeIds: state.selectedLayerTreeIds.slice(),
      },
      camera: { ...state.viewport },
      url: `#page=${state.pageId}&selection=${state.selectedId}`,
      status: canvasSelectionAccessibilitySemantics({
        targetKind: 'doc',
        selectionEntries: [{ owner: 'document', sourceId: state.selectedId }],
        zoomPercent: Math.round(state.viewport.scale * 100),
      }).statusMessage,
    };
  };

  const harness = injectedRealtimeNodeObserver({
    nodeById,
    initialNodeById,
    rt: { nodes: receiverNodes },
    caches,
    applyNodeStyleRefs: (node) => node,
    reconcileActiveGradientEditorAfterRealtimeNode: actualRealtimeGradientEditorReconciler(state),
    commitNodeRecord(nodeId, nextNode, applyingRealtimeUpdate) {
      assert.equal(applyingRealtimeUpdate, true);
      if (!applyingRealtimeUpdate) {
        receiverHistory.entries.push({ label: 'gradient' });
        receiverPersistenceWrites += 1;
      }
      nodeById.set(nodeId, nextNode);
      publishOrder.push('sync-node');
      return true;
    },
    renderSidebarPanel() {
      publishOrder.push('layers');
      surfaces.push({ surface: 'layers', snapshot: captureSurface() });
    },
    renderCanvas(forceFit, options) {
      publishOrder.push('canvas-inspector-status');
      surfaces.push({
        surface: 'canvas-inspector-status',
        forceFit,
        options,
        snapshot: captureSurface(),
      });
    },
  });
  const authorUndo = new Y.UndoManager([authorNodes], {
    trackedOrigins: new Set(['viewer-node']),
    captureTimeout: 0,
  });
  const receiverUndo = new Y.UndoManager([receiverNodes], {
    trackedOrigins: new Set(['viewer-node']),
    captureTimeout: 0,
  });
  receiverDoc.on('updateV2', (_update, origin) => {
    if (origin === 'viewer-node') {
      receiverOutboxWrites += 1;
    }
  });

  const assertReceiverIsolation = () => {
    assert.equal(receiverPersistenceWrites, 0);
    assert.equal(receiverOutboxWrites, 0);
    assert.deepEqual(receiverHistory, {
      entries: [{ label: 'receiver baseline' }],
      index: 0,
    });
    assert.equal(receiverUndo.undoStack.length, 0);
    assert.equal(receiverUndo.redoStack.length, 0);
    Object.values(caches)
      .filter((value) => value instanceof Map)
      .forEach((cache) => assert.equal(cache.size, 0));
  };
  const assertPublication = ({
    expectedStops,
    expectedTransform,
    expectedRawActiveStopIndex,
    expectedOpenStopIndex,
    previousTileRevision,
  }) => {
    assert.deepEqual(publishOrder, [
      'sync-node',
      'clear-derived',
      'layers',
      'canvas-inspector-status',
    ]);
    assert.equal(surfaces.length, 2);
    assert.deepEqual(surfaces[0].snapshot, surfaces[1].snapshot);
    assert.equal(surfaces[1].forceFit, false);
    assert.deepEqual(surfaces[1].options, {
      preserveCurrentCanvasOnPendingRaster: true,
    });
    const snapshot = surfaces[0].snapshot;
    assert.deepEqual(snapshot.canvas.bounds, [26297, 1386, 361, 286]);
    assert.deepEqual(snapshot.canvas.stops, expectedStops);
    assert.deepEqual(
      snapshot.canvas.projection,
      linearGradientProjectionAttrs({ transform: expectedTransform }),
    );
    assert.ok(
      snapshot.canvas.tileRevision > previousTileRevision,
      'same-bounds gradient stop and transform changes must invalidate the document tile',
    );
    assert.deepEqual(snapshot.layers, {
      selectedRowId: baseline.id,
      row: {
        id: baseline.id,
        name: 'Spectrum',
        type: 'FRAME',
        parentId: '105:3015',
        parentPosition: '"',
      },
    });
    assert.equal(snapshot.inspector.selectedId, baseline.id);
    assert.equal(snapshot.inspector.collection, 'fills');
    assert.equal(snapshot.inspector.paintIndex, 0);
    assert.equal(snapshot.inspector.stopCount, expectedStops.length);
    assert.equal(snapshot.inspector.rawActiveStopIndex, expectedRawActiveStopIndex);
    assert.equal(
      snapshot.inspector.activeStopIndex,
      Math.min(expectedRawActiveStopIndex, expectedStops.length - 1),
    );
    assert.deepEqual(
      snapshot.inspector.activeStop,
      expectedStops[Math.min(expectedRawActiveStopIndex, expectedStops.length - 1)],
    );
    assert.equal(snapshot.inspector.openStopIndex, expectedOpenStopIndex);
    assert.deepEqual(snapshot.selection, {
      selectedId: baseline.id,
      selectedLayerTreeId: baseline.id,
      selectedLayerTreeIds: [baseline.id],
    });
    assert.deepEqual(snapshot.camera, {
      scale: 1.25,
      panX: -26180,
      panY: -1290,
    });
    assert.equal(snapshot.url, '#page=5:54&selection=105:3016');
    assert.equal(snapshot.status, '1 item selected. Zoom 125%.');
    assertReceiverIsolation();
  };
  const clearForInbound = (label) => {
    publishOrder.length = 0;
    surfaces.length = 0;
    Object.values(caches)
      .filter((value) => value instanceof Map)
      .forEach((cache) => cache.set(`stale-${label}`, true));
  };
  const writeAuthorNode = (mutator) => {
    const current = sharedRecordToPlain(authorNodes.get(baseline.id));
    const next = mutator(structuredClone(current));
    authorDoc.transact(() => {
      writeSharedRecord(authorNodes, baseline.id, next, {
        createMap: () => new Y.Map(),
        createText: () => new Y.Text(),
      });
    }, 'viewer-node');
    authorUndo.stopCapturing();
    return next;
  };
  const deliverAuthorDelta = (receiverVector) => {
    Y.applyUpdateV2(
      receiverDoc,
      Y.encodeStateAsUpdateV2(authorDoc, receiverVector),
      'remote-peer',
    );
  };
  const applyAuthorMutation = (label, mutator, expected) => {
    const previousTileRevision = spatial.documentTileEffectiveRev(tileRect);
    const receiverVector = Y.encodeStateVector(receiverDoc);
    clearForInbound(label);
    const next = writeAuthorNode(mutator);
    deliverAuthorDelta(receiverVector);
    assertPublication({
      expectedStops: gradientStops(next.fills[0]),
      expectedTransform: next.fills[0].transform,
      previousTileRevision,
      ...expected,
    });
    return next;
  };
  const applyAuthorHistory = (method, expectedNode, expected) => {
    const previousTileRevision = spatial.documentTileEffectiveRev(tileRect);
    const receiverVector = Y.encodeStateVector(receiverDoc);
    clearForInbound(method);
    authorUndo[method]();
    deliverAuthorDelta(receiverVector);
    assertPublication({
      expectedStops: gradientStops(expectedNode.fills[0]),
      expectedTransform: expectedNode.fills[0].transform,
      previousTileRevision,
      ...expected,
    });
  };
  const withStops = (node, stops) => {
    const nextStops = stops
      .map((stop) => ({ ...stop }))
      .sort((left, right) => left.position - right.position);
    node.fills[0] = {
      ...node.fills[0],
      stops: nextStops,
      gradientStops: nextStops,
    };
    return node;
  };

  const added = applyAuthorMutation('add-stop', (node) => withStops(node, [
    ...gradientStops(node.fills[0]),
    { position: 0.6, color: 'rgba(20, 40, 60, 0.8)' },
  ]), {
    expectedRawActiveStopIndex: 6,
    expectedOpenStopIndex: 6,
  });
  const recolored = applyAuthorMutation('edit-stop-color', (node) => {
    const stops = gradientStops(node.fills[0]);
    const index = stops.findIndex((stop) => stop.position === 0.6);
    stops[index] = { ...stops[index], color: 'rgba(10, 120, 240, 0.75)' };
    return withStops(node, stops);
  }, {
    expectedRawActiveStopIndex: 6,
    expectedOpenStopIndex: 6,
  });
  const reordered = applyAuthorMutation('position-and-reorder-stop', (node) => {
    const stops = gradientStops(node.fills[0]);
    const index = stops.findIndex((stop) => stop.color === 'rgba(10, 120, 240, 0.75)');
    stops[index] = { ...stops[index], position: 0.9 };
    return withStops(node, stops);
  }, {
    expectedRawActiveStopIndex: 6,
    expectedOpenStopIndex: 6,
  });

  // The receiver has its last stop selected while the author deletes that
  // exact terminal stop. Realtime must leave one valid selected stop instead
  // of retaining an out-of-range state that the next DOM sync would clear.
  state.colorPickerActiveGradientStop = 7;
  state.colorPickerGradientStopColorOpen = 7;
  const removed = applyAuthorMutation('remove-selected-terminal-stop', (node) => {
    const stops = gradientStops(node.fills[0]);
    stops.splice(stops.length - 1, 1);
    return withStops(node, stops);
  }, {
    expectedRawActiveStopIndex: 6,
    expectedOpenStopIndex: null,
  });

  const transformed = applyAuthorMutation('transform-gradient', (node) => {
    node.fills[0] = {
      ...node.fills[0],
      transform: {
        m00: 0.8,
        m01: 0.2,
        m02: -0.05,
        m10: -0.2,
        m11: 0.8,
        m12: 0.15,
      },
    };
    return node;
  }, {
    expectedRawActiveStopIndex: 6,
    expectedOpenStopIndex: null,
  });
  applyAuthorHistory('undo', removed, {
    expectedRawActiveStopIndex: 6,
    expectedOpenStopIndex: null,
  });
  applyAuthorHistory('redo', transformed, {
    expectedRawActiveStopIndex: 6,
    expectedOpenStopIndex: null,
  });

  nodeById.set(baseline.id, structuredClone(baseline));
  state.colorPickerActiveGradientStop = 7;
  state.colorPickerGradientStopColorOpen = 7;
  clearForInbound('stale-reload');
  harness.applyRealtimeNodeSnapshot(receiverNodes);
  const recoveredSnapshot = captureSurface();
  assert.deepEqual(
    recoveredSnapshot.canvas.stops,
    gradientStops(transformed.fills[0]),
  );
  assert.deepEqual(
    recoveredSnapshot.canvas.projection,
    linearGradientProjectionAttrs(transformed.fills[0]),
  );
  assert.equal(recoveredSnapshot.inspector.rawActiveStopIndex, 6);
  assert.equal(recoveredSnapshot.inspector.openStopIndex, null);
  assert.ok(publishOrder.includes('clear-tile-images'));
  assert.ok(publishOrder.includes('clear-node-images'));
  assertReceiverIsolation();

  assert.equal(authorUndo.undoStack.length, 5);
  assert.equal(authorUndo.redoStack.length, 0);
  assert.deepEqual(
    [added.fills[0].gradientStops.length, recolored.fills[0].gradientStops[4].color, reordered.fills[0].gradientStops[6].position],
    [8, 'rgba(10, 120, 240, 0.75)', 0.9],
  );
  receiverUndo.destroy();
  authorUndo.destroy();
  authorDoc.destroy();
  receiverDoc.destroy();
});

test('iOS Notification component properties rematerialize text and visibility through peer history and reload', () => {
  // Exact positive fixture on 🧱 Components. The selected INSTANCE stays
  // 370 × 66 while its text and Boolean component-property assignments alter
  // the materialized master branch at unchanged host bounds.
  const baseline = structuredClone(iosNodeById.get('121:193'));
  const master = iosNodeById.get('1259:11286');
  const componentSet = iosNodeById.get('34:470');
  assert.ok(baseline && master && componentSet);
  assert.deepEqual(
    [
      baseline.name,
      baseline.type,
      baseline.pageId,
      baseline.symbolId,
      baseline.parentId,
      baseline.x,
      baseline.y,
      baseline.width,
      baseline.height,
    ],
    ['Notification', 'INSTANCE', '5:54', '1259:11286', '35:6310', 28602, 2523, 370, 66],
  );
  assert.deepEqual(
    baseline.componentPropAssignments.map((entry) => [
      entry.defId,
      entry.value.type,
      entry.value.text ?? entry.value.boolValue,
    ]),
    [
      ['1259:0', 'TEXT_DATA', 'Notification Title'],
      ['1259:4', 'BOOLEAN', false],
      ['1259:5', 'BOOLEAN', false],
    ],
  );

  const fixtureChildrenById = new Map();
  const componentPropDefById = new Map();
  for (const node of iosManifest.nodes) {
    const parentId = String(node?.parentId || '');
    if (!fixtureChildrenById.has(parentId)) {
      fixtureChildrenById.set(parentId, []);
    }
    fixtureChildrenById.get(parentId).push(node);
    for (const definition of node.componentPropDefs || []) {
      if (definition?.id) {
        componentPropDefById.set(definition.id, definition);
      }
    }
  }
  for (const children of fixtureChildrenById.values()) {
    children.sort((left, right) => (
      (Number(left.index) || 0) - (Number(right.index) || 0)
    ));
  }
  const componentHelpers = createComponentPropertyHelpers({
    componentPropCanonicalCache: new Map(),
    componentPropDefById,
  });
  const applyComponentPropRefs = actualComponentPropRefsApplier(componentHelpers);
  assert.deepEqual(
    [
      componentHelpers.canonicalComponentPropId('1259:0'),
      componentHelpers.canonicalComponentPropId('1259:4'),
      componentHelpers.canonicalComponentPropId('1259:5'),
    ],
    ['1067:49', '1259:7', '1259:6'],
  );

  const componentState = (instance) => {
    let next = componentHelpers.mergeComponentPropEntries(
      new Map(),
      componentSet.componentPropDefs,
      'defaultValue',
      'id',
    );
    next = componentHelpers.mergeComponentPropEntries(
      next,
      master.componentPropDefs,
      'defaultValue',
      'id',
    );
    return componentHelpers.mergeComponentPropEntries(
      next,
      instance.componentPropAssignments,
    );
  };
  const displaySource = (source, componentProps) => (
    applyComponentPropRefs(structuredClone(source), source, componentProps)
  );
  const sourceWorldBounds = (source) => {
    const scaleX = baseline.width / master.width;
    const scaleY = baseline.height / master.height;
    return {
      x: baseline.x + ((source.x - master.x) * scaleX),
      y: baseline.y + ((source.y - master.y) * scaleY),
      width: source.width * scaleX,
      height: source.height * scaleY,
    };
  };
  const materializedSceneNodes = (instance) => {
    const componentProps = componentState(instance);
    const result = [];
    const walk = (source, parentVirtualId = '') => {
      const display = displaySource(source, componentProps);
      if (display.visible === false) {
        return;
      }
      const virtualId = `virtual:${instance.id}:${source.id}`;
      result.push({
        id: `renderable:${instance.pageId}:${virtualId}`,
        sourceId: virtualId,
        interactionSourceId: instance.id,
        sourceNode: {
          ...display,
          id: virtualId,
          sourceNodeId: source.id,
          originInstanceId: instance.id,
          parentId: parentVirtualId || instance.parentId,
        },
        worldBounds: sourceWorldBounds(source),
      });
      for (const child of fixtureChildrenById.get(source.id) || []) {
        walk(child, virtualId);
      }
    };
    walk(master);
    return result;
  };
  const layerRows = (instance) => {
    const componentProps = componentState(instance);
    const rows = [];
    const walk = (source, parentSourceId = '') => {
      const display = displaySource(source, componentProps);
      rows.push({
        id: source.id,
        name: source.name,
        type: source.type,
        parentSourceId,
        visible: display.visible !== false,
        text: String(display.text ?? display.characters ?? ''),
      });
      for (const child of fixtureChildrenById.get(source.id) || []) {
        walk(child, source.id);
      }
    };
    for (const child of fixtureChildrenById.get(master.id) || []) {
      walk(child);
    }
    return rows;
  };
  const componentValue = (instance, propertyId) => (
    componentState(instance).get(propertyId) || null
  );

  const authorDoc = new Y.Doc();
  const receiverDoc = new Y.Doc();
  const authorNodes = authorDoc.getMap('nodes');
  const receiverNodes = receiverDoc.getMap('nodes');
  authorDoc.transact(() => {
    writeSharedRecord(authorNodes, baseline.id, baseline, {
      createMap: () => new Y.Map(),
      createText: () => new Y.Text(),
    });
  }, 'baseline');
  connectDocs(authorDoc, receiverDoc);

  const nodeById = new Map(iosNodeById);
  nodeById.set(baseline.id, structuredClone(baseline));
  const initialNodeById = new Map([[baseline.id, structuredClone(baseline)]]);
  const state = {
    pageId: baseline.pageId,
    selectedId: baseline.id,
    selectedLayerTreeId: baseline.id,
    selectedLayerTreeIds: [baseline.id],
    viewport: { scale: 1.4, panX: -28490, panY: -2420 },
  };
  const disclosure = createLayersDisclosureHarness(state.pageId, [baseline.parentId, baseline.id]);
  const receiverHistory = {
    entries: [{ label: 'receiver baseline' }],
    index: 0,
  };
  let receiverPersistenceWrites = 0;
  let receiverOutboxWrites = 0;
  const publishOrder = [];
  const surfaces = [];
  const caches = {
    clearDeferred: () => publishOrder.push('clear-derived'),
    clearTileImages: () => publishOrder.push('clear-tile-images'),
    clearNodeImages: () => publishOrder.push('clear-node-images'),
    depth: new Map([[baseline.id, 3]]),
    order: new Map([[baseline.id, ['stale']]]),
    override: new Map([[baseline.id, ['stale']]]),
    instance: new Map([[baseline.id, { stale: true }]]),
    vectorShape: new Map([[baseline.id, 'stale']]),
    symbolDefaults: new Map([[master.id, { stale: true }]]),
    symbolText: new Map([[master.id, { stale: true }]]),
    layerTree: new Map([[baseline.pageId, { stale: true }]]),
  };
  const spatial = actualDocumentTileSpatialIndex();
  const tileRect = { x: 28160, y: 2304, width: 512, height: 512 };
  spatial.rebuildDocumentTileSpatialIndex(
    baseline.pageId,
    materializedSceneNodes(nodeById.get(baseline.id)),
  );
  assert.equal(spatial.documentTileEffectiveRev(tileRect), 0);

  const captureSurface = () => {
    const selected = nodeById.get(state.selectedId);
    const sceneNodes = materializedSceneNodes(selected);
    const rows = layerRows(selected);
    const bySourceId = new Map(rows.map((row) => [row.id, row]));
    const title = componentValue(selected, '1067:49');
    const timeSensitive = componentValue(selected, '1259:7');
    const secondaryTitle = componentValue(selected, '1259:6');
    spatial.rebuildDocumentTileSpatialIndex(selected.pageId, sceneNodes);
    return {
      canvas: {
        bounds: [selected.x, selected.y, selected.width, selected.height],
        visibleSourceIds: sceneNodes.map((sceneNode) => sceneNode.sourceNode.sourceNodeId),
        titleText: sceneNodes.find((sceneNode) => sceneNode.sourceNode.sourceNodeId === '1259:11294')
          ?.sourceNode.text,
        tileRevision: spatial.documentTileEffectiveRev(tileRect),
      },
      inspector: {
        selectedId: selected.id,
        properties: {
          title: {
            id: '1067:49',
            name: componentPropDefById.get('1067:49').name,
            value: componentHelpers.componentPropValueText(title),
          },
          timeSensitive: {
            id: '1259:7',
            name: componentPropDefById.get('1259:7').name,
            value: componentHelpers.componentPropValueBoolean(timeSensitive),
          },
          secondaryTitle: {
            id: '1259:6',
            name: componentPropDefById.get('1259:6').name,
            value: componentHelpers.componentPropValueBoolean(secondaryTitle),
          },
        },
      },
      layers: {
        selectedRowId: state.selectedLayerTreeId,
        instanceRow: {
          id: selected.id,
          name: selected.name,
          type: selected.type,
        },
        timeSensitiveRow: bySourceId.get('1259:11292'),
        secondaryTitleRow: bySourceId.get('1259:11295'),
        expanded: disclosure.snapshot(),
      },
      selection: {
        selectedId: state.selectedId,
        selectedLayerTreeId: state.selectedLayerTreeId,
        selectedLayerTreeIds: state.selectedLayerTreeIds.slice(),
      },
      camera: { ...state.viewport },
      url: `#page=${state.pageId}&selection=${state.selectedId}`,
      status: canvasSelectionAccessibilitySemantics({
        targetKind: 'doc',
        selectionEntries: [{ owner: 'document', sourceId: state.selectedId }],
        zoomPercent: Math.round(state.viewport.scale * 100),
      }).statusMessage,
    };
  };

  const harness = injectedRealtimeNodeObserver({
    nodeById,
    initialNodeById,
    rt: { nodes: receiverNodes },
    caches,
    applyNodeStyleRefs: (node) => node,
    commitNodeRecord(nodeId, nextNode, applyingRealtimeUpdate) {
      assert.equal(applyingRealtimeUpdate, true);
      if (!applyingRealtimeUpdate) {
        receiverHistory.entries.push({ label: 'component property' });
        receiverPersistenceWrites += 1;
      }
      nodeById.set(nodeId, nextNode);
      publishOrder.push('sync-node');
      return true;
    },
    renderSidebarPanel() {
      publishOrder.push('layers');
      surfaces.push({ surface: 'layers', snapshot: captureSurface() });
    },
    renderCanvas(forceFit, options) {
      publishOrder.push('canvas-inspector-status');
      surfaces.push({
        surface: 'canvas-inspector-status',
        forceFit,
        options,
        snapshot: captureSurface(),
      });
    },
  });
  const authorUndo = new Y.UndoManager([authorNodes], {
    trackedOrigins: new Set(['viewer-node']),
    captureTimeout: 0,
  });
  const receiverUndo = new Y.UndoManager([receiverNodes], {
    trackedOrigins: new Set(['viewer-node']),
    captureTimeout: 0,
  });
  receiverDoc.on('updateV2', (_update, origin) => {
    if (origin === 'viewer-node') {
      receiverOutboxWrites += 1;
    }
  });

  const assertReceiverIsolation = () => {
    assert.equal(receiverPersistenceWrites, 0);
    assert.equal(receiverOutboxWrites, 0);
    assert.deepEqual(receiverHistory, {
      entries: [{ label: 'receiver baseline' }],
      index: 0,
    });
    assert.equal(receiverUndo.undoStack.length, 0);
    assert.equal(receiverUndo.redoStack.length, 0);
    Object.values(caches)
      .filter((value) => value instanceof Map)
      .forEach((cache) => assert.equal(cache.size, 0));
  };
  const assertPublication = ({
    title,
    timeSensitive,
    secondaryTitle,
    previousTileRevision,
  }) => {
    assert.deepEqual(publishOrder, [
      'sync-node',
      'clear-derived',
      'layers',
      'canvas-inspector-status',
    ]);
    assert.equal(surfaces.length, 2);
    assert.deepEqual(surfaces[0].snapshot, surfaces[1].snapshot);
    assert.equal(surfaces[1].forceFit, false);
    assert.deepEqual(surfaces[1].options, {
      preserveCurrentCanvasOnPendingRaster: true,
    });
    const snapshot = surfaces[0].snapshot;
    assert.deepEqual(snapshot.canvas.bounds, [28602, 2523, 370, 66]);
    assert.equal(snapshot.canvas.titleText, title);
    assert.equal(
      snapshot.canvas.visibleSourceIds.includes('1259:11292'),
      timeSensitive,
    );
    assert.equal(
      snapshot.canvas.visibleSourceIds.includes('1259:11295'),
      secondaryTitle,
    );
    assert.equal(
      snapshot.canvas.visibleSourceIds.includes('1259:11296'),
      secondaryTitle,
    );
    assert.ok(
      snapshot.canvas.tileRevision > previousTileRevision,
      'same-bounds component-property paint changes must invalidate the instance tile',
    );
    assert.deepEqual(snapshot.inspector.properties, {
      title: {
        id: '1067:49',
        name: '✏️ Title',
        value: title,
      },
      timeSensitive: {
        id: '1259:7',
        name: 'Time Sensitive',
        value: timeSensitive,
      },
      secondaryTitle: {
        id: '1259:6',
        name: 'Sec. Title',
        value: secondaryTitle,
      },
    });
    assert.deepEqual(snapshot.layers.instanceRow, {
      id: baseline.id,
      name: 'Notification',
      type: 'INSTANCE',
    });
    assert.equal(snapshot.layers.selectedRowId, baseline.id);
    assert.equal(snapshot.layers.timeSensitiveRow.visible, timeSensitive);
    assert.equal(snapshot.layers.secondaryTitleRow.visible, secondaryTitle);
    assert.deepEqual(snapshot.selection, {
      selectedId: baseline.id,
      selectedLayerTreeId: baseline.id,
      selectedLayerTreeIds: [baseline.id],
    });
    assert.deepEqual(snapshot.camera, {
      scale: 1.4,
      panX: -28490,
      panY: -2420,
    });
    assert.equal(snapshot.url, '#page=5:54&selection=121:193');
    assert.equal(snapshot.status, '1 item selected. Zoom 140%.');
    assertReceiverIsolation();
  };
  const clearForInbound = (label) => {
    publishOrder.length = 0;
    surfaces.length = 0;
    Object.values(caches)
      .filter((value) => value instanceof Map)
      .forEach((cache) => cache.set(`stale-${label}`, true));
  };
  const writeAuthorRecord = (nextNode) => {
    authorDoc.transact(() => {
      writeSharedRecord(authorNodes, baseline.id, nextNode, {
        createMap: () => new Y.Map(),
        createText: () => new Y.Text(),
      });
    }, 'viewer-node');
    authorUndo.stopCapturing();
  };
  const deliverAuthorDelta = (receiverVector) => {
    Y.applyUpdateV2(
      receiverDoc,
      Y.encodeStateAsUpdateV2(authorDoc, receiverVector),
      'remote-peer',
    );
  };
  const applyAuthorMutation = (label, propId, value, expected) => {
    const previousTileRevision = spatial.documentTileEffectiveRev(tileRect);
    const receiverVector = Y.encodeStateVector(receiverDoc);
    clearForInbound(label);
    const current = sharedRecordToPlain(authorNodes.get(baseline.id));
    writeAuthorRecord(componentHelpers.upsertComponentPropAssignment(
      current,
      propId,
      value,
    ));
    deliverAuthorDelta(receiverVector);
    assertPublication({ ...expected, previousTileRevision });
  };
  const applyAuthorHistory = (method, expected) => {
    const previousTileRevision = spatial.documentTileEffectiveRev(tileRect);
    const receiverVector = Y.encodeStateVector(receiverDoc);
    clearForInbound(method);
    authorUndo[method]();
    deliverAuthorDelta(receiverVector);
    assertPublication({ ...expected, previousTileRevision });
  };

  applyAuthorMutation('edit-title-property', '1067:49', {
    type: 'TEXT_DATA',
    text: 'Peer notification',
  }, {
    title: 'Peer notification',
    timeSensitive: false,
    secondaryTitle: false,
  });
  applyAuthorMutation('show-secondary-title', '1259:6', {
    type: 'BOOLEAN',
    boolValue: true,
  }, {
    title: 'Peer notification',
    timeSensitive: false,
    secondaryTitle: true,
  });
  applyAuthorMutation('show-time-sensitive', '1259:7', {
    type: 'BOOLEAN',
    boolValue: true,
  }, {
    title: 'Peer notification',
    timeSensitive: true,
    secondaryTitle: true,
  });
  applyAuthorHistory('undo', {
    title: 'Peer notification',
    timeSensitive: false,
    secondaryTitle: true,
  });
  applyAuthorHistory('redo', {
    title: 'Peer notification',
    timeSensitive: true,
    secondaryTitle: true,
  });

  // Reload-shaped recovery begins from the decoded false/false property state
  // and must restore the authoritative peer title and visible descendants.
  nodeById.set(baseline.id, structuredClone(baseline));
  clearForInbound('stale-reload');
  harness.applyRealtimeNodeSnapshot(receiverNodes);
  const recoveredSnapshot = captureSurface();
  assert.equal(recoveredSnapshot.canvas.titleText, 'Peer notification');
  assert.ok(recoveredSnapshot.canvas.visibleSourceIds.includes('1259:11292'));
  assert.ok(recoveredSnapshot.canvas.visibleSourceIds.includes('1259:11295'));
  assert.ok(recoveredSnapshot.canvas.visibleSourceIds.includes('1259:11296'));
  assert.deepEqual(recoveredSnapshot.inspector.properties, {
    title: {
      id: '1067:49',
      name: '✏️ Title',
      value: 'Peer notification',
    },
    timeSensitive: {
      id: '1259:7',
      name: 'Time Sensitive',
      value: true,
    },
    secondaryTitle: {
      id: '1259:6',
      name: 'Sec. Title',
      value: true,
    },
  });
  assert.ok(publishOrder.includes('clear-tile-images'));
  assert.ok(publishOrder.includes('clear-node-images'));
  assert.deepEqual({
    selection: [
      state.selectedId,
      state.selectedLayerTreeId,
      state.selectedLayerTreeIds,
    ],
    camera: state.viewport,
    url: recoveredSnapshot.url,
    status: recoveredSnapshot.status,
  }, {
    selection: [baseline.id, baseline.id, [baseline.id]],
    camera: { scale: 1.4, panX: -28490, panY: -2420 },
    url: '#page=5:54&selection=121:193',
    status: '1 item selected. Zoom 140%.',
  });
  assertReceiverIsolation();

  assert.equal(authorUndo.undoStack.length, 3);
  assert.equal(authorUndo.redoStack.length, 0);
  receiverUndo.destroy();
  authorUndo.destroy();
  authorDoc.destroy();
  receiverDoc.destroy();
});

test('Videos selected-instance stroke paint converges through peer visibility, blend, history, and reload', () => {
  const baseline = structuredClone(videosNodeById.get('557:1819'));
  const master = videosNodeById.get('453:2266');
  const masterChild = videosNodeById.get('453:2264');
  assert.ok(baseline && master && masterChild);
  assert.equal(videosManifest.sourceFile, 'Videos in prototypes playground (Community).fig');
  assert.deepEqual(
    [
      baseline.name,
      baseline.type,
      baseline.pageId,
      baseline.parentId,
      baseline.symbolId,
      baseline.x,
      baseline.y,
      baseline.width,
      baseline.height,
    ],
    ['Scrolling homepage', 'INSTANCE', '32:1260', '557:1806', '453:2266', 2044, 165, 624, 421],
  );
  assert.deepEqual(baseline.strokes, [{
    type: 'SOLID',
    opacity: 1,
    color: 'rgba(0, 0, 0, 1)',
    blendMode: 'NORMAL',
  }]);
  assert.deepEqual(
    [baseline.strokeWeight, baseline.strokeAlign, baseline.strokeJoin],
    [3, 'INSIDE', 'MITER'],
  );
  assert.equal(baseline.strokeVectorPaths.length, 1);
  assert.equal(Array.isArray(master.strokes), false);
  assert.equal(Array.isArray(masterChild.strokes), false);
  const decodedStrokePath = baseline.strokeVectorPaths[0].svgPath;

  const authorDoc = new Y.Doc();
  const receiverDoc = new Y.Doc();
  const authorNodes = authorDoc.getMap('nodes');
  const receiverNodes = receiverDoc.getMap('nodes');
  authorDoc.transact(() => {
    writeSharedRecord(authorNodes, baseline.id, baseline, {
      createMap: () => new Y.Map(),
      createText: () => new Y.Text(),
    });
  }, 'baseline');
  connectDocs(authorDoc, receiverDoc);

  const nodeById = new Map([[baseline.id, structuredClone(baseline)]]);
  const initialNodeById = new Map([[baseline.id, structuredClone(baseline)]]);
  const state = {
    pageId: baseline.pageId,
    selectedId: baseline.id,
    selectedLayerTreeId: baseline.id,
    selectedLayerTreeIds: [baseline.id],
    viewport: { scale: 1.2, panX: -1880, panY: -82 },
  };
  const disclosure = createLayersDisclosureHarness(state.pageId, [baseline.parentId, baseline.id]);
  const receiverHistory = {
    entries: [{ label: 'receiver baseline' }],
    index: 0,
  };
  let receiverPersistenceWrites = 0;
  let receiverOutboxWrites = 0;
  const publishOrder = [];
  const surfaces = [];
  const caches = {
    clearDeferred: () => publishOrder.push('clear-derived'),
    clearTileImages: () => publishOrder.push('clear-tile-images'),
    clearNodeImages: () => publishOrder.push('clear-node-images'),
    depth: new Map([[baseline.id, 3]]),
    order: new Map([[baseline.id, ['stale']]]),
    override: new Map([[baseline.id, ['stale']]]),
    instance: new Map([[baseline.id, { stale: true }]]),
    vectorShape: new Map([[baseline.id, 'stale']]),
    symbolDefaults: new Map([[baseline.symbolId, { stale: true }]]),
    symbolText: new Map([[baseline.symbolId, { stale: true }]]),
    layerTree: new Map([[baseline.pageId, { stale: true }]]),
  };
  const spatial = actualDocumentTileSpatialIndex();
  const tileRect = { x: 1536, y: 0, width: 1024, height: 1024 };
  const sceneNodes = () => {
    const node = nodeById.get(baseline.id);
    return [{
      id: `renderable:${node.pageId}:${node.id}`,
      sourceId: node.id,
      interactionSourceId: node.id,
      sourceNode: node,
      worldBounds: {
        x: node.x,
        y: node.y,
        width: node.width,
        height: node.height,
      },
    }];
  };
  spatial.rebuildDocumentTileSpatialIndex(baseline.pageId, sceneNodes());
  assert.equal(spatial.documentTileEffectiveRev(tileRect), 0);

  const captureSurface = () => {
    const selected = nodeById.get(state.selectedId);
    const strokePaint = selected.strokes[0];
    spatial.rebuildDocumentTileSpatialIndex(selected.pageId, sceneNodes());
    return {
      canvas: {
        bounds: [selected.x, selected.y, selected.width, selected.height],
        strokePaint: {
          type: strokePaint.type,
          color: strokePaint.color,
          opacity: strokePaint.opacity,
          blendMode: strokePaint.blendMode,
          visible: strokePaint.visible !== false,
        },
        strokeWeight: selected.strokeWeight,
        strokeAlign: selected.strokeAlign,
        strokeJoin: selected.strokeJoin,
        strokePath: selected.strokeVectorPaths[0].svgPath,
        tileRevision: spatial.documentTileEffectiveRev(tileRect),
      },
      inspector: {
        selectedId: selected.id,
        selectedName: selected.name,
        strokeRows: selected.strokes.map((paint, index) => ({
          index,
          type: paint.type,
          color: paint.color,
          opacity: paint.opacity,
          blendMode: paint.blendMode,
          visible: paint.visible !== false,
        })),
        weight: selected.strokeWeight,
        align: selected.strokeAlign,
      },
      layers: {
        selectedRowId: state.selectedLayerTreeId,
        row: {
          id: selected.id,
          name: selected.name,
          type: selected.type,
          parentId: selected.parentId,
          symbolId: selected.symbolId,
        },
        expanded: disclosure.snapshot(),
      },
      selection: {
        selectedId: state.selectedId,
        selectedLayerTreeId: state.selectedLayerTreeId,
        selectedLayerTreeIds: state.selectedLayerTreeIds.slice(),
      },
      camera: { ...state.viewport },
      url: `#page=${state.pageId}&selection=${state.selectedId}`,
      status: canvasSelectionAccessibilitySemantics({
        targetKind: 'doc',
        selectionEntries: [{ owner: 'document', sourceId: state.selectedId }],
        zoomPercent: Math.round(state.viewport.scale * 100),
      }).statusMessage,
    };
  };

  const harness = injectedRealtimeNodeObserver({
    nodeById,
    initialNodeById,
    rt: { nodes: receiverNodes },
    caches,
    applyNodeStyleRefs: (node) => node,
    commitNodeRecord(nodeId, nextNode, applyingRealtimeUpdate) {
      assert.equal(applyingRealtimeUpdate, true);
      if (!applyingRealtimeUpdate) {
        receiverHistory.entries.push({ label: 'stroke paint' });
        receiverPersistenceWrites += 1;
      }
      nodeById.set(nodeId, nextNode);
      publishOrder.push('sync-node');
      return true;
    },
    renderSidebarPanel() {
      publishOrder.push('layers');
      surfaces.push({ surface: 'layers', snapshot: captureSurface() });
    },
    renderCanvas(forceFit, options) {
      publishOrder.push('canvas-inspector-status');
      surfaces.push({
        surface: 'canvas-inspector-status',
        forceFit,
        options,
        snapshot: captureSurface(),
      });
    },
  });
  const authorUndo = new Y.UndoManager([authorNodes], {
    trackedOrigins: new Set(['viewer-node']),
    captureTimeout: 0,
  });
  const receiverUndo = new Y.UndoManager([receiverNodes], {
    trackedOrigins: new Set(['viewer-node']),
    captureTimeout: 0,
  });
  receiverDoc.on('updateV2', (_update, origin) => {
    if (origin === 'viewer-node') {
      receiverOutboxWrites += 1;
    }
  });

  const assertReceiverIsolation = () => {
    assert.equal(receiverPersistenceWrites, 0);
    assert.equal(receiverOutboxWrites, 0);
    assert.deepEqual(receiverHistory, {
      entries: [{ label: 'receiver baseline' }],
      index: 0,
    });
    assert.equal(receiverUndo.undoStack.length, 0);
    assert.equal(receiverUndo.redoStack.length, 0);
    Object.values(caches)
      .filter((value) => value instanceof Map)
      .forEach((cache) => assert.equal(cache.size, 0));
  };
  const assertPublication = ({
    color,
    opacity,
    blendMode,
    visible,
    previousTileRevision,
  }) => {
    assert.deepEqual(publishOrder, [
      'sync-node',
      'clear-derived',
      'layers',
      'canvas-inspector-status',
    ]);
    assert.equal(surfaces.length, 2);
    assert.deepEqual(surfaces[0].snapshot, surfaces[1].snapshot);
    assert.equal(surfaces[1].forceFit, false);
    assert.deepEqual(surfaces[1].options, {
      preserveCurrentCanvasOnPendingRaster: true,
    });
    const snapshot = surfaces[0].snapshot;
    assert.deepEqual(snapshot.canvas, {
      bounds: [2044, 165, 624, 421],
      strokePaint: {
        type: 'SOLID',
        color,
        opacity,
        blendMode,
        visible,
      },
      strokeWeight: 3,
      strokeAlign: 'INSIDE',
      strokeJoin: 'MITER',
      strokePath: decodedStrokePath,
      tileRevision: snapshot.canvas.tileRevision,
    });
    assert.ok(
      snapshot.canvas.tileRevision > previousTileRevision,
      'same-bounds stroke paint changes must invalidate the selected instance tile',
    );
    assert.deepEqual(snapshot.inspector, {
      selectedId: baseline.id,
      selectedName: 'Scrolling homepage',
      strokeRows: [{
        index: 0,
        type: 'SOLID',
        color,
        opacity,
        blendMode,
        visible,
      }],
      weight: 3,
      align: 'INSIDE',
    });
    assert.deepEqual(snapshot.layers, {
      selectedRowId: baseline.id,
      row: {
        id: baseline.id,
        name: 'Scrolling homepage',
        type: 'INSTANCE',
        parentId: '557:1806',
        symbolId: '453:2266',
      },
      expanded: [baseline.parentId, baseline.id],
    });
    assert.deepEqual(snapshot.selection, {
      selectedId: baseline.id,
      selectedLayerTreeId: baseline.id,
      selectedLayerTreeIds: [baseline.id],
    });
    assert.deepEqual(snapshot.camera, {
      scale: 1.2,
      panX: -1880,
      panY: -82,
    });
    assert.equal(snapshot.url, '#page=32:1260&selection=557:1819');
    assert.equal(snapshot.status, '1 item selected. Zoom 120%.');
    assertReceiverIsolation();
  };
  const clearForInbound = (label) => {
    publishOrder.length = 0;
    surfaces.length = 0;
    Object.values(caches)
      .filter((value) => value instanceof Map)
      .forEach((cache) => cache.set(`stale-${label}`, true));
  };
  const writeAuthorRecord = (nextNode) => {
    authorDoc.transact(() => {
      writeSharedRecord(authorNodes, baseline.id, nextNode, {
        createMap: () => new Y.Map(),
        createText: () => new Y.Text(),
      });
    }, 'viewer-node');
    authorUndo.stopCapturing();
  };
  const deliverAuthorDelta = (receiverVector) => {
    Y.applyUpdateV2(
      receiverDoc,
      Y.encodeStateAsUpdateV2(authorDoc, receiverVector),
      'remote-peer',
    );
  };
  const applyAuthorMutation = (label, mutate, expected) => {
    const previousTileRevision = spatial.documentTileEffectiveRev(tileRect);
    const receiverVector = Y.encodeStateVector(receiverDoc);
    clearForInbound(label);
    writeAuthorRecord(mutate(structuredClone(
      sharedRecordToPlain(authorNodes.get(baseline.id)),
    )));
    deliverAuthorDelta(receiverVector);
    assertPublication({ ...expected, previousTileRevision });
  };
  const applyAuthorHistory = (method, expected) => {
    const previousTileRevision = spatial.documentTileEffectiveRev(tileRect);
    const receiverVector = Y.encodeStateVector(receiverDoc);
    clearForInbound(method);
    authorUndo[method]();
    deliverAuthorDelta(receiverVector);
    assertPublication({ ...expected, previousTileRevision });
  };

  const editedPaint = {
    color: 'rgba(20, 110, 220, 1)',
    opacity: 0.65,
    blendMode: 'MULTIPLY',
    visible: true,
  };
  applyAuthorMutation('edit-stroke-paint', (node) => {
    node.strokes[0] = {
      ...node.strokes[0],
      color: editedPaint.color,
      opacity: editedPaint.opacity,
      blendMode: editedPaint.blendMode,
    };
    return node;
  }, editedPaint);
  applyAuthorMutation('hide-stroke-paint', (node) => {
    node.strokes[0] = {
      ...node.strokes[0],
      visible: false,
    };
    return node;
  }, {
    ...editedPaint,
    visible: false,
  });
  applyAuthorHistory('undo', editedPaint);
  applyAuthorHistory('redo', {
    ...editedPaint,
    visible: false,
  });

  // Reload-shaped recovery starts from the decoded black visible stroke and
  // restores the authoritative peer blend/opacity/hidden state.
  nodeById.set(baseline.id, structuredClone(baseline));
  clearForInbound('stale-reload');
  harness.applyRealtimeNodeSnapshot(receiverNodes);
  const recoveredSnapshot = captureSurface();
  assert.deepEqual(recoveredSnapshot.canvas.strokePaint, {
    type: 'SOLID',
    color: editedPaint.color,
    opacity: editedPaint.opacity,
    blendMode: editedPaint.blendMode,
    visible: false,
  });
  assert.equal(recoveredSnapshot.canvas.strokePath, decodedStrokePath);
  assert.deepEqual(recoveredSnapshot.canvas.bounds, [2044, 165, 624, 421]);
  assert.ok(publishOrder.includes('clear-tile-images'));
  assert.ok(publishOrder.includes('clear-node-images'));
  assert.deepEqual({
    selection: [
      state.selectedId,
      state.selectedLayerTreeId,
      state.selectedLayerTreeIds,
    ],
    camera: state.viewport,
    url: recoveredSnapshot.url,
    status: recoveredSnapshot.status,
  }, {
    selection: [baseline.id, baseline.id, [baseline.id]],
    camera: { scale: 1.2, panX: -1880, panY: -82 },
    url: '#page=32:1260&selection=557:1819',
    status: '1 item selected. Zoom 120%.',
  });
  assertReceiverIsolation();

  assert.equal(authorUndo.undoStack.length, 2);
  assert.equal(authorUndo.redoStack.length, 0);
  receiverUndo.destroy();
  authorUndo.destroy();
  authorDoc.destroy();
  receiverDoc.destroy();
});

test('Videos node blend mode converges through peer compositing, history, and reload', () => {
  const baseline = structuredClone(videosNodeById.get('1307:2349'));
  const parent = videosNodeById.get('1307:2345');
  const sibling = videosNodeById.get('1839:2642');
  assert.ok(baseline && parent && sibling);
  assert.equal(videosManifest.sourceFile, 'Videos in prototypes playground (Community).fig');
  assert.deepEqual(
    [
      baseline.name,
      baseline.type,
      baseline.pageId,
      baseline.parentId,
      baseline.parentPosition,
      baseline.x,
      baseline.y,
      baseline.width,
      baseline.height,
    ],
    ['highlight', 'ROUNDED_RECTANGLE', '1307:1976', '1307:2345', '$', 2470, 370, 70, 30],
  );
  assert.deepEqual(
    [parent.name, parent.type, parent.locked, sibling.parentId, sibling.blendMode],
    ['tour', 'FRAME', true, baseline.parentId, 'DARKEN'],
  );
  assert.deepEqual(baseline.fills, [{
    type: 'SOLID',
    opacity: 1,
    color: 'rgba(255, 187, 106, 1)',
    blendMode: 'NORMAL',
  }]);
  assert.deepEqual(
    [baseline.opacity, baseline.blendMode, baseline.blendModeApplied],
    [1, 'DARKEN', undefined],
  );
  assert.deepEqual(actualNodeBlendProjection(baseline), {
    mode: 'DARKEN',
    styleAttr: ' style="mix-blend-mode:darken"',
  });

  const authorDoc = new Y.Doc();
  const receiverDoc = new Y.Doc();
  const authorNodes = authorDoc.getMap('nodes');
  const receiverNodes = receiverDoc.getMap('nodes');
  authorDoc.transact(() => {
    writeSharedRecord(authorNodes, baseline.id, baseline, {
      createMap: () => new Y.Map(),
      createText: () => new Y.Text(),
    });
  }, 'baseline');
  connectDocs(authorDoc, receiverDoc);

  const nodeById = new Map([[baseline.id, structuredClone(baseline)]]);
  const initialNodeById = new Map([[baseline.id, structuredClone(baseline)]]);
  const state = {
    pageId: baseline.pageId,
    selectedId: baseline.id,
    selectedLayerTreeId: baseline.id,
    selectedLayerTreeIds: [baseline.id],
    viewport: { scale: 1.25, panX: -2310, panY: -300 },
  };
  const disclosure = createLayersDisclosureHarness(state.pageId, [baseline.parentId]);
  const receiverHistory = {
    entries: [{ label: 'receiver baseline' }],
    index: 0,
  };
  let receiverPersistenceWrites = 0;
  let receiverOutboxWrites = 0;
  const publishOrder = [];
  const surfaces = [];
  const caches = {
    clearDeferred: () => publishOrder.push('clear-derived'),
    clearTileImages: () => publishOrder.push('clear-tile-images'),
    clearNodeImages: () => publishOrder.push('clear-node-images'),
    depth: new Map([[baseline.id, 3]]),
    order: new Map([[baseline.id, ['stale']]]),
    override: new Map([[baseline.id, ['stale']]]),
    instance: new Map([[baseline.id, { stale: true }]]),
    vectorShape: new Map([[baseline.id, 'stale']]),
    symbolDefaults: new Map([['component', { stale: true }]]),
    symbolText: new Map([['component', { stale: true }]]),
    layerTree: new Map([[baseline.pageId, { stale: true }]]),
  };
  const spatial = actualDocumentTileSpatialIndex();
  const tileRect = { x: 2048, y: 0, width: 1024, height: 1024 };
  const sceneNodes = () => {
    const node = nodeById.get(baseline.id);
    return [{
      id: `renderable:${node.pageId}:${node.id}`,
      sourceId: node.id,
      interactionSourceId: node.id,
      sourceNode: node,
      worldBounds: {
        x: node.x,
        y: node.y,
        width: node.width,
        height: node.height,
      },
    }];
  };
  spatial.rebuildDocumentTileSpatialIndex(baseline.pageId, sceneNodes());
  assert.equal(spatial.documentTileEffectiveRev(tileRect), 0);

  const captureSurface = () => {
    const selected = nodeById.get(state.selectedId);
    spatial.rebuildDocumentTileSpatialIndex(selected.pageId, sceneNodes());
    const fill = selected.fills[0];
    return {
      canvas: {
        bounds: [selected.x, selected.y, selected.width, selected.height],
        nodeBlendMode: selected.blendMode,
        compositor: actualNodeBlendProjection(selected),
        opacity: selected.opacity,
        fill: {
          type: fill.type,
          color: fill.color,
          opacity: fill.opacity,
          blendMode: fill.blendMode,
        },
        tileRevision: spatial.documentTileEffectiveRev(tileRect),
      },
      inspector: {
        selectedId: selected.id,
        selectedName: selected.name,
        blendMode: selected.blendMode,
        blendModeApplied: selected.blendModeApplied === true,
        opacity: selected.opacity,
        fillBlendMode: fill.blendMode,
      },
      layers: {
        selectedRowId: state.selectedLayerTreeId,
        row: {
          id: selected.id,
          name: selected.name,
          type: selected.type,
          parentId: selected.parentId,
          parentPosition: selected.parentPosition,
        },
        expanded: disclosure.snapshot(),
      },
      selection: {
        selectedId: state.selectedId,
        selectedLayerTreeId: state.selectedLayerTreeId,
        selectedLayerTreeIds: state.selectedLayerTreeIds.slice(),
      },
      camera: { ...state.viewport },
      url: `#page=${state.pageId}&selection=${state.selectedId}`,
      status: canvasSelectionAccessibilitySemantics({
        targetKind: 'doc',
        selectionEntries: [{ owner: 'document', sourceId: state.selectedId }],
        zoomPercent: Math.round(state.viewport.scale * 100),
      }).statusMessage,
    };
  };

  const harness = injectedRealtimeNodeObserver({
    nodeById,
    initialNodeById,
    rt: { nodes: receiverNodes },
    caches,
    applyNodeStyleRefs: (node) => node,
    commitNodeRecord(nodeId, nextNode, applyingRealtimeUpdate) {
      assert.equal(applyingRealtimeUpdate, true);
      if (!applyingRealtimeUpdate) {
        receiverHistory.entries.push({ label: 'blend mode' });
        receiverPersistenceWrites += 1;
      }
      nodeById.set(nodeId, nextNode);
      publishOrder.push('sync-node');
      return true;
    },
    renderSidebarPanel() {
      publishOrder.push('layers');
      surfaces.push({ surface: 'layers', snapshot: captureSurface() });
    },
    renderCanvas(forceFit, options) {
      publishOrder.push('canvas-inspector-status');
      surfaces.push({
        surface: 'canvas-inspector-status',
        forceFit,
        options,
        snapshot: captureSurface(),
      });
    },
  });
  const authorUndo = new Y.UndoManager([authorNodes], {
    trackedOrigins: new Set(['viewer-node']),
    captureTimeout: 0,
  });
  const receiverUndo = new Y.UndoManager([receiverNodes], {
    trackedOrigins: new Set(['viewer-node']),
    captureTimeout: 0,
  });
  receiverDoc.on('updateV2', (_update, origin) => {
    if (origin === 'viewer-node') {
      receiverOutboxWrites += 1;
    }
  });

  const assertReceiverIsolation = () => {
    assert.equal(receiverPersistenceWrites, 0);
    assert.equal(receiverOutboxWrites, 0);
    assert.deepEqual(receiverHistory, {
      entries: [{ label: 'receiver baseline' }],
      index: 0,
    });
    assert.equal(receiverUndo.undoStack.length, 0);
    assert.equal(receiverUndo.redoStack.length, 0);
    Object.values(caches)
      .filter((value) => value instanceof Map)
      .forEach((cache) => assert.equal(cache.size, 0));
  };
  const assertPublication = ({ blendMode, previousTileRevision }) => {
    assert.deepEqual(publishOrder, [
      'sync-node',
      'clear-derived',
      'layers',
      'canvas-inspector-status',
    ]);
    assert.equal(surfaces.length, 2);
    assert.deepEqual(surfaces[0].snapshot, surfaces[1].snapshot);
    assert.equal(surfaces[1].forceFit, false);
    assert.deepEqual(surfaces[1].options, {
      preserveCurrentCanvasOnPendingRaster: true,
    });
    const snapshot = surfaces[0].snapshot;
    assert.deepEqual(snapshot.canvas, {
      bounds: [2470, 370, 70, 30],
      nodeBlendMode: blendMode,
      compositor: {
        mode: blendMode,
        styleAttr: ` style="mix-blend-mode:${blendMode.toLowerCase()}"`,
      },
      opacity: 1,
      fill: {
        type: 'SOLID',
        color: 'rgba(255, 187, 106, 1)',
        opacity: 1,
        blendMode: 'NORMAL',
      },
      tileRevision: snapshot.canvas.tileRevision,
    });
    assert.ok(
      snapshot.canvas.tileRevision > previousTileRevision,
      'same-bounds node blend changes must invalidate the affected document tile',
    );
    assert.deepEqual(snapshot.inspector, {
      selectedId: baseline.id,
      selectedName: 'highlight',
      blendMode,
      blendModeApplied: true,
      opacity: 1,
      fillBlendMode: 'NORMAL',
    });
    assert.deepEqual(snapshot.layers, {
      selectedRowId: baseline.id,
      row: {
        id: baseline.id,
        name: 'highlight',
        type: 'ROUNDED_RECTANGLE',
        parentId: '1307:2345',
        parentPosition: '$',
      },
      expanded: [baseline.parentId],
    });
    assert.deepEqual(snapshot.selection, {
      selectedId: baseline.id,
      selectedLayerTreeId: baseline.id,
      selectedLayerTreeIds: [baseline.id],
    });
    assert.deepEqual(snapshot.camera, {
      scale: 1.25,
      panX: -2310,
      panY: -300,
    });
    assert.equal(snapshot.url, '#page=1307:1976&selection=1307:2349');
    assert.equal(snapshot.status, '1 item selected. Zoom 125%.');
    assertReceiverIsolation();
  };
  const clearForInbound = (label) => {
    publishOrder.length = 0;
    surfaces.length = 0;
    Object.values(caches)
      .filter((value) => value instanceof Map)
      .forEach((cache) => cache.set(`stale-${label}`, true));
  };
  const writeAuthorRecord = (nextNode) => {
    authorDoc.transact(() => {
      writeSharedRecord(authorNodes, baseline.id, nextNode, {
        createMap: () => new Y.Map(),
        createText: () => new Y.Text(),
      });
    }, 'viewer-node');
    authorUndo.stopCapturing();
  };
  const deliverAuthorDelta = (receiverVector) => {
    Y.applyUpdateV2(
      receiverDoc,
      Y.encodeStateAsUpdateV2(authorDoc, receiverVector),
      'remote-peer',
    );
  };
  const applyAuthorMutation = (label, blendMode) => {
    const previousTileRevision = spatial.documentTileEffectiveRev(tileRect);
    const receiverVector = Y.encodeStateVector(receiverDoc);
    clearForInbound(label);
    const nextNode = structuredClone(
      sharedRecordToPlain(authorNodes.get(baseline.id)),
    );
    nextNode.blendMode = blendMode;
    nextNode.blendModeApplied = true;
    writeAuthorRecord(nextNode);
    deliverAuthorDelta(receiverVector);
    assertPublication({ blendMode, previousTileRevision });
  };
  const applyAuthorHistory = (method, blendMode) => {
    const previousTileRevision = spatial.documentTileEffectiveRev(tileRect);
    const receiverVector = Y.encodeStateVector(receiverDoc);
    clearForInbound(method);
    authorUndo[method]();
    deliverAuthorDelta(receiverVector);
    assertPublication({ blendMode, previousTileRevision });
  };

  applyAuthorMutation('screen', 'SCREEN');
  applyAuthorMutation('difference', 'DIFFERENCE');
  applyAuthorHistory('undo', 'SCREEN');
  applyAuthorHistory('redo', 'DIFFERENCE');

  // Reload-shaped recovery starts from the decoded DARKEN record and must
  // restore the authoritative peer DIFFERENCE record, without preserving a
  // stale local compositor snapshot.
  nodeById.set(baseline.id, structuredClone(baseline));
  clearForInbound('stale-reload');
  harness.applyRealtimeNodeSnapshot(receiverNodes);
  const recoveredSnapshot = captureSurface();
  assert.deepEqual(recoveredSnapshot.canvas, {
    bounds: [2470, 370, 70, 30],
    nodeBlendMode: 'DIFFERENCE',
    compositor: {
      mode: 'DIFFERENCE',
      styleAttr: ' style="mix-blend-mode:difference"',
    },
    opacity: 1,
    fill: {
      type: 'SOLID',
      color: 'rgba(255, 187, 106, 1)',
      opacity: 1,
      blendMode: 'NORMAL',
    },
    tileRevision: recoveredSnapshot.canvas.tileRevision,
  });
  assert.ok(publishOrder.includes('clear-tile-images'));
  assert.ok(publishOrder.includes('clear-node-images'));
  assert.deepEqual({
    selection: [
      state.selectedId,
      state.selectedLayerTreeId,
      state.selectedLayerTreeIds,
    ],
    camera: state.viewport,
    url: recoveredSnapshot.url,
    status: recoveredSnapshot.status,
  }, {
    selection: [baseline.id, baseline.id, [baseline.id]],
    camera: { scale: 1.25, panX: -2310, panY: -300 },
    url: '#page=1307:1976&selection=1307:2349',
    status: '1 item selected. Zoom 125%.',
  });
  assertReceiverIsolation();

  assert.equal(authorUndo.undoStack.length, 2);
  assert.equal(authorUndo.redoStack.length, 0);
  receiverUndo.destroy();
  authorUndo.destroy();
  authorDoc.destroy();
  receiverDoc.destroy();
});

test('iOS selected vector path converges through peer point edits, history, and reload', () => {
  const baseline = structuredClone(iosNodeById.get('1707:15984'));
  const parent = iosNodeById.get('1707:16321');
  assert.ok(baseline && parent);
  assert.equal(iosManifest.sourceFile, 'iOS 16 UI Kit for Figma (Community).fig');
  assert.deepEqual(
    [
      baseline.name,
      baseline.type,
      baseline.pageId,
      baseline.parentId,
      baseline.parentPosition,
      baseline.x,
      baseline.y,
      baseline.width,
      baseline.height,
    ],
    ['Fill', 'VECTOR', '5:54', '1707:16321', '"', 3878, 606, 21, 13],
  );
  assert.deepEqual(
    [parent.name, parent.type, parent.visible, parent.locked, parent.clipsContent],
    ['Outline', 'FRAME', true, false, true],
  );
  assert.deepEqual(baseline.fills, [{
    type: 'SOLID',
    opacity: 1,
    color: 'rgba(0, 0, 0, 1)',
    blendMode: 'NORMAL',
  }]);
  assert.equal(Array.isArray(baseline.strokes), false);
  assert.deepEqual(baseline.vectorPaths, [{
    blobId: 2362,
    windingRule: 'ODD',
    styleID: 0,
    svgPath: 'M 0 0 L 21 0 L 21 13 L 0 13 L 0 0 Z',
    segmentCount: 6,
  }]);
  const baselineGeometry = actualEditableVectorGeometry(baseline);
  assert.ok(baselineGeometry);
  assert.deepEqual(
    baselineGeometry.points.map((point) => [point.kind, point.x, point.y]),
    [
      ['anchor', 0, 0],
      ['anchor', 21, 0],
      ['anchor', 21, 13],
      ['anchor', 0, 13],
    ],
  );

  const authorDoc = new Y.Doc();
  const receiverDoc = new Y.Doc();
  const authorNodes = authorDoc.getMap('nodes');
  const receiverNodes = receiverDoc.getMap('nodes');
  authorDoc.transact(() => {
    writeSharedRecord(authorNodes, baseline.id, baseline, {
      createMap: () => new Y.Map(),
      createText: () => new Y.Text(),
    });
  }, 'baseline');
  connectDocs(authorDoc, receiverDoc);

  const nodeById = new Map([[baseline.id, structuredClone(baseline)]]);
  const initialNodeById = new Map([[baseline.id, structuredClone(baseline)]]);
  const state = {
    pageId: baseline.pageId,
    selectedId: baseline.id,
    selectedLayerTreeId: baseline.id,
    selectedLayerTreeIds: [baseline.id],
    vectorEditNodeId: baseline.id,
    selectedVectorPointIndices: [1],
    viewport: { scale: 1.5, panX: -5740, panY: -850 },
  };
  const disclosure = createLayersDisclosureHarness(state.pageId, [parent.parentId, baseline.parentId]);
  const receiverHistory = {
    entries: [{ label: 'receiver baseline' }],
    index: 0,
  };
  let receiverPersistenceWrites = 0;
  let receiverOutboxWrites = 0;
  const publishOrder = [];
  const surfaces = [];
  const caches = {
    clearDeferred: () => publishOrder.push('clear-derived'),
    clearTileImages: () => publishOrder.push('clear-tile-images'),
    clearNodeImages: () => publishOrder.push('clear-node-images'),
    depth: new Map([[baseline.id, 3]]),
    order: new Map([[baseline.id, ['stale']]]),
    override: new Map([[baseline.id, ['stale']]]),
    instance: new Map([[baseline.id, { stale: true }]]),
    vectorShape: new Map([[baseline.id, 'stale-vector']]),
    symbolDefaults: new Map([['component', { stale: true }]]),
    symbolText: new Map([['component', { stale: true }]]),
    layerTree: new Map([[baseline.pageId, { stale: true }]]),
  };
  const spatial = actualDocumentTileSpatialIndex();
  const tileRect = { x: 3584, y: 512, width: 512, height: 512 };
  const sceneNodes = () => {
    const node = nodeById.get(baseline.id);
    return [{
      id: `renderable:${node.pageId}:${node.id}`,
      sourceId: node.id,
      interactionSourceId: node.id,
      sourceNode: node,
      worldBounds: {
        x: node.x,
        y: node.y,
        width: node.width,
        height: node.height,
      },
    }];
  };
  spatial.rebuildDocumentTileSpatialIndex(baseline.pageId, sceneNodes());
  assert.equal(spatial.documentTileEffectiveRev(tileRect), 0);

  const captureSurface = () => {
    const selected = nodeById.get(state.selectedId);
    const geometry = actualEditableVectorGeometry(selected);
    const selectedPointIndices = state.selectedVectorPointIndices.filter((index) => (
      Number.isInteger(index) && index >= 0 && index < geometry.points.length
    ));
    const selectedPoints = selectedPointIndices.map((index) => geometry.points[index]);
    spatial.rebuildDocumentTileSpatialIndex(selected.pageId, sceneNodes());
    return {
      canvas: {
        bounds: [selected.x, selected.y, selected.width, selected.height],
        vectorPath: selected.vectorPaths[0].svgPath,
        windingRule: selected.vectorPaths[0].windingRule,
        fill: structuredClone(selected.fills[0]),
        tileRevision: spatial.documentTileEffectiveRev(tileRect),
      },
      inspector: {
        selectedId: selected.id,
        selectedName: selected.name,
        vectorEditNodeId: state.vectorEditNodeId,
        anchorCount: geometry.points.filter((point) => point.kind === 'anchor').length,
        selectedPointIndices,
        selectedWorldPoints: selectedPoints.map((point) => ({
          x: selected.x + point.x,
          y: selected.y + point.y,
        })),
      },
      layers: {
        selectedRowId: state.selectedLayerTreeId,
        row: {
          id: selected.id,
          name: selected.name,
          type: selected.type,
          parentId: selected.parentId,
          parentPosition: selected.parentPosition,
        },
        expanded: disclosure.snapshot(),
      },
      selection: {
        selectedId: state.selectedId,
        selectedLayerTreeId: state.selectedLayerTreeId,
        selectedLayerTreeIds: state.selectedLayerTreeIds.slice(),
      },
      camera: { ...state.viewport },
      url: `#page=${state.pageId}&selection=${state.selectedId}`,
      status: canvasSelectionAccessibilitySemantics({
        targetKind: 'doc',
        selectionEntries: [{ owner: 'document', sourceId: state.selectedId }],
        zoomPercent: Math.round(state.viewport.scale * 100),
      }).statusMessage,
    };
  };

  const harness = injectedRealtimeNodeObserver({
    nodeById,
    initialNodeById,
    rt: { nodes: receiverNodes },
    caches,
    applyNodeStyleRefs: (node) => node,
    commitNodeRecord(nodeId, nextNode, applyingRealtimeUpdate) {
      assert.equal(applyingRealtimeUpdate, true);
      if (!applyingRealtimeUpdate) {
        receiverHistory.entries.push({ label: 'vector point position' });
        receiverPersistenceWrites += 1;
      }
      nodeById.set(nodeId, nextNode);
      publishOrder.push('sync-node');
      return true;
    },
    renderSidebarPanel() {
      publishOrder.push('layers');
      surfaces.push({ surface: 'layers', snapshot: captureSurface() });
    },
    renderCanvas(forceFit, options) {
      publishOrder.push('canvas-inspector-status');
      surfaces.push({
        surface: 'canvas-inspector-status',
        forceFit,
        options,
        snapshot: captureSurface(),
      });
    },
  });
  const authorUndo = new Y.UndoManager([authorNodes], {
    trackedOrigins: new Set(['viewer-node']),
    captureTimeout: 0,
  });
  const receiverUndo = new Y.UndoManager([receiverNodes], {
    trackedOrigins: new Set(['viewer-node']),
    captureTimeout: 0,
  });
  receiverDoc.on('updateV2', (_update, origin) => {
    if (origin === 'viewer-node') {
      receiverOutboxWrites += 1;
    }
  });

  const assertReceiverIsolation = () => {
    assert.equal(receiverPersistenceWrites, 0);
    assert.equal(receiverOutboxWrites, 0);
    assert.deepEqual(receiverHistory, {
      entries: [{ label: 'receiver baseline' }],
      index: 0,
    });
    assert.equal(receiverUndo.undoStack.length, 0);
    assert.equal(receiverUndo.redoStack.length, 0);
    Object.values(caches)
      .filter((value) => value instanceof Map)
      .forEach((cache) => assert.equal(cache.size, 0));
  };
  const assertPublication = ({
    vectorPath,
    selectedWorldPoint,
    previousTileRevision,
  }) => {
    assert.deepEqual(publishOrder, [
      'sync-node',
      'clear-derived',
      'layers',
      'canvas-inspector-status',
    ]);
    assert.equal(surfaces.length, 2);
    assert.deepEqual(surfaces[0].snapshot, surfaces[1].snapshot);
    assert.equal(surfaces[1].forceFit, false);
    assert.deepEqual(surfaces[1].options, {
      preserveCurrentCanvasOnPendingRaster: true,
    });
    const snapshot = surfaces[0].snapshot;
    assert.deepEqual(snapshot.canvas, {
      bounds: [3878, 606, 21, 13],
      vectorPath,
      windingRule: 'ODD',
      fill: {
        type: 'SOLID',
        opacity: 1,
        color: 'rgba(0, 0, 0, 1)',
        blendMode: 'NORMAL',
      },
      tileRevision: snapshot.canvas.tileRevision,
    });
    assert.ok(
      snapshot.canvas.tileRevision > previousTileRevision,
      'same-bounds vector point edits must invalidate the affected document tile',
    );
    assert.deepEqual(snapshot.inspector, {
      selectedId: baseline.id,
      selectedName: 'Fill',
      vectorEditNodeId: baseline.id,
      anchorCount: 4,
      selectedPointIndices: [1],
      selectedWorldPoints: [selectedWorldPoint],
    });
    assert.deepEqual(snapshot.layers, {
      selectedRowId: baseline.id,
      row: {
        id: baseline.id,
        name: 'Fill',
        type: 'VECTOR',
        parentId: '1707:16321',
        parentPosition: '"',
      },
      expanded: [parent.parentId, baseline.parentId],
    });
    assert.deepEqual(snapshot.selection, {
      selectedId: baseline.id,
      selectedLayerTreeId: baseline.id,
      selectedLayerTreeIds: [baseline.id],
    });
    assert.deepEqual(snapshot.camera, {
      scale: 1.5,
      panX: -5740,
      panY: -850,
    });
    assert.equal(snapshot.url, '#page=5:54&selection=1707:15984');
    assert.equal(snapshot.status, '1 item selected. Zoom 150%.');
    assertReceiverIsolation();
  };
  const clearForInbound = (label) => {
    publishOrder.length = 0;
    surfaces.length = 0;
    Object.values(caches)
      .filter((value) => value instanceof Map)
      .forEach((cache) => cache.set(`stale-${label}`, true));
  };
  const writeAuthorRecord = (nextNode) => {
    authorDoc.transact(() => {
      writeSharedRecord(authorNodes, baseline.id, nextNode, {
        createMap: () => new Y.Map(),
        createText: () => new Y.Text(),
      });
    }, 'viewer-node');
    authorUndo.stopCapturing();
  };
  const deliverAuthorDelta = (receiverVector) => {
    Y.applyUpdateV2(
      receiverDoc,
      Y.encodeStateAsUpdateV2(authorDoc, receiverVector),
      'remote-peer',
    );
  };
  const applyAuthorMutation = (label, vectorPath, selectedWorldPoint) => {
    const previousTileRevision = spatial.documentTileEffectiveRev(tileRect);
    const receiverVector = Y.encodeStateVector(receiverDoc);
    clearForInbound(label);
    const nextNode = structuredClone(
      sharedRecordToPlain(authorNodes.get(baseline.id)),
    );
    nextNode.vectorPaths[0] = {
      ...nextNode.vectorPaths[0],
      svgPath: vectorPath,
    };
    writeAuthorRecord(nextNode);
    deliverAuthorDelta(receiverVector);
    assertPublication({ vectorPath, selectedWorldPoint, previousTileRevision });
  };
  const applyAuthorHistory = (method, vectorPath, selectedWorldPoint) => {
    const previousTileRevision = spatial.documentTileEffectiveRev(tileRect);
    const receiverVector = Y.encodeStateVector(receiverDoc);
    clearForInbound(method);
    authorUndo[method]();
    deliverAuthorDelta(receiverVector);
    assertPublication({ vectorPath, selectedWorldPoint, previousTileRevision });
  };

  const firstPath = 'M 0 0 L 18 3 L 21 13 L 0 13 L 0 0 Z';
  const secondPath = 'M 0 0 L 17 4 L 21 13 L 0 13 L 0 0 Z';
  applyAuthorMutation('move-point-one', firstPath, { x: 3896, y: 609 });
  applyAuthorMutation('move-point-two', secondPath, { x: 3895, y: 610 });
  applyAuthorHistory('undo', firstPath, { x: 3896, y: 609 });
  applyAuthorHistory('redo', secondPath, { x: 3895, y: 610 });

  // Reload-shaped recovery starts from the decoded rectangle but authoritative
  // Yjs must restore the peer-edited quadrilateral and its selected-point
  // Inspector coordinates without reviving the stale vector cache.
  nodeById.set(baseline.id, structuredClone(baseline));
  clearForInbound('stale-reload');
  harness.applyRealtimeNodeSnapshot(receiverNodes);
  const recoveredSnapshot = captureSurface();
  assert.equal(recoveredSnapshot.canvas.vectorPath, secondPath);
  assert.deepEqual(recoveredSnapshot.canvas.bounds, [3878, 606, 21, 13]);
  assert.deepEqual(recoveredSnapshot.inspector.selectedWorldPoints, [{
    x: 3895,
    y: 610,
  }]);
  assert.ok(publishOrder.includes('clear-tile-images'));
  assert.ok(publishOrder.includes('clear-node-images'));
  assert.deepEqual({
    selection: [
      state.selectedId,
      state.selectedLayerTreeId,
      state.selectedLayerTreeIds,
    ],
    vectorEditNodeId: state.vectorEditNodeId,
    selectedVectorPointIndices: state.selectedVectorPointIndices,
    camera: state.viewport,
    url: recoveredSnapshot.url,
    status: recoveredSnapshot.status,
  }, {
    selection: [baseline.id, baseline.id, [baseline.id]],
    vectorEditNodeId: baseline.id,
    selectedVectorPointIndices: [1],
    camera: { scale: 1.5, panX: -5740, panY: -850 },
    url: '#page=5:54&selection=1707:15984',
    status: '1 item selected. Zoom 150%.',
  });
  assertReceiverIsolation();

  assert.equal(authorUndo.undoStack.length, 2);
  assert.equal(authorUndo.redoStack.length, 0);
  receiverUndo.destroy();
  authorUndo.destroy();
  authorDoc.destroy();
  receiverDoc.destroy();
});
