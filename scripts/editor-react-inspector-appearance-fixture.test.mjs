import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import {
  createInspectorAppearanceFixture, inspectorAppearanceFixtureUrl, assertInspectorAppearanceFixture,
  materializeInspectorAppearanceRecords, INSPECTOR_APPEARANCE_UNCAPTURED,
} from './editor-react-inspector-appearance-capture.mjs';
import { createAppearanceTestPresentation, renderAppearanceSnapshot } from '../apps/viewer_app/inspector/inspector-appearance-react-test-support.mjs';
import { createLocalObjectRecordUtils } from '../apps/viewer_app/viewer-app/local-object-record-utils.js';
import { buildMixedInspectorSelectionAggregate } from '../apps/viewer_app/viewer-app/mixed-inspector-selection-utils.js';
import { decodedCornerRadiiValues, smoothedRectPathData } from '../apps/viewer_app/viewer-app/corner-smoothing-geometry.js';
import { nativeCountableShapeKind, nativeCountableShapePatch, nativeStarRatioValue, nativeStarRatioPatch } from '../apps/viewer_app/viewer-app/native-shape-tool-utils.js';
import { compactPersistedNodeRecord } from '../apps/viewer_app/viewer-app/persisted-node-delta.js';
import { applyTypographyDraftToLocalTextRecord } from '../apps/viewer_app/viewer-app/typography-mutation-utils.js';

const href = 'http://127.0.0.1:8123/design/?manifest=/inspector-appearance-fixture.json&audit=1';
const index = fixture => new Map(fixture.nodes.map(node => [node.id, node]));
const escapeHtml = value => String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');

// Execute the current projector and Atomic section through SSR on the real private fixture.
function renderer(fixture, expanded = false) {
  const projector = createAppearanceTestPresentation({ nodeById: index(fixture) });
  return { renderSection(node) {
    return renderAppearanceSnapshot(projector.read({ active: true, route: 'node', node, editable: true }, { individualCornersOpen: expanded }));
  } };
}
const inputTag = (markup, label) => markup.match(new RegExp(`<input\\b[^>]*aria-label="${label}"[^>]*>`))?.[0];

test('Appearance fixture is deterministic, self-contained and has coherent unique native records', () => {
  const fixture = createInspectorAppearanceFixture(), nodes = index(fixture);
  assert.deepEqual(fixture, createInspectorAppearanceFixture());
  assert.equal(nodes.size, fixture.nodes.length); assert.equal(fixture.pages.length, 1);
  assert.deepEqual(fixture.imageMap, {}); assert.equal(fixture.fontFaceCss, '');
  for (const node of fixture.nodes) {
    const parent = nodes.get(node.parentId);
    assert.equal(node.pageId, 'page-1');
    assert.equal(node.x, (parent?.x || 0) + node.localTransform.m02);
    assert.equal(node.y, (parent?.y || 0) + node.localTransform.m12);
    assert.equal(node.absoluteTransform.m02, node.x); assert.equal(node.absoluteTransform.m12, node.y);
    assert.equal(node.childCount, fixture.nodes.filter(child => child.parentId === node.id).length);
  }
  assert.equal(fixture.pages[0].nodeCount, nodes.size);
  assert.deepEqual(fixture.pages[0].topLevelIds, fixture.nodes.filter(node => node.parentId === 'page-1').map(node => node.id));
  assert.ok(nodes.get('appearance-vector').vectorPaths[0].svgPath.includes('C'));
  assert.equal(fixture.variables, undefined, 'No unsupported variable capability is fabricated');
});

test('real corner decoder and smoothing geometry preserve the fixture’s unequal fractional authored radii', () => {
  const fixture = createInspectorAppearanceFixture(), original = structuredClone(fixture);
  const node = index(fixture).get('appearance-fractional');
  assert.deepEqual(decodedCornerRadiiValues(node), { topLeft: 3.25, topRight: 7.5, bottomRight: 12.75, bottomLeft: 1.125 });
  const rounded = smoothedRectPathData({ width: node.width, height: node.height, cornerRadii: decodedCornerRadiiValues(node), cornerSmoothing: 0 });
  const smoothed = smoothedRectPathData({ width: node.width, height: node.height, cornerRadii: decodedCornerRadiiValues(node), cornerSmoothing: 0.6 });
  assert.notEqual(smoothed, rounded); assert.match(smoothed, /^M /); assert.match(smoothed, / Z$/);
  assert.doesNotMatch(smoothed, /NaN|Infinity/); assert.deepEqual(fixture, original);
  const markup = renderer(fixture, true).renderSection(node);
  assert.match(inputTag(markup, 'Corner radius'), /value="Mixed"/);
  for (const [label, value] of [['Top left', '3.25'], ['Top right', '7.5'], ['Bottom right', '12.75'], ['Bottom left', '1.125']]) {
    assert.ok(inputTag(markup, `${label} corner radius`).includes(`value="${value}"`));
  }
});

test('native shape capabilities recognize real Polygon and Star records and reject a named rectangle', () => {
  const fixture = createInspectorAppearanceFixture(), nodes = index(fixture);
  const polygon = nodes.get('appearance-polygon'), star = nodes.get('appearance-star');
  assert.equal(nativeCountableShapeKind(polygon), 'polygon'); assert.equal(nativeCountableShapeKind(star), 'star');
  assert.equal(nativeCountableShapeKind({ ...nodes.get('appearance-a'), name: 'Star Polygon' }), '');
  const changedPolygon = nativeCountableShapePatch(polygon, 7), changedStar = nativeCountableShapePatch(star, 6);
  assert.equal(changedPolygon.polygonSides, 7); assert.equal(changedPolygon.pointCount, 7);
  assert.equal(changedStar.starPointCount, 6); assert.equal(nativeStarRatioValue(star), 0.382);
  const ratio = nativeStarRatioPatch(star, 45);
  assert.deepEqual([ratio.innerRatio, ratio.starInnerRatio, ratio.ratio], [0.45, 0.45, 0.45]);
  const ui = renderer(fixture);
  assert.ok(inputTag(ui.renderSection(polygon), 'Count'));
  assert.equal(inputTag(ui.renderSection(polygon), 'Ratio'), undefined);
  assert.ok(inputTag(ui.renderSection(star), 'Ratio'));
  assert.equal(inputTag(renderer(fixture, true).renderSection(star), 'Count'), undefined);
});

test('portable local record is already normalized and the real mixed aggregate exposes mixed Appearance values', () => {
  const fixture = createInspectorAppearanceFixture(), source = fixture.figmigEditorState.localObjects[0];
  const pages = new Map(fixture.pages.map(page => [page.id, { ...page, type: 'PAGE' }]));
  const tools = createLocalObjectRecordUtils({
    state: { localObjects: [source] }, pageById: pages, currentPage: () => pages.get('page-1'),
    sanitizeLocalObjectParentId: value => value, worldRectForItem: item => item,
    currentPageBackgroundColor: () => '#FFFFFF', rgbaParts: () => ({ r: 255, g: 255, b: 255, a: 1 }),
  });
  const normalized = tools.normalizeLocalObjectRecord(source), localNode = tools.inspectorNodeForLocalObject(normalized);
  assert.deepEqual(normalized, source, 'No restore-time defaults can create a false complete-record history mismatch');
  assert.equal(localNode.type, 'RECTANGLE'); assert.equal(localNode.cornerRadius, 6); assert.equal(localNode.opacity, 0.8);
  const aggregate = buildMixedInspectorSelectionAggregate([
    { owner: 'document', sourceId: 'appearance-a', inspectorNode: index(fixture).get('appearance-a') },
    { owner: 'local', sourceId: source.id, inspectorNode: localNode },
  ]);
  assert.equal(aggregate.__mixedSelectionValues.opacity.kind, 'mixed');
  assert.equal(aggregate.__mixedSelectionValues.cornerRadius.kind, 'mixed');
  const markup = renderer(fixture).renderSection(aggregate);
  assert.match(inputTag(markup, 'Opacity'), /value=""/);
  assert.match(inputTag(markup, 'Opacity'), /placeholder="Mixed"/);
  assert.match(inputTag(markup, 'Corner radius'), /value="Mixed"/);
});

test('native Text, Ellipse and Line routes disable only unsupported corners; applied blend fixture exposes its distinct row', () => {
  const fixture = createInspectorAppearanceFixture(), nodes = index(fixture), ui = renderer(fixture, true);
  for (const kind of ['text', 'ellipse', 'line']) {
    const markup = ui.renderSection(nodes.get(`appearance-${kind}`));
    assert.match(inputTag(markup, 'Corner radius'), / disabled/);
    assert.doesNotMatch(inputTag(markup, 'Opacity'), / disabled/);
    assert.doesNotMatch(markup, /aria-label="Individual corners"/);
    assert.equal(inputTag(markup, 'Count'), undefined); assert.equal(inputTag(markup, 'Ratio'), undefined);
  }
  assert.match(ui.renderSection(nodes.get('appearance-a')), /aria-label="Apply blend mode"/);
  const applied = ui.renderSection(nodes.get('appearance-fractional'));
  assert.match(applied, /role="listbox"[^>]*aria-label="Blend mode"/);
  assert.match(applied, /aria-label="Remove blend mode"/);
  assert.match(applied, /class="design-appearance-blend-field-container"[\s\S]*class="design-appearance-blend-field-control"[^>]*role="listbox"[^>]*data-inspector-appearance-focus="menu:blend:row"/,
    'The actual React painted pointer carrier has scoped focus ownership');
  assert.doesNotMatch(applied, /data-design-menu-trigger="appearance-blend-mode"/);

});

test('actual native local draft conversion persists SCREEN without the document applied flag and reopens its applied row', () => {
  const fixture = createInspectorAppearanceFixture(), original = structuredClone(fixture);
  const pages = new Map(fixture.pages.map(page => [page.id, { ...page, type: 'PAGE' }]));
  const tools = createLocalObjectRecordUtils({
    state: { localObjects: fixture.figmigEditorState.localObjects }, pageById: pages,
    currentPage: () => pages.get('page-1'), sanitizeLocalObjectParentId: value => value,
    worldRectForItem: item => item, currentPageBackgroundColor: () => '#FFFFFF',
    rgbaParts: () => ({ r: 255, g: 255, b: 255, a: 1 }),
  });
  const source = readFileSync(new URL('../apps/viewer_app/viewer-app.js', import.meta.url), 'utf8');
  const start = source.indexOf('    function localObjectFromInspectorDraft(');
  const end = source.indexOf('    function reflowLocalAutoLayoutObjects(', start);
  assert.ok(start >= 0 && end > start, 'Execute the active native local draft owner');
  const context = vm.createContext({ normalizeLocalObjectRecord: tools.normalizeLocalObjectRecord,
    applyTypographyDraftToLocalTextRecord, roundMetric: value => Math.round(value * 100) / 100 });
  vm.runInContext(source.slice(start, end), context);
  const local = fixture.figmigEditorState.localObjects[0];
  const draft = { ...tools.inspectorNodeForLocalObject(local), blendMode: 'SCREEN', blendModeApplied: true };
  const persisted = JSON.parse(JSON.stringify(context.localObjectFromInspectorDraft(local, draft)));
  assert.equal(persisted.blendMode, 'SCREEN'); assert.equal(Object.hasOwn(persisted, 'blendModeApplied'), false);
  const restored = tools.normalizeLocalObjectRecord(JSON.parse(JSON.stringify(persisted)));
  assert.deepEqual(restored, persisted);
  const inspector = tools.inspectorNodeForLocalObject(restored);
  assert.equal(inspector.blendMode, 'SCREEN'); assert.equal(Object.hasOwn(inspector, 'blendModeApplied'), false);
  const markup = renderer(fixture).renderSection(inspector);
  assert.match(markup, /role="listbox"[^>]*aria-label="Blend mode"/);
  assert.match(markup, /aria-label="Remove blend mode"/);
  assert.doesNotMatch(markup, /aria-label="Apply blend mode"/);
  assert.deepEqual(fixture, original);
});

test('private URL and opt-in guards fail before any request or storage operation for external/live/ambiguous routes', async () => {
  const oldCapture = process.env.FIGMIG_EDITOR_INSPECTOR_APPEARANCE_CAPTURE, oldFocus = process.env.FIGMIG_EDITOR_FOCUS_CHECK;
  let requests = 0;
  const page = value => ({ url: () => value, request: { get: async () => {
    requests++; return { ok: () => true, json: async () => createInspectorAppearanceFixture() };
  } } });
  try {
    delete process.env.FIGMIG_EDITOR_INSPECTOR_APPEARANCE_CAPTURE; delete process.env.FIGMIG_EDITOR_FOCUS_CHECK;
    await assert.rejects(assertInspectorAppearanceFixture(page(href)), /explicitly/); assert.equal(requests, 0);
    process.env.FIGMIG_EDITOR_INSPECTOR_APPEARANCE_CAPTURE = '1';
    for (const value of [
      href.replace('127.0.0.1', 'example.test'), href.replace('http:', 'https:'), href.replace('/design/', '/proto/'),
      href.replace('127.0.0.1', 'user@127.0.0.1'), href.replace('/inspector-appearance-fixture.json', '/jobs/private/manifest.json'),
      href.replace('&audit=1', ''), `${href}&audit=0`, `${href}&manifest=/jobs/private/manifest.json`,
      ...['doc', 'branch-id', 'version-id', 'share', 'prototype-flow-session', 'prototype-flow-session-mode'].map(key => `${href}&${key}=private`),
    ]) {
      assert.throws(() => inspectorAppearanceFixtureUrl(value));
      await assert.rejects(assertInspectorAppearanceFixture(page(value))); assert.equal(requests, 0);
    }
    for (const host of ['127.0.0.1', 'localhost', '[::1]']) assert.equal(inspectorAppearanceFixtureUrl(href.replace('127.0.0.1', host)).hostname, host);
    await assertInspectorAppearanceFixture(page(href)); assert.equal(requests, 1);
    delete process.env.FIGMIG_EDITOR_INSPECTOR_APPEARANCE_CAPTURE; process.env.FIGMIG_EDITOR_FOCUS_CHECK = 'inspector-appearance';
    await assertInspectorAppearanceFixture(page(href)); assert.equal(requests, 2);
    for (const mutate of [
      fixture => { fixture.sourceFile = 'Real file'; }, fixture => { fixture.meta.migration_fixture = 'other'; },
      fixture => { fixture.nodes[0].id = 'private-document'; }, fixture => { fixture.nodes[1].opacity = 0.5; },
    ]) {
      const fixture = createInspectorAppearanceFixture(); mutate(fixture);
      await assert.rejects(assertInspectorAppearanceFixture({ url: () => href,
        request: { get: async () => ({ ok: () => true, json: async () => fixture }) } }));
    }
  } finally {
    if (oldCapture === undefined) delete process.env.FIGMIG_EDITOR_INSPECTOR_APPEARANCE_CAPTURE; else process.env.FIGMIG_EDITOR_INSPECTOR_APPEARANCE_CAPTURE = oldCapture;
    if (oldFocus === undefined) delete process.env.FIGMIG_EDITOR_FOCUS_CHECK; else process.env.FIGMIG_EDITOR_FOCUS_CHECK = oldFocus;
  }
});

test('complete-record evidence expands real persistence deltas without erasing generated paths, removed fields or local metadata', () => {
  const fixture = createInspectorAppearanceFixture(), original = structuredClone(fixture), source = index(fixture).get('appearance-fractional');
  const edited = { ...structuredClone(source), cornerSmoothing: 0.6, vectorPaths: [{ svgPath: 'M 0 0 L 10 0 Z', windingRule: 'NONZERO' }] };
  delete edited.blendMode; delete edited.blendModeApplied;
  const locals = structuredClone(fixture.figmigEditorState.localObjects); locals[0].opacity = 0.35; locals[0].privateHistoryProbe = 'preserve';
  const result = materializeInspectorAppearanceRecords(fixture, {
    documentState: { updatedNodes: [compactPersistedNodeRecord(source, edited)] }, localObjects: locals,
  });
  assert.deepEqual(result.documents.get(source.id), edited); assert.deepEqual(result.locals, locals);
  result.documents.get(source.id).cornerRadii.topLeft = 200; result.locals[0].fills[0].color = '#000000';
  assert.deepEqual(fixture, original); assert.equal(locals[0].fills[0].color, '#85C899');
  assert.throws(() => materializeInspectorAppearanceRecords(fixture, { documentState: { updatedNodes: [{ id: 'external' }] } }));
  assert.throws(() => materializeInspectorAppearanceRecords(fixture, { documentState: { updatedNodes: [{ ...source, pageId: 'external' }] } }));
  assert.throws(() => materializeInspectorAppearanceRecords(fixture, { documentState: { addedNodes: [{ id: 'external', pageId: 'external' }] } }));
  assert.throws(() => materializeInspectorAppearanceRecords(fixture, { documentState: { removedNodeIds: ['external'] } }));
  assert.throws(() => materializeInspectorAppearanceRecords(fixture, { localObjects: [{ ...locals[0], pageId: 'external' }] }));
  assert.ok(INSPECTOR_APPEARANCE_UNCAPTURED.some(value => value.includes('Variable')));
  assert.ok(INSPECTOR_APPEARANCE_UNCAPTURED.some(value => value.includes('ABA')));
});
