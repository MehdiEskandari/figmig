import { inspectorSessionHarnessSource } from './inspector-session-test-support.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { createAssetsSourceRevisions } from './assets-source-revisions.js';
import { createImageUploadController } from './image-upload-controller.js';
import { createQuickToolbarFixture } from '../../../scripts/editor-react-quick-toolbar-capture.mjs';

const source = fs.readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
function nativeFunction(name) {
  const start = source.indexOf(`    function ${name}(`);
  assert.ok(start >= 0, `Native ${name} must exist`);
  const end = source.indexOf('\n    function ', start + 1);
  assert.ok(end > start, `Native ${name} must retain a function boundary`);
  return source.slice(start, end);
}

// Execute the actual image/video insertion, normalization, record writes,
// snapshot creation and Undo/Redo stack functions. Rendering/realtime are inert
// boundaries; restore installs the stored collections, as a minimal document
// owner. The browser gate separately proves the complete native restore path.
function harness() {
  const fixture = createQuickToolbarFixture(), nodes = structuredClone(fixture.nodes);
  const data = { pages: structuredClone(fixture.pages), imageMap: {} };
  const nodeById = new Map(), childrenById = new Map(), pageById = new Map(data.pages.map(page => [page.id, page]));
  const pageNodeIds = new Map(), instancesByMasterId = new Map();
  const rebuild = () => {
    nodeById.clear(); childrenById.clear(); pageNodeIds.clear(); instancesByMasterId.clear();
    for (const page of data.pages) { childrenById.set(page.id, []); pageNodeIds.set(page.id, []); }
    for (const node of nodes) {
      nodeById.set(node.id, node);
      if (!childrenById.has(node.parentId)) childrenById.set(node.parentId, []);
      childrenById.get(node.parentId).push(node.id);
      // Style definitions live in the canonical node map without a scene page.
      if (pageNodeIds.has(node.pageId)) pageNodeIds.get(node.pageId).push(node.id);
      if (node.type === 'INSTANCE') instancesByMasterId.set(node.symbolId, [...(instancesByMasterId.get(node.symbolId) || []), node.id]);
    }
  };
  rebuild();
  const state = { pageId: 'page-1', selectedId: 'page-1', localObjects: [], comments: [], rulerGuides: [], viewport: {}, selectedLayerTreeIds: [] };
  const localHistory = { undo: [], redo: [], applying: false, suppressRecordDepth: 0 };
  const finalized = [], mirrored = [], positionEvents = [];
  let sequence = 0, assetsPublications = 0;
  const assetsSourceRevisions=createAssetsSourceRevisions({getNode:id=>nodeById.get(id),isSource:node=>node?.type==='SYMBOL'||node?.kind==='COMPONENT_SET'});
  const context = {
    inspectorPositionWriting: 0, inspectorPositionTransitioning: false, inspectorPositionEpoch: 0,
    inspectorPositionUi: { cancelInteractions: () => positionEvents.push('cancel-ui') },
    inspectorPositionTransactions: { cancel: () => positionEvents.push('cancel-transaction') },
    nodes, data, nodeById, childrenById, pageById, pageNodeIds, instancesByMasterId, state, localHistory,
    assetsSourceRevisions,scheduleAssetsPublication:()=>assetsPublications++,
    CONST: { LOCAL_HISTORY_LIMIT: 100 }, persistedDocumentChangedNodeIds: new Set(),
    persistedDocumentStateCache: null, persistedDocumentStateCacheRevision: -1,
    applyingRealtimeUpdate: false, performanceProfileMutationDepth: 0,
    variableDefinitionStateForStorage: () => { positionEvents.push('snapshot'); return null; }, pageViewportCameraSnapshot: () => null,
    viewerSessionAllowsMutation: () => true,
    currentPage: () => pageById.get(state.pageId),
    createLocalNodeId: () => `local-node-insertion-${++sequence}`,
    documentAssetResolver: { registerNode() {}, unregisterNode() {} },
    schedulePendingViewerLocationSelectionRestore() {}, scheduleCollaborationGeometryChanged() {},
    mirrorNodeMutationToRealtime: (id, next, previous) => mirrored.push({ id, next, previous }),
    layerTreeSceneIndexForStoredSibling: (index, count, pageRoot) => pageRoot ? count - index - 1 : index,
    el: { sceneStage: { getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }) } },
    scenePointFromClient: (worldX, worldY) => ({ worldX, worldY }),
    flashToolHint() {},
    structuralMutationFinalize: (id, options) => { state.selectedId = id; finalized.push({ id, options }); },
    restoreLocalHistorySnapshot: snapshot => {
      nodes.splice(0, nodes.length, ...structuredClone(snapshot.nodes));
      data.pages = structuredClone(snapshot.pages); state.selectedId = snapshot.selectedId;
      rebuild(); return true;
    },
  };
  const functions = [
    'cancelInspectorPositionBeforeTransition',
    'cloneHistoryValue', 'createLocalHistorySnapshot', 'pushLocalHistorySnapshot', 'withLocalHistorySuppressed',
    'syncNodeRecord', 'normalizeSiblingOrder', 'addNodeToPageIndex', 'undoLocalHistory', 'redoLocalHistory',
  ].map(nativeFunction).join('\n');
  const api = new Function('context', `let { ${Object.keys(context).join(', ')} } = context;\n${functions}\n${inspectorSessionHarnessSource({positionInteractionId:'pending-position'})}\nreturn { syncNodeRecord, normalizeSiblingOrder, addNodeToPageIndex, pushLocalHistorySnapshot, withLocalHistorySuppressed, undoLocalHistory, redoLocalHistory };`)(context);
  const controller = createImageUploadController({ ...context, ...api, viewerContext: { documentId: 'private' }, roundMetric: value => value, nextDocumentNodeName: name => name });
  return { ...api, controller, fixture, nodes, data, state, localHistory, finalized, mirrored, positionEvents };
}

for (const mediaType of ['IMAGE', 'VIDEO']) test(`${mediaType} insertion is one native structural history transaction including sibling normalization`, () => {
  const app = harness(), before = structuredClone(app.nodes), selectedBefore = app.state.selectedId;
  const id = app.controller.insertMediaNodeFromAsset({ assetUrl: '/private/canonical', renderUrl: '/private/render', sha256: 'abc', mediaType, naturalWidth: 32, naturalHeight: 24, worldX: 550, worldY: 490, posterAssetUrl: '/private/poster', posterSha256: 'def' });
  assert.deepEqual(app.positionEvents.slice(0, 3), ['cancel-ui', 'cancel-transaction', 'snapshot'], 'Position must retire before the insertion history baseline');
  assert.ok(id); assert.equal(app.state.selectedId, id); assert.equal(app.finalized.length, 1);
  const after = structuredClone(app.nodes), added = app.nodes.find(node => node.id === id);
  assert.deepEqual({ x: added.x, y: added.y, width: added.width, height: added.height }, { x: 534, y: 478, width: 32, height: 24 });
  assert.equal(added.fills[0].type, mediaType); assert.ok(app.mirrored.length >= 3, 'Actual native sibling record writes were exercised');
  assert.equal(app.localHistory.undo.length, 1, 'Insertion + sibling normalization must own one undo entry');
  assert.equal(app.localHistory.undo[0].historyDomain, 'layers-structure');
  assert.equal(app.undoLocalHistory(), true); assert.deepEqual(app.nodes, before); assert.equal(app.state.selectedId, selectedBefore);
  assert.equal(app.redoLocalHistory(), true); assert.deepEqual(app.nodes, after); assert.equal(app.state.selectedId, id);
});
