import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { parseAst } from 'rolldown/parseAst';
import {
  createInspectorFillFixture, inspectorFillFixtureUrl, assertInspectorFillFixture,
  materializeInspectorFillRecords, captureInspectorFill, INSPECTOR_FILL_UNCAPTURED,
  assertInspectorFillSelection,
  assertInspectorFillMixedPaint,
  installInspectorFillFocusObserver,
  readInspectorFillOwnerEvidence, assertInspectorFillDefinitionOwner,
} from './editor-react-inspector-fill-capture.mjs';
import {
  fillInspectorPresentationEntries, fillReorderDestinationSourceIndex,
} from '../apps/viewer_app/inspector/fill-section.js';
import { createFillSectionTestRenderer } from '../apps/viewer_app/viewer-app/inspector-fill-test-renderer.mjs';
import { fillStackKeyboardReorderIntent } from '../apps/viewer_app/viewer-app/fill-stack-keyboard-utils.js';
import { createLocalObjectRecordUtils } from '../apps/viewer_app/viewer-app/local-object-record-utils.js';
import { buildMixedInspectorSelectionAggregate } from '../apps/viewer_app/viewer-app/mixed-inspector-selection-utils.js';
import { compactPersistedNodeRecord } from '../apps/viewer_app/viewer-app/persisted-node-delta.js';
import { applyTypographyDraftToLocalTextRecord } from '../apps/viewer_app/viewer-app/typography-mutation-utils.js';
import { linearGradientProjectionAttrs } from '../apps/viewer_app/viewer-app/gradient-utils.js';

const href = 'http://127.0.0.1:8123/design/?manifest=/inspector-fill-fixture.json&audit=1';

test('mixed Fill pixel gate rejects stale selected local paint and disappearing unrelated shapes', () => {
  const before = [
    ['selected document', [105, 160, 200, 255]], ['selected local', [105, 160, 200, 255]],
    ['unrelated stack', [176, 154, 112, 255]], ['unrelated gradient', [165, 147, 131, 255]],
    ['unrelated pink', [177, 94, 112, 255]], ['frame background', [53, 59, 72, 255]],
  ].map(([name, rgba]) => ({ name, rgba }));
  const after = structuredClone(before);
  after[0].rgba = [84, 121, 150, 255];after[1].rgba = [85, 121, 150, 255];
  assert.doesNotThrow(() => assertInspectorFillMixedPaint(before, after, 0.61));
  const staleLocal = structuredClone(after);staleLocal[1].rgba = before[1].rgba;
  assert.throws(() => assertInspectorFillMixedPaint(before, staleLocal, 0.61), /selected local canvas paint/);
  const covered = structuredClone(after);covered[2].rgba = before[5].rgba;
  assert.throws(() => assertInspectorFillMixedPaint(before, covered, 0.61), /unrelated stack paint must survive/);
});
const source = readFileSync(new URL('../apps/viewer_app/viewer-app.js', import.meta.url), 'utf8');
const byId = fixture => new Map(fixture.nodes.map(node => [node.id, node]));
const escapeHtml = value => String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const plain = value => JSON.parse(JSON.stringify(value));
function nativeFunction(name, nextName, deps) {
  const start = source.indexOf(`    function ${name}(`), end = source.indexOf(`    function ${nextName}(`, start);
  assert.ok(start >= 0 && end > start, `Actual native ${name} must exist`);
  return new Function(...Object.keys(deps), `${source.slice(start, end)}; return ${name};`)(...Object.values(deps));
}
function renderer() {
  return createFillSectionTestRenderer({
    state: {}, utils: { clamp }, escapeHtml, figmaIconMarkup: name => `<i>${name}</i>`,
    designMenuIsOpen: () => false,
    designSectionMarkup: (id, title, _subtitle, body, actions, options) =>
      `<section data-design-section="${id}" data-options="${escapeHtml(JSON.stringify(options))}"><h3>${title}</h3>${actions}${body}</section>`,
    paintDisplayColor: (paint, fallback) => paint?.color || fallback,
    paintPreviewBackground: (_paint, color) => color,
    assetPreviewUrlForPaint: () => '', designVariableNameForColor: () => '', designVariableNameForPaint: () => '',
    designVariableInspectorLabel: value => value, colorHexToken: value => String(value).replace('#', '').toUpperCase(),
    paintKindLabel: paint => paint?.type === 'GRADIENT_LINEAR' ? 'Linear gradient' : 'Paint', selectedId: () => 'fill-solid',
  });
}
function localTools(fixture) {
  const pages = new Map(fixture.pages.map(page => [page.id, { ...page, type: 'PAGE' }]));
  return createLocalObjectRecordUtils({
    state: { localObjects: fixture.figmigEditorState.localObjects }, pageById: pages,
    currentPage: () => pages.get('page-1'), sanitizeLocalObjectParentId: value => value,
    worldRectForItem: item => item, currentPageBackgroundColor: () => '#FFFFFF',
    rgbaParts: () => ({ r: 104, g: 160, b: 200, a: 1 }),
  });
}
async function optedIn(action) {
  const keys = ['FIGMIG_EDITOR_INSPECTOR_FILL_CAPTURE', 'FIGMIG_EDITOR_FOCUS_CHECK'];
  const old = keys.map(key => process.env[key]);
  try { process.env[keys[0]] = '1'; delete process.env[keys[1]]; await action(); }
  finally { keys.forEach((key, index) => { if (old[index] === undefined) delete process.env[key]; else process.env[key] = old[index]; }); }
}

test('private fixture is deterministic, detached, resource-free and has actual source-order and mixed paint inputs', () => {
  const fixture = createInspectorFillFixture(), copy = createInspectorFillFixture(), nodes = byId(fixture);
  assert.deepEqual(fixture, copy); assert.deepEqual(plain(fixture), fixture);
  assert.equal(nodes.size, fixture.nodes.length); assert.deepEqual(fixture.imageMap, {});
  assert.ok(fixture.nodes.every(node => node.pageId === 'page-1'));
  assert.equal(nodes.get('fill-frame').childCount, 5);
  assert.deepEqual(nodes.get('fill-empty').fills, []);
  assert.equal(new Set(nodes.get('fill-stack').fills.map(paint => paint.color)).size, 3);
  assert.deepEqual(nodes.get('fill-solid').fills, fixture.figmigEditorState.localObjects[0].fills);
  assert.notDeepEqual(nodes.get('fill-other').fills, nodes.get('fill-solid').fills);
  fixture.nodes[0].fills[0].color = '#000000';
  fixture.figmigEditorState.localObjects[0].fills[0].opacity = 0.1;
  assert.deepEqual(createInspectorFillFixture(), copy);
});

test('shipped Atomic renderer exposes the empty, solid, gradient and three-paint capture controls', () => {
  const nodes = byId(createInspectorFillFixture()), ui = renderer();
  const empty = ui.renderSection(nodes.get('fill-empty'));
  assert.match(empty, /data-inspector-fill-action="add"/); assert.doesNotMatch(empty, /class="design-fill-row/);
  assert.match(empty, /data-open="false"/);
  const solid = ui.renderSection(nodes.get('fill-solid'));
  for (const attribute of ['data-inspector-fill-field="hex"', 'data-inspector-fill-field="opacity"', 'data-inspector-fill-action="open-editor"',
    'data-inspector-fill-action="toggle-visibility"', 'data-inspector-fill-action="remove"', 'data-inspector-fill-reorder']) assert.ok(solid.includes(attribute), attribute);
  assert.match(solid, /role="checkbox"[\s\S]*aria-checked="true"/);
  assert.match(solid, /aria-label="Solid color hex: 68A0C8"/);
  const gradient = ui.renderSection(nodes.get('fill-gradient'));
  assert.match(gradient, /aria-label="Linear gradient"/); assert.doesNotMatch(gradient, /data-inspector-fill-field="hex"/);
  const stack = ui.renderSection(nodes.get('fill-stack'));
  const indices = [...stack.matchAll(/data-inspector-fill-row="fills"\s+data-inspector-fill-index="(\d+)"/g)].map(match => Number(match[1]));
  assert.deepEqual(indices, [2, 1, 0]);
  assert.ok(stack.indexOf('AB78C8') < stack.indexOf('51A885') && stack.indexOf('51A885') < stack.indexOf('E6A44A'));
});

test('keyboard Home uses actual reorder policy and retains complete distinct source paints', () => {
  const paints = byId(createInspectorFillFixture()).get('fill-stack').fills, original = structuredClone(paints);
  const display = fillInspectorPresentationEntries(paints).map(entry => entry.index);
  const intent = fillStackKeyboardReorderIntent(display, 0, 'Home');
  assert.deepEqual(intent, { targetSourceIndex: 2, placement: 'before' });
  const destination = fillReorderDestinationSourceIndex(display, 0, intent.targetSourceIndex, intent.placement);
  assert.equal(destination, 2);
  const reordered = paints.slice(), [moved] = reordered.splice(0, 1); reordered.splice(destination, 0, moved);
  assert.deepEqual(reordered, [original[1], original[2], original[0]]);
  assert.equal(reordered[2], paints[0]); assert.deepEqual(paints, original);
});

test('cold local restore is already normalized and native mixed projection selects compatible versus replacement routes', () => {
  const fixture = createInspectorFillFixture(), original = structuredClone(fixture), tools = localTools(fixture);
  const local = fixture.figmigEditorState.localObjects[0], normalized = tools.normalizeLocalObjectRecord(local);
  assert.deepEqual(normalized, local, 'Restore defaults must not manufacture a history mismatch');
  const projected = tools.inspectorNodeForLocalObject(normalized), nodes = byId(fixture);
  assert.deepEqual(projected.fills, nodes.get('fill-solid').fills);
  const aggregate = id => buildMixedInspectorSelectionAggregate([
    { owner: 'document', sourceId: id, inspectorNode: nodes.get(id) },
    { owner: 'local', sourceId: local.id, inspectorNode: projected },
  ]);
  const compatible = renderer().renderSection(aggregate('fill-solid'));
  assert.doesNotMatch(compatible, /data-inspector-fill-field="opacity"|replace mixed content/);
  assert.match(compatible, /aria-label="fill opacity 100%"/);
  assert.match(compatible, /class="design-fill-opacity-scrub"[\s\S]*data-inspector-fill-action="opacity-picker"/);
  const replacement = renderer().renderSection(aggregate('fill-other'));
  assert.match(replacement, /Click \+ to replace mixed content/);
  assert.match(replacement, /data-inspector-fill-action="add"/); assert.doesNotMatch(replacement, /data-inspector-fill-field="hex"/);
  assert.deepEqual(fixture, original);
});

test('Fill selection guard rejects unintended ranges, missing owners and duplicate IDs', () => {
  const pair = ['fill-solid', 'layer-local:fill-local'];
  assertInspectorFillSelection({ selectedLayerTreeIds: [...pair].reverse() }, pair);
  for (const selectedLayerTreeIds of [[], [pair[0]], [...pair, pair[0]],
    ['layer-local:fill-local', 'fill-other', 'fill-gradient', 'fill-stack', 'fill-solid']]) {
    assert.throws(() => assertInspectorFillSelection({ selectedLayerTreeIds }, pair), /exactly the intended/);
  }
});

test('actual local draft converter preserves paint metadata and JSON reload without copying document geometry', () => {
  const fixture = createInspectorFillFixture(), tools = localTools(fixture), local = fixture.figmigEditorState.localObjects[0];
  const convert = nativeFunction('localObjectFromInspectorDraft', 'reflowLocalAutoLayoutObjects', {
    normalizeLocalObjectRecord: tools.normalizeLocalObjectRecord, applyTypographyDraftToLocalTextRecord,
    roundMetric: value => Math.round(value * 100) / 100,
  });
  const nextPaint = { ...local.fills[0], color: 'rgba(185,136,66,1)', opacity: 0.55 };
  const changed = plain(convert(local, { ...tools.inspectorNodeForLocalObject(local), fills: [nextPaint] }));
  assert.deepEqual(changed.fills, [nextPaint]);
  const stripPaint = record => { const copy = structuredClone(record); delete copy.fills; delete copy.fill; return copy; };
  assert.deepEqual(stripPaint(changed), stripPaint(local));
  assert.deepEqual(tools.normalizeLocalObjectRecord(plain(changed)), plain(changed));
  assert.deepEqual(local, fixture.figmigEditorState.localObjects[0]);
});

test('authored Linear fixture uses the actual gradient normalizer and projection; picker routes match current owner', () => {
  const paint = byId(createInspectorFillFixture()).get('fill-gradient').fills[0];
  const stopsFor = nativeFunction('gradientStopsForPaint', 'paintWithGradientStops', {
    utils: { clamp }, paintDisplayColor: (item, fallback) => item.color || fallback,
  });
  assert.deepEqual(stopsFor(paint), paint.stops);
  assert.deepEqual(plain(linearGradientProjectionAttrs(paint)), { x1: 0, y1: 0, x2: 1, y2: 0 });
  const start = source.indexOf('function designFillColorPickerMarkup('), end = source.indexOf('function designEffectColorPickerMarkup(', start);
  assert.ok(start > 0 && end > start);
  const markupOwner = source.slice(start, end);
  // Static selector provenance, not a simulated execution or browser pass.
  for (const selector of ['data-design-color-picker-close="true"', 'data-color-picker-field="hex"',
    'data-color-picker-field="opacity"', 'data-color-picker-gradient-field="color"',
    'data-color-picker-gradient-stop-index=', 'data-color-picker-paint-type=']) assert.ok(markupOwner.includes(selector), selector);
  assert.match(markupOwner, /\['GRADIENT_LINEAR', 'paintGradient', 'Gradient'\]/);
});

test('actual shared picker keydown completes and blurs Solid/gradient fields on Escape without dismissing the editor', () => {
  const callbacks = [], pending = [parseAst(source)];
  while (pending.length) {
    const node = pending.pop();
    if (!node || typeof node !== 'object') continue;
    if (node.type === 'CallExpression' && node.callee?.type === 'MemberExpression'
      && node.callee.property?.name === 'addEventListener'
      && source.slice(node.callee.object.start, node.callee.object.end) === 'el.designFlyoutRoot'
      && node.arguments[0]?.value === 'keydown'
      && ['ArrowFunctionExpression', 'FunctionExpression'].includes(node.arguments[1]?.type)) {
      const body = source.slice(node.arguments[1].start, node.arguments[1].end);
      if (body.includes('[data-color-picker-field]') && body.includes('[data-color-picker-gradient-field]')) callbacks.push(node.arguments[1]);
    }
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) pending.push(...value);
      else if (value && typeof value === 'object') pending.push(value);
    }
  }
  assert.equal(callbacks.length, 1, 'One actual shared-picker keydown callback owns both field families');
  const [callback] = callbacks;
  assert.equal(callback.type, 'ArrowFunctionExpression');
  for (const fieldSelector of ['[data-color-picker-field]', '[data-color-picker-gradient-field]']) {
    const events = [], editor = { nodeId: 'fill-solid', collection: 'fills', index: 0 };
    const state = { activeColorEditor: editor };
    const input = {
      value: '68A0C8', focused: true,
      closest: selector => selector === fieldSelector ? input : null,
      blur() { this.focused = false; events.push('blur'); },
    };
    const deps = {
      state,
      stepColorPickerOpacityField: () => false,
      finishPaintInspectorPresentationFromInput: (target, phase) => {
        assert.equal(target, input); assert.equal(phase, 'commit'); events.push('finish');
      },
      renderDesignFlyouts: () => events.push('render'),
      closeActiveColorEditor: () => assert.fail('Field Escape must not invoke dialog dismissal'),
    };
    const run = new Function(...Object.keys(deps), `return (${source.slice(callback.start, callback.end)});`)(...Object.values(deps));
    const event = { target: input, key: 'Escape', defaultPrevented: false,
      preventDefault() { this.defaultPrevented = true; events.push('prevent'); } };
    run(event);
    assert.deepEqual(events, ['prevent', 'finish', 'render', 'blur']);
    assert.equal(event.defaultPrevented, true, 'The global Escape handler must not also dismiss the picker');
    assert.equal(input.focused, false); assert.equal(state.activeColorEditor, editor);
    assert.equal(input.value, '68A0C8');
  }
});

test('explicit opt-in and exact private URL reject live, alternate, duplicate and ambiguous routes before requests', async () => {
  await optedIn(async () => {
    let requests = 0;
    const page = url => ({ url: () => url, request: { get: async () => {
      requests++; return { ok: () => true, json: async () => createInspectorFillFixture() };
    } } });
    delete process.env.FIGMIG_EDITOR_INSPECTOR_FILL_CAPTURE;
    await assert.rejects(assertInspectorFillFixture(page(href)), /explicitly/); assert.equal(requests, 0);
    process.env.FIGMIG_EDITOR_INSPECTOR_FILL_CAPTURE = '1';
    const rejected = [
      href.replace('127.0.0.1', 'example.test'), href.replace('http:', 'https:'), href.replace('/design/', '/proto/'),
      href.replace('127.0.0.1', 'user@127.0.0.1'), href.replace('/inspector-fill-fixture.json', '/jobs/user/manifest.json'),
      href.replace('&audit=1', ''), `${href}&audit=1`, `${href}&manifest=/fixture.json`, `${href}#page=external`,
      ...['doc', 'branch', 'branch-id', 'version', 'version-id', 'share', 'share-token', 'prototype-flow-session',
        'prototype-flow-session-mode', 'node-id', 'user', 'token'].map(key => `${href}&${key}=`),
    ];
    for (const value of rejected) {
      assert.throws(() => inspectorFillFixtureUrl(value));
      await assert.rejects(assertInspectorFillFixture(page(value))); assert.equal(requests, 0);
    }
    for (const host of ['127.0.0.1', 'localhost', '[::1]']) assert.equal(inspectorFillFixtureUrl(href.replace('127.0.0.1', host)).hostname, host);
    await assertInspectorFillFixture(page(href)); assert.equal(requests, 1);
    delete process.env.FIGMIG_EDITOR_INSPECTOR_FILL_CAPTURE; process.env.FIGMIG_EDITOR_FOCUS_CHECK = 'inspector-fill';
    await assertInspectorFillFixture(page(href)); assert.equal(requests, 2);
  });
});

test('complete manifest equality rejects user records/state before the first storage read or replacement', async () => {
  await optedIn(async () => {
    for (const mutate of [
      fixture => { fixture.sourceFile = 'User file'; }, fixture => { fixture.meta.migration_fixture = 'other'; },
      fixture => { fixture.nodes[1].fills.push({ type: 'SOLID', color: '#000000' }); },
      fixture => { fixture.figmigEditorState.comments.push({ id: 'user-comment' }); },
      fixture => { fixture.figmigEditorState.localObjects[0].x++; },
      fixture => { fixture.imageMap.secret = '/jobs/user/private.png'; },
    ]) {
      const fixture = createInspectorFillFixture(); mutate(fixture);
      let storageReads = 0;
      await assert.rejects(captureInspectorFill({
        page: { url: () => href, request: { get: async () => ({ ok: () => true, json: async () => fixture }) },
          evaluate: async () => { storageReads++; throw Error('Storage cannot be reached'); } },
        checks: [], shot: async () => {},
      }));
      assert.equal(storageReads, 0);
    }
  });
});

test('real persisted delta expansion retains complete paint payloads, removals and separate document/local owners', () => {
  const fixture = createInspectorFillFixture(), original = structuredClone(fixture), source = byId(fixture).get('fill-stack');
  const edited = { ...structuredClone(source), fills: [source.fills[1], source.fills[2], source.fills[0]] };
  delete edited.cornerRadius;
  const locals = structuredClone(fixture.figmigEditorState.localObjects); locals[0].fills[0].opacity = 0.37;
  const result = materializeInspectorFillRecords(fixture, {
    documentState: { updatedNodes: [compactPersistedNodeRecord(source, edited)] }, localObjects: locals,
  });
  assert.deepEqual(result.documents.get(source.id), edited); assert.deepEqual(result.locals, locals);
  result.documents.get(source.id).fills[0].color = '#000000'; result.locals[0].fills[0].opacity = 0;
  assert.deepEqual(fixture, original); assert.equal(locals[0].fills[0].opacity, 0.37);
  assert.throws(() => materializeInspectorFillRecords(fixture, { documentState: { updatedNodes: [{ id: 'external' }] } }));
  assert.throws(() => materializeInspectorFillRecords(fixture, { documentState: { updatedNodes: [{ ...source, pageId: 'external' }] } }));
  assert.throws(() => materializeInspectorFillRecords(fixture, { documentState: { addedNodes: [{ id: 'external', pageId: 'external' }] } }));
  assert.throws(() => materializeInspectorFillRecords(fixture, { documentState: { removedNodeIds: ['external'] } }));
  assert.throws(() => materializeInspectorFillRecords(fixture, { localObjects: [...locals, ...locals] }));
  assert.ok(INSPECTOR_FILL_UNCAPTURED.some(value => value.includes('ABA')));
  assert.ok(INSPECTOR_FILL_UNCAPTURED.some(value => value.includes('Image/video')));
});

test('materializer admits actual native null-page FILL styles without admitting arbitrary global records', () => {
  const fixture = createInspectorFillFixture(), node = byId(fixture).get('fill-stack');
  const createStyle = nativeFunction('createLocalStyleNode', 'syncStyleNodeRecord', {
    cloneStylePaintsForNode: (record, collection) => structuredClone(record[collection]),
    nextDocumentStyleName: () => assert.fail('The fixture supplies an explicit native style name'),
  });
  const style = createStyle('FILL', 'Acceptance captured stack', node, 'fills');
  const materialize = record => materializeInspectorFillRecords(fixture, { documentState: { addedNodes: [record] } });
  const after = materialize(style);
  assert.deepEqual(after.documents.get(style.id), style);
  assert.deepEqual(after.documents.get(node.id), node);
  assert.equal(after.documents.size, fixture.nodes.length + 1);
  assert.equal(style.pageId, null);assert.equal(style.parentId, null);
  after.documents.get(style.id).fills[0].opacity = .11;
  assert.deepEqual(style.fills, node.fills, 'Materialization detaches the complete newly authored style');
  for (const patch of [{ id: 'external' }, { key: 'external' }, { styleType: 'TEXT' }, { type: 'FRAME' },
    { pageId: 'external' }, { pageId: undefined }, { parentId: 'external' }, { parentId: undefined },
    { version: 'remote:1' }, { name: '' }, { locked: true }, { visible: false }, { opacity: .5 },
    { fills: null }, { strokes: [node.fills[0]] }, { effects: [{ type: 'DROP_SHADOW' }] }]) {
    assert.throws(() => materialize({ ...style, ...patch }), /left private fixture/);
  }
  assert.throws(() => materializeInspectorFillRecords(fixture, {
    documentState: { addedNodes: [style, style] },
  }), /Duplicate added fixture node/);
});

test('Effect definition materialization requires an explicit boolean opt-in and preserves complete native records', () => {
  const fixture = createInspectorFillFixture(), style = { id: 'local-style-effect-fixture-a', key: 'local-style-effect-fixture-a', version: 'local:1',
    type: 'ROUNDED_RECTANGLE', styleType: 'EFFECT', pageId: null, parentId: null, name: 'Private/Effects', visible: true, locked: false, opacity: 1,
    fills: [], strokes: [], effects: [{ type: 'DROP_SHADOW', radius: 6.25, privateEffect: { retained: true } }], privateStyle: { retained: true } };
  const materialize = (record, options) => materializeInspectorFillRecords(fixture, { documentState: { addedNodes: [record] } }, options);
  assert.throws(() => materialize(style));assert.throws(() => materialize(style, { allowEffectStyles: 'true' }));
  assert.deepEqual(materialize(style, { allowEffectStyles: true }).documents.get(style.id), style);
  for (const patch of [{ styleType: 'TEXT' }, { id: 'external-style' }, { locked: true }, { visible: false }, { fills: [{}] }, { key: 'foreign-key' }]) {
    assert.throws(() => materialize({ ...style, ...patch }, { allowEffectStyles: true }), /Added node left private fixture/);
  }
});

test('definition capture distinguishes retired parent and same-definition Custom/stop without accepting unknown pickers', () => {
  const base = { ready: true, paintReady: true, open: false, sections: 1, reactSections: 1, hosts: 1,
    main: 0, total: 0, legacyPickers: 0, legacyRows: 0, legacyActive: false };
  const owners = { hosts: 1, surfaces: 1, forms: 1, parent: 0, parentStop: 0,
    aliases: 0, customHosts: 0, custom: 0, customStop: 0 };
  const formOnly = { ...base, definitionOwners: owners };
  assert.equal(assertInspectorFillDefinitionOwner(formOnly), false);
  const nested = { ...base, open: true, main: 2, total: 3,
    definitionOwners: { ...owners, parent: 1, customHosts: 1, custom: 1, customStop: 1 } };
  assert.equal(assertInspectorFillDefinitionOwner(nested), true);
  const parentRetired = { ...nested, open: false, main: 1, total: 2,
    definitionOwners: { ...nested.definitionOwners, parent: 0 } };
  assert.equal(assertInspectorFillDefinitionOwner(parentRetired), false);
  for (const invalid of [
    { ...nested, main: 3 }, { ...nested, total: 4 }, { ...nested, open: false },
    { ...nested, legacyPickers: 1 }, { ...nested, legacyActive: true },
    ...[{ custom: 2 }, { surfaces: 2 }, { forms: 0 }, { aliases: 1 }, { customHosts: 0 }]
      .map(patch => ({ ...nested, definitionOwners: { ...nested.definitionOwners, ...patch } })),
    { ...formOnly, total: 1, definitionOwners: { ...owners, parentStop: 1 } },
  ]) assert.throws(() => assertInspectorFillDefinitionOwner(invalid));

  // Run the serialized DOM reader: nested Custom main must not masquerade as
  // the direct parent. Its regular mode remains the unchanged strict baseline.
  const counts = new Map([
    ['#inspector-body [data-design-section="fill"]', 1],
    ['#inspector-body [data-design-section="fill"][data-inspector-fill="react"]', 1],
    ['#editor-inspector-fill-root [data-editor-inspector-fill-host="react"]', 1],
    ['[data-paint-host-surface="main"] [data-paint-editor-root="true"]', 1],
    ['[data-paint-editor-root="true"]', 2],
    ['[data-editor-paint-host="react"]', 1],
    ['[data-editor-paint-host="react"] > [data-paint-host-surface="definition"]', 1],
    ['[data-editor-paint-host="react"] > [data-paint-host-surface="definition"] [data-paint-nested-definition="true"]', 1],
    ['[data-editor-paint-host="react"] > [data-paint-host-surface="definition"] [data-paint-definition-custom-host="true"]', 1],
    ['[data-editor-paint-host="react"] > [data-paint-host-surface="definition"] [data-paint-definition-custom-host="true"] > [data-paint-host-surface="main"] > [data-paint-editor-root="true"]', 1],
    ['[data-editor-paint-host="react"] > [data-paint-host-surface="definition"] [data-paint-definition-custom-host="true"] > [data-paint-host-surface="stop"] > [data-paint-editor-root="true"]', 1],
  ]);
  const read = vm.runInNewContext(`(${readInspectorFillOwnerEvidence.toString()})`, {
    URL, location: { href }, sessionStorage: { getItem: () => '1' },
    document: { querySelectorAll: selector => Array(counts.get(selector) || 0) },
    window: { FigmigEditorUI: { isInspectorFillReady: () => true, isPaintEditorReady: () => true, isPaintEditorOpen: () => false },
      FigmaViewerRuntime: { getStateSnapshot: () => ({ activeColorEditor: null }) } },
  });
  assert.deepEqual(plain(read({ definitions: true })), parentRetired);
  assert.equal(Object.hasOwn(read(), 'definitionOwners'), false);
});

test('setup failure still performs inert navigation, exact two-storage restoration and URL return; cleanup failures propagate', async () => {
  await optedIn(async () => {
    for (const failRestore of [false, true]) {
      const storage = entries => Object.defineProperties(Object.fromEntries(entries), {
        clear: { value() { for (const key of Object.keys(this)) delete this[key]; } },
        setItem: { value(key, value) { this[key] = String(value); } },
      });
      const local = [['kept-local', 'original']], session = [['kept-session', 'original']];
      const context = vm.createContext({ localStorage: storage(local), sessionStorage: storage(session),
        window: {}, document: { fonts: { ready: Promise.resolve() } }, requestAnimationFrame: callback => callback() });
      const events = [], checks = []; let waits = 0, evaluations = 0;
      const page = {
        url: () => href, request: { get: async () => ({ ok: () => true, json: async () => createInspectorFillFixture() }) },
        on: () => events.push('listen'), off: () => events.push('unlisten'), locator: () => ({}),
        goto: async url => events.push(['goto', url]), mouse: { up: async () => events.push('release') },
        waitForFunction: async () => { if (waits++ === 0) throw Error('Expected boot failure'); },
        evaluate: async (fn, arg) => {
          evaluations++;
          if (failRestore && String(fn).includes('for (const [key, value] of local)')) throw Error('Expected storage restore failure');
          return vm.runInContext(`(${fn.toString()})`, context)(arg);
        },
      };
      const oldError = console.error; console.error = () => {};
      let error;
      try { await captureInspectorFill({ page, checks, shot: async () => {} }); } catch (caught) { error = caught; }
      finally { console.error = oldError; }
      assert.ok(error);
      assert.match(error.message, failRestore ? /cleanup failed/ : /Expected boot failure/);
      assert.equal(events.at(-1), 'unlisten'); assert.ok(events.includes('release'));
      const navigations = events.filter(event => Array.isArray(event));
      assert.equal(navigations.at(-2)[1], 'http://127.0.0.1:8123/inspector-fill-fixture.json');
      assert.equal(navigations.at(-1)[1], href);
      if (!failRestore) {
        assert.deepEqual(Object.entries(context.localStorage), local);
        assert.deepEqual(Object.entries(context.sessionStorage), session);
      }
      assert.ok(evaluations >= 3); assert.deepEqual(checks, [], 'No success or cleanup pass is reported for a failed capture');
    }
  });
});

test('focus diagnostics flag cannot bypass Fill opt-in or exact manifest authorization', async () => {
  const key = 'FIGMIG_EDITOR_INSPECTOR_FILL_FOCUS_DIAGNOSTICS', previous = process.env[key];
  try {
    process.env[key] = '1';
    await optedIn(async () => {
      let observations = 0;
      const fixture = createInspectorFillFixture(); fixture.nodes[0].name = 'User data';
      const page = { url: () => href,
        request: { get: async () => ({ ok: () => true, json: async () => fixture }) },
        evaluate: async () => { observations++; throw Error('Unauthorized storage read'); },
        evaluateHandle: async () => { observations++; throw Error('Unauthorized observer'); } };
      await assert.rejects(captureInspectorFill({ page, checks: [], shot: async () => {} }), /exact private Fill manifest/);
      assert.equal(observations, 0);
      delete process.env.FIGMIG_EDITOR_INSPECTOR_FILL_CAPTURE;
      await assert.rejects(captureInspectorFill({ page, checks: [], shot: async () => {} }), /explicitly/);
      assert.equal(observations, 0);
    });
  } finally { if (previous === undefined) delete process.env[key]; else process.env[key] = previous; }
});

test('read-only focus observer preserves the immediate result, records removed identities and disposes bounded evidence resources', async () => {
  // These stubs test the observer bookkeeping only, not native focus behavior.
  const listeners = new Map(), frames = new Map(), timers = new Map();
  let clock = 0, sequence = 0, observer;
  const node = (tag, id, parent = null, attributes = {}) => ({
    tagName: tag, id, parent, attributes,
    get isConnected() { return this.root === true || this.parent?.isConnected === true; },
    getAttribute(key) { return this.attributes[key] ?? null; },
    contains(target) { for (let current = target; current; current = current.parent) if (current === this) return true; return false; },
    closest(selector) { return selector.startsWith('.design-fill-row') ? this.row || null : null; },
    querySelector() { return null; },
    focus() { assert.fail('Observation must never focus an element'); },
  });
  const body = node('DIV', 'inspector-body'); body.root = true;
  body.dataset = { inspectorPipelineAudit: JSON.stringify({ bodyCommits: 3, previewBegins: 1, unrelated: 'omit' }) };
  const makeSection = () => {
    const section = node('SECTION', '', body);
    section.grabbers = [0, 2].map(index => {
      const row = node('DIV', '', section, { 'data-layer-index': String(index) });
      row.row = row; row.querySelector = () => ({ value: index === 0 ? 'E6A44A' : 'AB78C8' });
      const grabber = node('DIV', '', row, { role: 'button' }); grabber.row = row; return grabber;
    });
    section.querySelector = selector => section.grabbers[selector.includes('data-layer-index="0"') ? 0 : 1];
    return section;
  };
  let currentSection = makeSection(); const originalSection = currentSection;
  body.querySelector = () => currentSection;
  const document = { activeElement: originalSection.grabbers[0],
    getElementById: id => id === body.id ? body : null,
    addEventListener: (type, callback) => listeners.set(type, callback),
    removeEventListener: (type, callback) => { assert.equal(listeners.get(type), callback); listeners.delete(type); } };
  const context = vm.createContext({ document, performance: { now: () => clock },
    MutationObserver: class {
      constructor(callback) { this.callback = callback; observer = this; }
      observe(target, options) { assert.equal(target, body); assert.deepEqual(plain(options), { childList: true, subtree: true }); }
      disconnect() { this.disconnected = true; }
    },
    requestAnimationFrame: callback => { const id = ++sequence; frames.set(id, callback); return id; },
    cancelAnimationFrame: id => frames.delete(id),
    setTimeout: (callback, delay) => { const id = ++sequence; timers.set(id, { callback, delay }); return id; },
    clearTimeout: id => timers.delete(id),
  });
  const diagnostic = vm.runInContext(`(${installInspectorFillFocusObserver.toString()})`, context)();
  assert.equal(frames.size, 0); assert.equal(timers.size, 0, 'No acceptance delay is scheduled before the real Home check');
  listeners.get('keyup')({ key: 'Home' });
  document.activeElement = originalSection.grabbers[1];
  listeners.get('focusin')({ type: 'focusin', target: document.activeElement, relatedTarget: originalSection.grabbers[0] });
  diagnostic.afterHomeNormalSettle(true);
  const drain = diagnostic.finish();
  originalSection.parent = null; currentSection = makeSection(); document.activeElement = body; clock = 16;
  observer.callback([{ target: body, removedNodes: [originalSection], addedNodes: [currentSection] }]);
  for (let i = 0; i < 70; i++) listeners.get('focusout')({ type: 'focusout', target: originalSection.grabbers[1], relatedTarget: body });
  const frame = () => { const callbacks = [...frames.values()]; frames.clear(); callbacks.forEach(callback => callback()); };
  frame(); clock = 32; frame();
  const delayed = [...timers.values()].find(timer => timer.delay === 250); clock = 250; delayed.callback();
  const report = plain(await drain);
  assert.deepEqual(report.samples.map(sample => sample.phase), ['initial-before-home', 'home-keyup', 'after-home-normal-settle', 'two-additional-raf', 'delayed-250ms']);
  assert.equal(report.samples[2].strictFocus, true, 'Later focus loss cannot rewrite the already-read strict acceptance result');
  assert.equal(report.samples[2].active.isCapturedDestination, true);
  assert.equal(report.samples[3].capturedDestination.connected, false);
  assert.equal(report.samples[3].currentSectionIsCaptured, false);
  assert.equal(report.samples[3].active.id, 'inspector-body');
  assert.deepEqual(report.samples[0].audit, { previewBegins: 1, bodyCommits: 3 });
  assert.ok(report.events.some(event => event.kind === 'childList' && event.removedCapturedDestination && event.removedCapturedSection));
  assert.equal(report.events.length, 48); assert.ok(report.dropped.events > 0);
  assert.equal(report.strictAcceptanceDelayed, false);
  assert.equal(listeners.size, 0); assert.equal(frames.size, 0); assert.equal(timers.size, 0); assert.equal(observer.disconnected, true);
  diagnostic.dispose();
  assert.doesNotThrow(() => JSON.stringify(report));
});
