import assert from 'node:assert/strict';
import test from 'node:test';
import { createNodeTypeUtils } from '../apps/viewer_app/viewer-app/node-type-utils.js';
import { assetComponentSearchResults } from '../apps/viewer_app/viewer-app/assets-component-search.js';
import { compactPersistedNodeRecord } from '../apps/viewer_app/viewer-app/persisted-node-delta.js';
import { assertAssetsFixture, assertAssetsInsertion, createAssetsFixture, materializeAssetsNodes, ASSETS_FIXTURE_MARKER } from './editor-react-assets-capture.mjs';

test('Assets fixture contains a native component family, real variants, standalone masters, cross-page instance and valid transforms', () => {
  const fixture = createAssetsFixture(), nodes = new Map(fixture.nodes.map(node => [node.id, node]));
  const children = new Map();
  for (const node of nodes.values()) { if (!children.has(node.parentId)) children.set(node.parentId, []); children.get(node.parentId).push(node.id); }
  const types = createNodeTypeUtils({ nodeById: nodes, childrenById: children, state: {} });
  assert.equal(fixture.meta.migration_fixture, ASSETS_FIXTURE_MARKER);
  assert.equal(nodes.size, fixture.nodes.length); assert.equal(fixture.pages.length, 2);
  const set = nodes.get('assets-button-set');
  assert.equal(types.isComponentSetNode(set), true);
  const variants = children.get(set.id).filter(id => types.isVariantNode(nodes.get(id)));
  assert.deepEqual(variants, ['assets-button-default', 'assets-button-pressed']);
  assert.deepEqual(set.componentPropDefs.map(prop => prop.name), ['State', 'Size']);
  assert.equal(nodes.get('assets-existing-instance').symbolId, 'assets-badge');
  for (const id of ['assets-button-icon', 'assets-badge']) {
    assert.equal(nodes.get(id).type, 'SYMBOL'); assert.equal(types.isVariantNode(nodes.get(id)), false);
  }
  for (const node of nodes.values()) {
    const parent = nodes.get(node.parentId);
    assert.ok(parent || fixture.pages.some(page => page.id === node.parentId));
    assert.equal(node.x, (parent?.x || 0) + node.localTransform.m02);
    assert.equal(node.y, (parent?.y || 0) + node.localTransform.m12);
    assert.equal(node.childCount, (children.get(node.id) || []).length);
  }
  const entries = [
    { kind: 'set', nodeId: set.id, name: set.name, pageName: 'Asset Sources', propNames: ['State', 'Size'], variantIds: variants,
      searchText: 'button asset sources state size state=default size=small state=pressed size=large' },
    { kind: 'standalone', nodeId: 'assets-button-icon', name: 'Button Icon', pageName: 'Asset Sources' },
    { kind: 'standalone', nodeId: 'assets-badge', name: 'Badge <safe> & فارسی', pageName: 'Asset Sources' },
  ];
  assert.deepEqual(assetComponentSearchResults(entries, 'Buttons').map(entry => entry.nodeId), ['assets-button-set', 'assets-button-icon']);
  assert.deepEqual(assetComponentSearchResults(entries, 'Pressed Large').map(entry => entry.nodeId), ['assets-button-set']);
  assert.equal(assetComponentSearchResults(entries, 'Buttons')[0].insertNodeId, 'assets-button-default');
  assert.deepEqual(assetComponentSearchResults(entries, 'no-assets-fixture-match'), []);
});

test('Assets helper fails closed before requests on remote, unflagged, non-audit or real document contexts', async () => {
  const previousCapture = process.env.FIGMIG_EDITOR_ASSETS_CAPTURE, previousFocus = process.env.FIGMIG_EDITOR_FOCUS_CHECK;
  let requests = 0;
  const page = url => ({ url: () => url, request: { get: async () => { requests++; return { ok: () => true, json: async () => createAssetsFixture() }; } } });
  try {
    delete process.env.FIGMIG_EDITOR_ASSETS_CAPTURE; delete process.env.FIGMIG_EDITOR_FOCUS_CHECK;
    await assert.rejects(assertAssetsFixture(page('http://127.0.0.1:8123/design/?manifest=/fixture.json&audit=1')), /explicitly/);
    process.env.FIGMIG_EDITOR_ASSETS_CAPTURE = '1';
    for (const url of [
      'https://example.com/design/?manifest=/fixture.json&audit=1',
      'http://127.0.0.1:8123/design/?manifest=/fixture.json&audit=1&doc=real-document',
      'http://127.0.0.1:8123/design/?manifest=/fixture.json&audit=1&branch-id=real-branch',
      'http://127.0.0.1:8123/design/?manifest=/fixture.json&audit=1&version-id=real-version',
      'http://127.0.0.1:8123/design/?manifest=/jobs/real-job/manifest.json&audit=1',
      'http://127.0.0.1:8123/design/?manifest=/fixture.json',
    ]) await assert.rejects(assertAssetsFixture(page(url)));
    assert.equal(requests, 0);
    await assertAssetsFixture(page('http://127.0.0.1:8123/design/?manifest=/assets-fixture.json&audit=1'));
    assert.equal(requests, 1);
    const realFile = page('http://127.0.0.1:8123/design/?manifest=/fixture.json&audit=1');
    realFile.request.get = async () => ({ ok: () => true, json: async () => ({ sourceFile: 'A real file' }) });
    await assert.rejects(assertAssetsFixture(realFile));
  } finally {
    if (previousCapture === undefined) delete process.env.FIGMIG_EDITOR_ASSETS_CAPTURE; else process.env.FIGMIG_EDITOR_ASSETS_CAPTURE = previousCapture;
    if (previousFocus === undefined) delete process.env.FIGMIG_EDITOR_FOCUS_CHECK; else process.env.FIGMIG_EDITOR_FOCUS_CHECK = previousFocus;
  }
});

test('Assets evidence expands actual compact persistence deltas, removals and whole-record replacements', () => {
  const fixture = createAssetsFixture(), original = fixture.nodes.find(node => node.id === 'assets-existing-instance');
  const swapped = { ...original, symbolId: 'assets-button-icon' }; delete swapped.kind;
  const compact = compactPersistedNodeRecord(original, swapped);
  const scene = { documentState: { updatedNodes: [compact], removedNodeIds: ['frame-b'], addedNodes: [{ id: 'new-record', type: 'RECTANGLE' }] } };
  const materialized = materializeAssetsNodes(fixture, scene);
  assert.deepEqual(materialized.get(original.id), swapped); assert.equal(materialized.has('frame-b'), false);
  assert.deepEqual(materialized.get('new-record'), { id: 'new-record', type: 'RECTANGLE' });
  assert.equal(materializeAssetsNodes(fixture, { documentState: { updatedNodes: [{ id: original.id, type: 'INSTANCE', symbolId: 'assets-button-icon' }] } }).get(original.id).width, undefined);
  assert.equal(original.kind, 'INSTANCE'); assert.equal(original.symbolId, 'assets-badge');
  assert.throws(() => materializeAssetsNodes(fixture, { documentState: { addedNodes: [{ id: original.id }] } }), /must be new/);
});

test('Assets insertion evidence rejects selection-only, missing-child, duplicate-root, unrelated-node and wrong-position claims', () => {
  const fixture = createAssetsFixture(), source = fixture.nodes.find(node => node.id === 'assets-button-icon');
  const sourceChild = fixture.nodes.find(node => node.parentId === source.id);
  const root = { ...structuredClone(source), id: 'inserted', type: 'INSTANCE', symbolId: source.id, parentId: 'page-1', pageId: 'page-1', x: 100, y: 100,
    localTransform: { m00: 1, m01: 0, m02: 100, m10: 0, m11: 1, m12: 100 } };
  const child = { ...structuredClone(sourceChild), id: 'inserted-child', parentId: root.id, pageId: 'page-1', x: 120, y: 120 };
  const scene = { version: 4, documentState: { addedNodes: [root, child] } };
  const options = { sourceId: source.id, previousIds: fixture.nodes.map(node => node.id), worldPoint: { worldX: 132, worldY: 132 } };
  assert.deepEqual(assertAssetsInsertion(fixture, scene, options).addedIds, ['inserted', 'inserted-child']);
  assert.throws(() => assertAssetsInsertion(fixture, null, options), /persistence owner/);
  assert.throws(() => assertAssetsInsertion(fixture, { version: 4, documentState: null }, options), /exactly one root/);
  assert.throws(() => assertAssetsInsertion(fixture, { ...scene, documentState: { addedNodes: [root] } }, options), /complete source branch/);
  assert.throws(() => assertAssetsInsertion(fixture, { ...scene, documentState: { addedNodes: [root, child, { ...root, id: 'extra-instance' }] } }, options), /exactly one root/);
  assert.throws(() => assertAssetsInsertion(fixture, { ...scene, documentState: { addedNodes: [root, child, { id: 'unrelated', parentId: 'page-1', type: 'RECTANGLE' }] } }, options), /unrelated nodes/);
  assert.throws(() => assertAssetsInsertion(fixture, scene, { ...options, worldPoint: { worldX: 532, worldY: 132 } }), /canvas X/);
});
