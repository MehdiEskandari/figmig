import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  createInspectorLayoutFixture, inspectorLayoutFixtureUrl, assertInspectorLayoutFixture,
  materializeInspectorLayoutRecords, INSPECTOR_LAYOUT_UNCAPTURED,
} from './editor-react-inspector-layout-capture.mjs';
import { normalizeGridTracksForNode } from '../apps/viewer_app/viewer-app/grid-track-utils.js';
import { computeAutoLayoutReflow, resolveAutoLayoutSpec } from '../apps/viewer_app/viewer-app/auto-layout-reflow-utils.js';
import { autoLayoutLooseSelectionPlan } from '../apps/viewer_app/viewer-app/auto-layout-command-capability.js';
import { isTextOnPathNode, textOnPathData } from '../apps/viewer_app/viewer-app/text-on-path-utils.js';
import { createLocalObjectRecordUtils } from '../apps/viewer_app/viewer-app/local-object-record-utils.js';
import { inspectorLayoutFrameBackgroundPoint } from './editor-react-inspector-layout-paint.mjs';

const href = 'http://127.0.0.1:8123/design/?manifest=/inspector-layout-fixture.json&audit=1';

test('frame paint probe excludes corner chrome after a narrow variable binding without relaxing pixel colors', () => {
  const narrow = { x: 323, y: 379, width: 72 * 1.13, height: 120 * 1.13 };
  assert.ok(narrow.width * .03 < 4, 'The old percentage probe crossed the selection handle');
  assert.deepEqual(inspectorLayoutFrameBackgroundPoint(narrow), { x: 331, y: 387 });
  assert.deepEqual(inspectorLayoutFrameBackgroundPoint({ x: 320, y: 80, width: 400, height: 300 }), { x: 332, y: 89 });
  assert.throws(() => inspectorLayoutFrameBackgroundPoint({ x: 0, y: 0, width: 8, height: 100 }));
});
const index = fixture => new Map(fixture.nodes.map(node => [node.id, node]));
const children = fixture => {
  const result = new Map();
  for (const node of fixture.nodes) result.set(node.parentId, [...result.get(node.parentId) || [], node.id]);
  return result;
};

test('Layout fixture is deterministic with coherent document transforms, pages and unique native IDs', () => {
  const fixture = createInspectorLayoutFixture(), nodes = index(fixture);
  assert.deepEqual(fixture, createInspectorLayoutFixture());
  assert.equal(nodes.size, fixture.nodes.length);
  assert.equal(fixture.pages.length, 2);
  assert.deepEqual(fixture.imageMap, {});
  for (const node of fixture.nodes) {
    const parent = nodes.get(node.parentId);
    assert.ok(fixture.pages.some(page => page.id === node.pageId));
    assert.equal(node.x, (parent?.x || 0) + node.localTransform.m02);
    assert.equal(node.y, (parent?.y || 0) + node.localTransform.m12);
    assert.equal(node.absoluteTransform.m02, node.x);
    assert.equal(node.absoluteTransform.m12, node.y);
    assert.equal(node.childCount, fixture.nodes.filter(child => child.parentId === node.id).length);
  }
  for (const page of fixture.pages) {
    assert.equal(page.nodeCount, fixture.nodes.filter(node => node.pageId === page.id).length);
    assert.deepEqual(page.topLevelIds, fixture.nodes.filter(node => node.parentId === page.id).map(node => node.id));
  }
});

test('actual Auto Layout solver moves the fixture flow sibling for a gap edit and preserves the absolute child', () => {
  const fixture = createInspectorLayoutFixture(), nodes = index(fixture), byParent = children(fixture);
  const original = structuredClone(fixture), parent = nodes.get('layout-auto');
  const draft = { ...parent, itemSpacing: 28 };
  const result = computeAutoLayoutReflow({
    rootKey: parent.id, rootDraft: draft,
    getRecord: id => nodes.get(id), getChildKeys: id => byParent.get(id) || [],
    resolveLayout: resolveAutoLayoutSpec, isVisible: node => node.visible !== false, includeAncestors: false,
  });
  assert.equal(result.drafts.get('layout-flow-b').x, nodes.get('layout-flow-b').x + 12);
  const absolute = result.drafts.get('layout-absolute') || nodes.get('layout-absolute');
  for (const key of ['x', 'y', 'width', 'height']) assert.equal(absolute[key], nodes.get('layout-absolute')[key]);
  assert.deepEqual(fixture, original, 'fixture inspection and native planning are read-only');
});

test('the actual native loose-selection planner accepts fixture peers and creates a horizontal wrapper plan', () => {
  const fixture = createInspectorLayoutFixture();
  const plan = autoLayoutLooseSelectionPlan({ nodeById: index(fixture), childrenById: children(fixture), selectedIds: ['layout-a', 'layout-b'] });
  assert.equal(plan.valid, true);
  assert.equal(plan.parentId, 'layout-frame');
  assert.equal(plan.layoutMode, 'HORIZONTAL');
  assert.deepEqual(plan.memberIds, ['layout-a', 'layout-b']);
  assert.equal(plan.itemSpacing, 56);
});

test('Grid uses native stable tracks and text-on-path uses a recognized real path, not route-only flags', () => {
  const fixture = createInspectorLayoutFixture(), nodes = index(fixture), grid = nodes.get('layout-grid');
  assert.deepEqual(normalizeGridTracksForNode(grid, 'column').map(track => [track.id, track.mode, track.value]), [
    ['layout-column-a', 'FIXED', 100], ['layout-column-b', 'FILL', 1],
  ]);
  assert.deepEqual(normalizeGridTracksForNode(grid, 'row').map(track => track.id), ['layout-row-a', 'layout-row-b']);
  assert.equal(nodes.get('layout-grid-c').gridRow, 2);
  assert.equal(isTextOnPathNode(nodes.get('layout-text-path')), true);
  assert.equal(textOnPathData(nodes.get('layout-text-path')), 'M 0 42 C 50 0 150 0 200 42');
  assert.equal(isTextOnPathNode(nodes.get('layout-text')), false);
  assert.equal(nodes.get('layout-text').width, 180.5);
  assert.equal(nodes.get('layout-text-peer').width, 220.75);
});

test('portable local fixture survives the actual normalizer and exposes a rectangle Inspector node', () => {
  const fixture = createInspectorLayoutFixture(), source = fixture.figmigEditorState.localObjects[0];
  const pages = new Map(fixture.pages.map(page => [page.id, { ...page, type: 'PAGE' }]));
  const tools = createLocalObjectRecordUtils({
    state: { localObjects: [source] }, pageById: pages, currentPage: () => pages.get('page-1'),
    sanitizeLocalObjectParentId: value => value, worldRectForItem: item => item,
    currentPageBackgroundColor: () => '#FFFFFF', rgbaParts: () => ({ r: 255, g: 255, b: 255, a: 1 }),
  });
  const normalized = tools.normalizeLocalObjectRecord(source), node = tools.inspectorNodeForLocalObject(normalized);
  assert.deepEqual(normalized, source, 'Portable fixture already carries native defaults before complete-record history comparisons');
  assert.equal(normalized.kind, 'rectangle');
  assert.equal(normalized.parentId, 'layout-frame');
  assert.equal(node.type, 'RECTANGLE');
  assert.equal(node.width, 90);
  assert.equal(node.height, 65);
});

test('Layout URL and explicit opt-in guards reject external or live account scope before requests', async () => {
  const oldCapture = process.env.FIGMIG_EDITOR_INSPECTOR_LAYOUT_CAPTURE, oldFocus = process.env.FIGMIG_EDITOR_FOCUS_CHECK;
  try {
    delete process.env.FIGMIG_EDITOR_INSPECTOR_LAYOUT_CAPTURE; delete process.env.FIGMIG_EDITOR_FOCUS_CHECK;
    let requests = 0;
    const page = url => ({ url: () => url, request: { get: async () => { requests++; return { ok: () => true, json: async () => createInspectorLayoutFixture() }; } } });
    await assert.rejects(assertInspectorLayoutFixture(page(href)), /explicitly/);
    assert.equal(requests, 0);
    process.env.FIGMIG_EDITOR_INSPECTOR_LAYOUT_CAPTURE = '1';
    for (const value of [
      href.replace('127.0.0.1', 'example.test'), href.replace('http:', 'https:'), href.replace('/design/', '/proto/'),
      href.replace('/inspector-layout-fixture.json', '/jobs/private/manifest.json'), href.replace('&audit=1', ''),
      ...['doc', 'branch-id', 'version-id', 'share', 'prototype-flow-session', 'prototype-flow-session-mode'].map(key => `${href}&${key}=private`),
    ]) {
      assert.throws(() => inspectorLayoutFixtureUrl(value));
      await assert.rejects(assertInspectorLayoutFixture(page(value)));
      assert.equal(requests, 0);
    }
    await assertInspectorLayoutFixture(page(href)); assert.equal(requests, 1);
    await assert.rejects(assertInspectorLayoutFixture({ url: () => href, request: { get: async () => ({ ok: () => true, json: async () => ({ sourceFile: 'Unrelated real document' }) }) } }));
  } finally {
    if (oldCapture === undefined) delete process.env.FIGMIG_EDITOR_INSPECTOR_LAYOUT_CAPTURE; else process.env.FIGMIG_EDITOR_INSPECTOR_LAYOUT_CAPTURE = oldCapture;
    if (oldFocus === undefined) delete process.env.FIGMIG_EDITOR_FOCUS_CHECK; else process.env.FIGMIG_EDITOR_FOCUS_CHECK = oldFocus;
  }
});

test('complete-record materialization accepts private structural wrappers and rejects unrelated sources without mutation', () => {
  const fixture = createInspectorLayoutFixture(), original = structuredClone(fixture), source = fixture.nodes.find(node => node.id === 'layout-a');
  const wrapper = { id: 'generated-wrapper', pageId: 'page-1', parentId: 'layout-frame', type: 'FRAME', layoutMode: 'HORIZONTAL' };
  const value = materializeInspectorLayoutRecords(fixture, { documentState: { updatedNodes: [{ ...source, parentId: wrapper.id }], addedNodes: [wrapper] } });
  assert.equal(value.documents.get(source.id).parentId, wrapper.id);
  assert.deepEqual(value.documents.get(wrapper.id), wrapper);
  value.locals[0].width = 1;
  assert.deepEqual(fixture, original);
  assert.throws(() => materializeInspectorLayoutRecords(fixture, { documentState: { updatedNodes: [{ id: 'unrelated' }] } }));
  assert.throws(() => materializeInspectorLayoutRecords(fixture, { documentState: { addedNodes: [{ ...wrapper, pageId: 'external' }] } }));
  assert.throws(() => materializeInspectorLayoutRecords(fixture, { documentState: { updatedNodes: [{ ...source, pageId: 'external' }] } }));
  assert.throws(() => materializeInspectorLayoutRecords(fixture, { documentState: { removedNodeIds: ['unrelated'] } }));
  assert.equal(materializeInspectorLayoutRecords(fixture, { documentState: { removedNodeIds: ['layout-a'] } }).documents.has('layout-a'), false);
});

test('browser helper is observation-and-gesture only and explicitly records pending Layout scope', async () => {
  const helper = await readFile(new URL('./editor-react-inspector-layout-capture.mjs', import.meta.url), 'utf8');
  assert.match(helper, /one Undo restores complete document and local records/);
  assert.match(helper, /one Redo restores complete document and local records/);
  assert.match(helper, /is-page-switch-settling/);
  assert.match(helper, /inert manifest navigation/);
  assert.doesNotMatch(helper, /__viewerDebug|force:\s*true|dispatchEvent\(|FigmaViewerApp\.(bootstrapViewer|set)|evaluate\([^]*?window\.FigmaViewerRuntime\.[a-z]*(?:set|commit|run|mutate)/);
  assert.ok(INSPECTOR_LAYOUT_UNCAPTURED.some(value => value.includes('Variable')));
  assert.ok(INSPECTOR_LAYOUT_UNCAPTURED.some(value => value.includes('ABA')));
});
