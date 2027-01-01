import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { createNodeTypeUtils } from '../apps/viewer_app/viewer-app/node-type-utils.js';
import { compactPersistedNodeRecord } from '../apps/viewer_app/viewer-app/persisted-node-delta.js';
import { assertContextMenuFixture, createContextMenuFixture, materializeContextMenuNodes, installContextMenuFixtureClipboard, contextMenuCaptureError, CONTEXT_MENU_FIXTURE_SESSION, CONTEXT_MENU_FIXTURE_NAME, CONTEXT_MENU_FIXTURE_MARKER } from './editor-react-context-menu-capture.mjs';

test('context fixture supplies genuine document/component/local/virtual owners with valid transforms and private marker', () => {
  const fixture = createContextMenuFixture(), nodes = new Map(fixture.nodes.map(node => [node.id, node])), children = new Map();
  for (const node of nodes.values()) { if (!children.has(node.parentId)) children.set(node.parentId, []); children.get(node.parentId).push(node.id); }
  const types = createNodeTypeUtils({ nodeById: nodes, childrenById: children, state: {} });
  assert.equal(fixture.sourceFile, CONTEXT_MENU_FIXTURE_NAME); assert.equal(fixture.meta.migration_fixture, CONTEXT_MENU_FIXTURE_MARKER);
  assert.equal(nodes.size, fixture.nodes.length); assert.equal(fixture.pages.length, 3);
  assert.deepEqual(fixture.pages.find(page => page.id === 'context-destination').topLevelIds, []);
  assert.equal(types.isComponentSetNode(nodes.get('context-set')), true);
  assert.equal(types.isVariantNode(nodes.get('context-variant-a')), true);
  const instance = nodes.get('context-instance'); assert.equal(instance.symbolId, 'context-master'); assert.equal(nodes.get(instance.symbolId).type, 'SYMBOL');
  assert.equal(instance.componentPropAssignments[0].defId, nodes.get(instance.symbolId).componentPropDefs[0].id);
  assert.ok(nodes.has(instance.instanceOverrides[0].path[0]));
  assert.equal(fixture.nodes.some(node => node.id.startsWith('layer-virtual:')), false, 'Virtual nodes are expanded natively, never injected into a fixture');
  assert.equal(nodes.get('frame-b').devModeReady, true);
  for (const node of nodes.values()) {
    const parent = nodes.get(node.parentId); assert.ok(parent || fixture.pages.some(page => page.id === node.parentId));
    assert.equal(node.x, (parent?.x || 0) + node.localTransform.m02); assert.equal(node.y, (parent?.y || 0) + node.localTransform.m12);
    assert.equal(node.childCount, (children.get(node.id) || []).length);
  }
  assert.equal(fixture.figmigEditorState.version, 4); assert.deepEqual(fixture.figmigEditorState.localObjects.map(item => item.kind), ['rectangle', 'frame']);
  assert.equal(fixture.figmigEditorState.fileName, fixture.sourceFile);
});

test('context capture rejects unflagged, non-loopback, real-document, branch and version inputs before any request', async () => {
  const previousCapture = process.env.FIGMIG_EDITOR_CONTEXT_MENU_CAPTURE, previousFocus = process.env.FIGMIG_EDITOR_FOCUS_CHECK;
  let requests = 0;
  const page = url => ({ url: () => url, request: { get: async () => { requests++; return { ok: () => true, json: async () => createContextMenuFixture() }; } } });
  try {
    delete process.env.FIGMIG_EDITOR_CONTEXT_MENU_CAPTURE; delete process.env.FIGMIG_EDITOR_FOCUS_CHECK;
    await assert.rejects(assertContextMenuFixture(page('http://127.0.0.1:8123/design/?manifest=/fixture.json&audit=1')), /explicitly/);
    process.env.FIGMIG_EDITOR_CONTEXT_MENU_CAPTURE = '1';
    for (const url of [
      'https://example.com/design/?manifest=/fixture.json&audit=1', 'http://127.0.0.1.evil.test/design/?manifest=/fixture.json&audit=1',
      'https://127.0.0.1/design/?manifest=/fixture.json&audit=1', 'http://127.0.0.1:8123/design/?manifest=/fixture.json',
      'http://127.0.0.1:8123/files/?manifest=/fixture.json&audit=1', 'http://127.0.0.1:8123/design/?manifest=/jobs/real/manifest.json&audit=1',
      'http://127.0.0.1:8123/design/?manifest=https://other.test/fixture.json&audit=1',
      ...['doc', 'branch-id', 'version-id'].map(key => `http://127.0.0.1:8123/design/?manifest=/fixture.json&audit=1&${key}=real`),
    ]) await assert.rejects(assertContextMenuFixture(page(url)));
    assert.equal(requests, 0);
    await assertContextMenuFixture(page('http://127.0.0.1:8123/design/?manifest=/context-menu-fixture.json&audit=1')); assert.equal(requests, 1);
    delete process.env.FIGMIG_EDITOR_CONTEXT_MENU_CAPTURE; process.env.FIGMIG_EDITOR_FOCUS_CHECK = 'context-menu';
    await assertContextMenuFixture(page('http://localhost:8123/design/?manifest=/fixture.json&audit=1'));
    const incorrect = page('http://localhost:8123/design/?manifest=/fixture.json&audit=1');
    incorrect.request.get = async () => ({ ok: () => true, json: async () => ({ ...createContextMenuFixture(), meta: { migration_fixture: 'other' } }) });
    await assert.rejects(assertContextMenuFixture(incorrect));
    incorrect.request.get = async () => ({ ok: () => false }); await assert.rejects(assertContextMenuFixture(incorrect));
  } finally {
    if (previousCapture === undefined) delete process.env.FIGMIG_EDITOR_CONTEXT_MENU_CAPTURE; else process.env.FIGMIG_EDITOR_CONTEXT_MENU_CAPTURE = previousCapture;
    if (previousFocus === undefined) delete process.env.FIGMIG_EDITOR_FOCUS_CHECK; else process.env.FIGMIG_EDITOR_FOCUS_CHECK = previousFocus;
  }
});

test('context history evidence expands real compact deletions/replacements and rejects phantom owners', () => {
  const fixture = createContextMenuFixture(), original = fixture.nodes.find(node => node.id === 'context-instance');
  const reset = { ...original }; delete reset.instanceOverrides; delete reset.componentPropAssignments;
  const delta = compactPersistedNodeRecord(original, reset);
  const result = materializeContextMenuNodes(fixture, { documentState: { updatedNodes: [delta], removedNodeIds: ['context-shape-a'], addedNodes: [{ id: 'new-native-node', type: 'FRAME' }] } });
  assert.deepEqual(result.get(original.id), reset); assert.equal(result.has('context-shape-a'), false); assert.deepEqual(result.get('new-native-node'), { id: 'new-native-node', type: 'FRAME' });
  assert.deepEqual(materializeContextMenuNodes(fixture, { documentState: { updatedNodes: [{ id: original.id, type: 'INSTANCE' }] } }).get(original.id), { id: original.id, type: 'INSTANCE' });
  assert.ok(original.instanceOverrides.length); assert.throws(() => materializeContextMenuNodes(fixture, { documentState: { addedNodes: [original] } }), /must be new/);
  assert.throws(() => materializeContextMenuNodes(fixture, { documentState: { updatedNodes: [{ id: 'not-in-fixture' }] } }), /must exist/);
});

function clipboardHarness({ url = 'http://127.0.0.1:8123/design/?manifest=/context-menu-fixture.json&audit=1', marker = CONTEXT_MENU_FIXTURE_MARKER } = {}) {
  let systemReads = 0, systemWrites = 0;
  const system = { readText() { systemReads++; throw Error('System clipboard read'); }, writeText() { systemWrites++; throw Error('System clipboard write'); } };
  const navigator = { clipboard: system }, window = {}, document = { activeElement: { value: 'Private fallback' }, execCommand() { systemWrites++; throw Error('System clipboard fallback'); } };
  const context = vm.createContext({ URL, location: { href: url }, navigator, document, window, sessionStorage: { getItem: key => key === CONTEXT_MENU_FIXTURE_SESSION ? marker : null } });
  vm.runInContext(`(${installContextMenuFixtureClipboard.toString()})(${JSON.stringify({ marker: CONTEXT_MENU_FIXTURE_MARKER, sessionKey: CONTEXT_MENU_FIXTURE_SESSION })})`, context);
  return { navigator, document, window, system, reads: () => systemReads, writes: () => systemWrites };
}

test('clipboard fixture service requires both private URL and live session marker, leaving other sessions untouched', () => {
  for (const options of [{ marker: null }, { marker: 'other' },
    ...['https://example.com/design/?manifest=/context-menu-fixture.json&audit=1',
      'https://localhost/design/?manifest=/context-menu-fixture.json&audit=1',
      'http://localhost/context-menu-fixture.json', 'http://localhost/design/?manifest=/context-menu-fixture.json',
      'http://localhost/design/?manifest=/jobs/real/manifest.json&audit=1',
      ...['doc', 'branch-id', 'version-id'].map(key => `http://localhost/design/?manifest=/context-menu-fixture.json&audit=1&${key}=real`),
    ].map(url => ({ url }))]) {
    const h = clipboardHarness(options); assert.equal(h.navigator.clipboard, h.system); assert.equal(h.window.__editorContextMenuFixture, undefined); assert.equal(h.reads(), 0); assert.equal(h.writes(), 0);
  }
});

test('private clipboard records exact native command payload and count without reading or writing system clipboard', async () => {
  const h = clipboardHarness(), fixture = h.window.__editorContextMenuFixture;
  assert.equal(await h.navigator.clipboard.readText(), ''); assert.equal(fixture.clipboard.length, 0);
  await h.navigator.clipboard.writeText('width: 110px;\nheight: 75px;'); await h.navigator.clipboard.writeText('context-variant-a');
  assert.equal(fixture.clipboard.length, 2); assert.equal(fixture.clipboard[0], 'width: 110px;\nheight: 75px;');
  assert.equal(await h.navigator.clipboard.readText(), 'context-variant-a'); assert.equal(h.reads(), 0); assert.equal(h.writes(), 0);
});

test('private clipboard can hold and release an actual write without dispatching a duplicate', async () => {
  const h = clipboardHarness(), fixture = h.window.__editorContextMenuFixture;
  fixture.holdWrites = true;
  let settled = false;
  const pending = h.navigator.clipboard.writeText('width: 110px;').then(() => { settled = true; });
  await Promise.resolve();
  assert.equal(settled, false); assert.equal(fixture.clipboard.length, 1);
  assert.equal(fixture.clipboard[0], 'width: 110px;');
  fixture.releaseWrites(); await pending;
  assert.equal(settled, true); assert.equal(fixture.holdWrites, false);
  assert.equal(fixture.clipboard.length, 1); assert.equal(h.reads(), 0); assert.equal(h.writes(), 0);
});

test('rejected private writes and deprecated copy fallback never access the system clipboard', async () => {
  const h = clipboardHarness(), fixture = h.window.__editorContextMenuFixture;
  fixture.holdWrites = true;
  const rejected = assert.rejects(h.navigator.clipboard.writeText('private CSS'), /Private fixture clipboard rejection/);
  fixture.rejectWrites(); await rejected;
  assert.equal(fixture.clipboard.length, 1); assert.equal(h.document.execCommand('copy'), true);
  assert.equal(fixture.fallbackCopies.length, 1); assert.equal(fixture.fallbackCopies[0], 'Private fallback');
  assert.equal(h.reads(), 0); assert.equal(h.writes(), 0);
});

test('failure diagnostics preserve original/cleanup messages and bounded stack text', () => {
  const original = new Error('Original initialization cause'); original.stack = `Error: Original initialization cause\n${'frame\n'.repeat(3000)}`;
  const detail = contextMenuCaptureError(original, 'fixture preparation'); assert.match(detail, /fixture preparation/); assert.match(detail, /Original initialization cause/); assert.ok(detail.length < 5150);
  const cleanup = contextMenuCaptureError(new Error('Storage restore failure'), 'cleanup restore private storage');
  assert.match(cleanup, /cleanup restore private storage/); assert.match(cleanup, /Storage restore failure/);
});
