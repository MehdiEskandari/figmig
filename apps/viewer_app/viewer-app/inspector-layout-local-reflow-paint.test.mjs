import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { parseAst } from 'rolldown/parseAst';
import { adaptCommittedLocalObjectToDocumentSceneNode } from './local-document-scene-adapter.js';
import { parseSceneNodeKey } from './scene-hierarchy-model.js';

// Execute installed native live-preview owners. No DOM paint is simulated:
// these assertions pin the actual source records and bounds handed to the SVG
// owner, while the private browser helper verifies its resulting pixels.
const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const declarations = new Map();
const names = new Set([
  'refreshBranchDocumentPreviewSceneNodeGeometry', 'buildBranchDocumentPreviewSceneNodes',
  'sceneNodeBelongsToPreviewBranch', 'sceneNodeSortOrder', 'documentSceneNodesFromIndex',
  'interactiveInspectorLayoutPreviewSourceId', 'interactiveInspectorLayoutPreviewOwnerId',
  'interactiveInspectorLayoutPreviewPlan', 'intersectRects',
]);
function visit(node) {
  if (!node || typeof node !== 'object') return;
  if (node.type === 'FunctionDeclaration' && names.has(node.id?.name)) declarations.set(node.id.name, source.slice(node.start, node.end));
  for (const value of Object.values(node)) {
    if (Array.isArray(value)) value.forEach(visit);
    else if (value && typeof value === 'object') visit(value);
  }
}
visit(parseAst(source));
const rect = node => node && ({ x: node.x, y: node.y, width: node.width, height: node.height });
const normalized = value => value && ({ x: value.x, y: value.y, w: value.width ?? value.w, h: value.height ?? value.h });

function harness() {
  const page = { id: 'page' };
  const root = { id: 'root', pageId: page.id, type: 'FRAME', x: 30, y: 30, width: 880, height: 680 };
  const child = { id: 'gold', pageId: page.id, parentId: root.id, type: 'RECTANGLE', x: 38, y: 68, width: 28, height: 24 };
  const local = { id: 'green', pageId: page.id, parentId: root.id, parentOwner: 'document', kind: 'rectangle',
    x: 128, y: 68, width: 28, height: 24, fills: [{ type: 'SOLID', color: '#85C899' }] };
  const clip = { x: 30, y: 30, width: 880, height: 680 };
  const state = { pageId: page.id, localObjects: [local], inspectorMutationPreview: { kind: 'layout', nodeId: root.id, interactionId: 'layout:one' } };
  const nodes = new Map([[root.id, root], [child.id, child]]);
  const documentScene = (node, order) => ({ id: `renderable:${node.id}`, sourceId: node.id, sourceNode: node,
    interactionSourceId: node.id, sortOrder: order, renderClass: 'paintedBox', worldBounds: rect(node), visibleWorldBounds: rect(node) });
  const localScene = adaptCommittedLocalObjectToDocumentSceneNode(local, { pageId: page.id, parentOwner: 'document', sortOrder: 9, resolveWorldBounds: rect });
  localScene.sourceNode = { ...localScene.sourceNode, inheritedClipRects: [clip] };
  const scenes = [documentScene(root, 2), documentScene(child, 7), localScene];
  const adaptCalls = [];
  const env = {
    state, nodeById: nodes, currentDocumentSceneNodes: scenes, currentDocumentSceneNodeById: null,
    currentPage: () => page, activeInspectorPreviewNode: () => nodes.get(root.id),
    localObjectForId: id => state.localObjects.find(item => item.id === id) || null,
    worldRectForItem: rect, parseSceneNodeKey, roundMetric: value => Math.round(value * 1000) / 1000,
    adaptCommittedLocalObjectToDocumentSceneNode: (item, options) => {
      adaptCalls.push({ item, options });return adaptCommittedLocalObjectToDocumentSceneNode(item, options);
    },
    visibleRectForNode: rect, displayRectForNode: rect, clipRectFromNode: () => null,
    sceneDocumentInheritedWorldRect: (_node, bounds) => bounds,
    documentRenderClass: () => 'paintedBox',
    sceneSourceNodeById: id => scenes.find(scene => scene.sourceId === id)?.sourceNode || null,
    buildPageRenderableDocumentSceneNodes: () => { throw new Error('Retained scene must be used between canonical renders'); },
    collectBranchNodeIds: () => [root.id, child.id], branchPreviewRequiresFullDocument: () => false,
    normalizedRenderRect: normalized, selectionChromeRectForNode: rect,
    intrinsicInspectorAppearanceOpacitySceneNodes: value => value,
    documentSceneNodeWorldRect: scene => scene.worldBounds,
    sceneNodeEffectiveVisibleBounds: scene => scene.visibleWorldBounds,
    pageBounds: () => ({ x: 0, y: 0, width: 1000, height: 800 }), selectionTrail: () => [],
  };
  for (const name of names) {
    assert.ok(declarations.has(name), `Actual native ${name}`);
    env[name] = Function('env', `with(env){return (${declarations.get(name)});}`)(env);
  }
  const move = y => {
    nodes.set(child.id, { ...nodes.get(child.id), y });
    state.localObjects = [{ ...state.localObjects[0], y }];
  };
  return { env, state, nodes, page, scenes, localScene, clip, adaptCalls, move };
}

test('actual live Layout branch refresh updates document and scene-painted local neighbors from the same canonical batch', () => {
  const h = harness();h.move(92);
  const plan = h.env.interactiveInspectorLayoutPreviewPlan();
  assert.ok(plan);
  const gold = plan.sceneNodes.find(scene => scene.sourceId === 'gold');
  const green = plan.sceneNodes.find(scene => scene.sourceId === 'local:green');
  assert.equal(gold.sourceNode.y, 92);
  assert.equal(green.sourceNode.y, 92, 'scene-painted local source must not reuse y68 from previous canonical frame');
  assert.equal(green.worldBounds.y, 92);
  assert.equal(green.visibleWorldBounds.y, 92);
  assert.equal(plan.entries.find(entry => entry.sourceId === 'local:green').y, 92);
  assert.equal(green.sourceOwner, 'local');assert.equal(green.sourceLocalObjectId, 'green');
  assert.equal(green.parentOwner, 'document');assert.equal(green.parentSceneKey, 'document:root');
  assert.deepEqual(green.sourceNode.inheritedClipRects, [h.clip]);
  assert.deepEqual(green.sourceNode.fills, h.state.localObjects[0].fills);
  assert.deepEqual(plan.sceneNodes.map(scene => scene.previewSourceSortOrder), [2, 7, 9]);
  assert.equal(h.localScene.sourceNode.y, 68, 'the immutable committed scene is not mutated by a transient plan');
});

test('successive acknowledged samples and restored cancel records refresh local geometry without changing retained preview identity', () => {
  const h = harness();const initial = h.env.interactiveInspectorLayoutPreviewPlan();
  const ids = initial.sceneNodes.map(scene => scene.previewOwnerId);
  for (const [phase, y] of [['update', 80], ['update', 92], ['commit', 92], ['cancel-restore', 68]]) {
    h.move(y);
    const plan = h.env.interactiveInspectorLayoutPreviewPlan();
    assert.deepEqual(plan.sceneNodes.map(scene => scene.previewOwnerId), ids, phase);
    assert.equal(plan.entries.find(entry => entry.sourceId === 'local:green').y, y, phase);
    assert.equal(plan.entries.find(entry => entry.sourceId === 'gold').y, y, phase);
  }
  h.state.inspectorMutationPreview = null;
  const count = h.adaptCalls.length;
  assert.equal(h.env.interactiveInspectorLayoutPreviewPlan(), null);
  assert.equal(h.adaptCalls.length, count, 'retired layout owner does not read/adapt local records');
});

test('non-live branch reads and expanded virtual document owners retain existing geometry and ordering', () => {
  const h = harness();h.move(92);
  const ordinary = h.env.buildBranchDocumentPreviewSceneNodes(h.page, new Set(['root', 'gold']));
  assert.equal(ordinary.find(scene => scene.sourceId === 'local:green').sourceNode.y, 68);
  assert.equal(h.adaptCalls.length, 0);
  const virtual = { id: 'expanded', sourceId: 'instance:virtual', sortOrder: 11,
    sourceNode: { id: 'instance:virtual', parentId: 'root', originInstanceId: 'root', x: 10, y: 15, width: 20, height: 25 },
    worldBounds: { x: 10, y: 15, width: 20, height: 25 } };
  assert.equal(h.env.refreshBranchDocumentPreviewSceneNodeGeometry(virtual), virtual);
});


test('fresh local paint keeps full geometry while visible bounds intersect the retained inherited clip', () => {
  const h = harness(), clip = { x: 120, y: 90, width: 20, height: 10 };
  h.localScene.sourceNode.inheritedClipRects = [clip];
  h.move(92);
  const refreshed = h.env.refreshBranchDocumentPreviewSceneNodeGeometry(h.localScene);
  assert.deepEqual(refreshed.worldBounds, { x: 128, y: 92, width: 28, height: 24 });
  assert.deepEqual(refreshed.visibleWorldBounds, { x: 128, y: 92, width: 12, height: 8 });
  assert.deepEqual(refreshed.sourceNode.inheritedClipRects, [clip]);
  assert.equal(refreshed.id, h.localScene.id);
  assert.equal(refreshed.sortOrder, h.localScene.sortOrder);
  assert.equal(refreshed.interactionSourceId, h.localScene.interactionSourceId);
});
