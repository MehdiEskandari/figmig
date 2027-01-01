import assert from 'node:assert/strict';
import test from 'node:test';
import { createSceneHierarchyModel } from '../apps/viewer_app/viewer-app/scene-hierarchy-model.js';
import { assertLayersFixture, assertPersistedHiddenTargets, createLayersFixture, LAYERS_FIXTURE_MARKER } from './editor-react-layers-capture.mjs';

test('Layers fixture enters the actual hierarchy model with mixed owners and Auto Layout display order', () => {
  const fixture = createLayersFixture(), nodes = new Map(fixture.nodes.map(node => [node.id, node]));
  const children = new Map();
  for (const node of fixture.nodes) { if (!children.has(node.parentId)) children.set(node.parentId, []); children.get(node.parentId).push(node.id); }
  const page = fixture.pages[0];
  const tree = createSceneHierarchyModel({ pageId: page.id, documentById: nodes, documentChildrenByParent: children,
    rootDocumentIds: [...page.topLevelIds].reverse(), localObjects: fixture.figmigEditorState.localObjects });
  assert.equal(tree.entry('local:layers-local-child').parentKey, 'document:frame-a');
  assert.equal(tree.entry('local:layers-local-frame').parentKey, '');
  assert.deepEqual(tree.displayChildKeys('document:frame-b'), ['document:layers-flow-a', 'document:layers-flow-b', 'document:layers-flow-c']);
  assert.ok(tree.childKeys('document:frame-a').includes('local:layers-local-child'));
  assert.equal(nodes.get('layers-instance').symbolId, 'layers-master');
  assert.equal(nodes.get('layers-instance').instanceOverrides[0].pathKey, 'layers-master-child');
  assert.equal(nodes.get('layers-master-child').name, 'Source child');
  assert.equal(nodes.get('layers-nested-instance').symbolId, 'layers-nested-master');
  assert.equal(fixture.meta.migration_fixture, LAYERS_FIXTURE_MARKER);
  assert.equal(new Set(fixture.nodes.map(node => node.id)).size, fixture.nodes.length);
  assert.ok(Object.values(fixture.imageMap).every(url => url.startsWith('data:')));
});

test('Layers mutation helper fails before requests for remote/live/unflagged contexts', async () => {
  const previousCapture = process.env.FIGMIG_EDITOR_LAYERS_CAPTURE, previousFocus = process.env.FIGMIG_EDITOR_FOCUS_CHECK;
  let requests = 0;
  const page = url => ({ url: () => url, request: { get: async () => { requests++; return { ok: () => true, json: async () => createLayersFixture() }; } } });
  try {
    delete process.env.FIGMIG_EDITOR_LAYERS_CAPTURE; delete process.env.FIGMIG_EDITOR_FOCUS_CHECK;
    await assert.rejects(assertLayersFixture(page('http://127.0.0.1:8123/design/?manifest=/fixture.json&audit=1')), /explicitly/);
    process.env.FIGMIG_EDITOR_LAYERS_CAPTURE = '1';
    for (const url of [
      'https://example.com/design/?manifest=/fixture.json&audit=1',
      'http://127.0.0.1:8123/design/?manifest=/fixture.json&audit=1&doc=live-id',
      'http://127.0.0.1:8123/design/?manifest=/jobs/private/manifest.json&audit=1',
      'http://127.0.0.1:8123/design/?manifest=/fixture.json&audit=1&branch-id=live-branch',
      'http://127.0.0.1:8123/design/?manifest=/fixture.json',
    ]) await assert.rejects(assertLayersFixture(page(url)));
    assert.equal(requests, 0);
    await assertLayersFixture(page('http://127.0.0.1:8123/design/?manifest=/layers-fixture.json&audit=1'));
    assert.equal(requests, 1);
    const wrongFixture = page('http://127.0.0.1:8123/design/?manifest=/fixture.json&audit=1');
    wrongFixture.request.get = async () => ({ ok: () => true, json: async () => ({ sourceFile: 'A real file' }) });
    await assert.rejects(assertLayersFixture(wrongFixture));
  } finally {
    if (previousCapture === undefined) delete process.env.FIGMIG_EDITOR_LAYERS_CAPTURE; else process.env.FIGMIG_EDITOR_LAYERS_CAPTURE = previousCapture;
    if (previousFocus === undefined) delete process.env.FIGMIG_EDITOR_FOCUS_CHECK; else process.env.FIGMIG_EDITOR_FOCUS_CHECK = previousFocus;
  }
});

test('Production selection evidence requires both native document delta and local record to change', () => {
  const targets = { documents: ['imported'], locals: ['local'] };
  const scene = { documentState: { updatedNodes: [{ id: 'imported', visible: false }] }, localObjects: [{ id: 'local', visible: false }] };
  assertPersistedHiddenTargets(scene, targets);
  assert.throws(() => assertPersistedHiddenTargets({ ...scene, documentState: null }, targets), /Imported imported/);
  assert.throws(() => assertPersistedHiddenTargets({ ...scene, localObjects: [{ id: 'local', visible: true }] }, targets), /Local local/);
  assert.throws(() => assertPersistedHiddenTargets({ ...scene, localObjects: [] }, targets), /Local local/);
});
