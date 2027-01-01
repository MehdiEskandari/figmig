import { inspectorSessionHarnessSource } from './inspector-session-test-support.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { createAssetsSourceRevisions } from './assets-source-revisions.js';
import { assetComponentInsertionOffset } from './assets-component-interactions.js';
import { createAssetsFixture } from '../../../scripts/editor-react-assets-capture.mjs';

const source = fs.readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
function nativeFunction(name) {
  const start = source.indexOf(`    function ${name}(`);
  assert.ok(start >= 0, `Native ${name} must exist`);
  const end = source.indexOf('\n    function ', start + 1);
  assert.ok(end > start, `Native ${name} must retain a function boundary`);
  return source.slice(start, end);
}

// Execute the actual insertion, recursive clone, normalization, record writes,
// snapshot creation and Undo/Redo stack functions. Rendering/realtime are inert
// boundaries; restore installs the stored collections, as a minimal document
// owner. The browser gate separately proves the complete native restore path.
function harness() {
  const fixture = createAssetsFixture(), nodes = structuredClone(fixture.nodes);
  const data = { pages: structuredClone(fixture.pages) };
  const nodeById = new Map(), childrenById = new Map(), pageById = new Map(data.pages.map(page => [page.id, page]));
  const pageNodeIds = new Map(), instancesByMasterId = new Map();
  const rebuild = () => {
    nodeById.clear(); childrenById.clear(); pageNodeIds.clear(); instancesByMasterId.clear();
    for (const page of data.pages) { childrenById.set(page.id, []); pageNodeIds.set(page.id, []); }
    for (const node of nodes) {
      nodeById.set(node.id, node);
      if (!childrenById.has(node.parentId)) childrenById.set(node.parentId, []);
      childrenById.get(node.parentId).push(node.id);
      pageNodeIds.get(node.pageId).push(node.id);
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
    canCreateInstanceFromNode: node => node?.type === 'SYMBOL',
    createLocalNodeId: () => `local-node-insertion-${++sequence}`,
    componentInstanceName: node => `${node.name} Instance`,
    translatedDocumentDuplicateRecord: (node, offset) => ({ ...node, x: node.x + offset.x, y: node.y + offset.y }),
    documentRecordReparentedToPage: node => node,
    documentAssetResolver: { registerNode() {}, unregisterNode() {} },
    schedulePendingViewerLocationSelectionRestore() {}, scheduleCollaborationGeometryChanged() {},
    mirrorNodeMutationToRealtime: (id, next, previous) => mirrored.push({ id, next, previous }),
    layerTreeSceneIndexForStoredSibling: (index, count, pageRoot) => pageRoot ? count - index - 1 : index,
    el: { sceneStage: { getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }) } },
    scenePointFromClient: (worldX, worldY) => ({ worldX, worldY }), assetComponentInsertionOffset,
    swapSelectedComponentInstance: () => 'existing-instance', flashToolHint() {},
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
    'syncNodeRecord', 'normalizeSiblingOrder', 'addNodeToPageIndex', 'cloneComponentBranchForInstance',
    'createComponentInstanceFromNode', 'insertComponentInstanceFromBrowser', 'undoLocalHistory', 'redoLocalHistory',
  ].map(nativeFunction).join('\n');
  const api = new Function('context', `let { ${Object.keys(context).join(', ')} } = context;\n${functions}\n${inspectorSessionHarnessSource({positionInteractionId:'pending-position'})}\nreturn { createComponentInstanceFromNode, insertComponentInstanceFromBrowser, undoLocalHistory, redoLocalHistory };`)(context);
  return { ...api, fixture, nodes, data, state, localHistory, finalized, mirrored,positionEvents,assetsSourceRevisions,assetsPublications:()=>assetsPublications };
}

for (const operation of ['insertComponentInstanceFromBrowser', 'createComponentInstanceFromNode']) {
  test(`${operation}: one insert owns sibling normalization and one Undo removes the complete clone`, () => {
    const app = harness(), initialNodes = structuredClone(app.nodes);
    // Every imported destination root starts without normalized index/position,
    // so this executes real syncNodeRecord calls for all three siblings + clone.
    const id = app[operation]('assets-button-default');
    assert.deepEqual(app.positionEvents.slice(0, 3), ['cancel-ui', 'cancel-transaction', 'snapshot'], 'Position must retire before structural history captures its baseline');
    assert.ok(id); assert.equal(app.state.selectedId, id);
    const afterInsert = structuredClone(app.nodes), created = afterInsert.filter(node => !initialNodes.some(original => original.id === node.id));
    assert.equal(created.length, 2); assert.equal(created.find(node => node.id === id).symbolId, 'assets-button-default');
    assert.equal(created.find(node => node.id !== id).parentId, id);
    assert.equal(app.finalized.length, 1);
    assert.equal(app.assetsSourceRevisions.revision(),0,'Instance creation must not invalidate its unchanged source family');
    assert.equal(app.assetsPublications(),0,'Instance writes do not schedule source-catalog metadata work');
    assert.ok(app.mirrored.length >= 6, 'Real recursive cloning and sibling normalization writes must execute');
    assert.equal(app.localHistory.undo.length, 1, 'Sibling normalization must belong to the insertion snapshot, not add generic node history');
    assert.equal(app.localHistory.undo[0].historyDomain, 'layers-structure');
    assert.equal(app.undoLocalHistory(), true);
    assert.deepEqual(app.nodes, initialNodes, 'One Undo must remove root and child and restore pre-normalized siblings');
    assert.equal(app.localHistory.undo.length, 0); assert.equal(app.localHistory.redo.length, 1);
    assert.equal(app.redoLocalHistory(), true); assert.deepEqual(app.nodes, afterInsert, 'Redo preserves exact root/child IDs and normalized sibling records');
    assert.equal(app.localHistory.undo.length, 1); assert.equal(app.localHistory.redo.length, 0);
  });
}

test('history:false suppresses both cloning and destination sibling normalization for an enclosing command', () => {
  const app = harness();
  const id = app.createComponentInstanceFromNode('assets-button-icon', { history: false });
  assert.ok(id); assert.equal(app.finalized.length, 1); assert.ok(app.mirrored.length >= 6);
  assert.equal(app.localHistory.undo.length, 0); assert.equal(app.localHistory.redo.length, 0);
});

test('invalid source and native Alt-swap do not create insertion history or sibling writes', () => {
  const app = harness(), initial = structuredClone(app.nodes);
  assert.equal(app.insertComponentInstanceFromBrowser('missing'), null);
  assert.equal(app.createComponentInstanceFromNode('missing'), null);
  assert.equal(app.insertComponentInstanceFromBrowser('assets-button-icon', { swapSelected: true }), 'existing-instance');
  assert.deepEqual(app.nodes, initial); assert.equal(app.localHistory.undo.length, 0);
  assert.equal(app.mirrored.length, 0); assert.equal(app.finalized.length, 0);
});
