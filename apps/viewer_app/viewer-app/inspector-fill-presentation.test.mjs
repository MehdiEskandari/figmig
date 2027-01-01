import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createInspectorFillPresentation } from './inspector-fill-presentation.js';
import { createFillSectionRenderer, frameSupportsBackgroundVisibleInExports } from '../inspector/fill-section.js';
import { createStrokeSectionRenderer } from '../inspector/stroke-section.js';
import { buildMixedInspectorSelectionAggregate } from './mixed-inspector-selection-utils.js';
import { paintColorVariableId } from '../data/paint-variable-bindings.js';
import * as utils from '../core/utils.js';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';

const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const native = (name, env) => Function('env', `with(env){return (${viewerFunctionSource(source, name)});}`)(env);
const escapeHtml = value => String(value).replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const active = (node, rest = {}) => ({ active: true, node, editable: true, ...rest });
const shape = (fills = [], extra = {}) => ({ id: 'shape', type: 'RECTANGLE', fills, ...extra });
const solid = (color = '#ffffff', extra = {}) => ({ type: 'SOLID', color, opacity: 1, ...extra });

function owners(variables = []) {
  const reads = [], variableById = new Map(variables.map(variable => [variable.id, variable]));
  const env = { utils, paintColorVariableId, variableById,
    designVariableDisplayName: variable => variable.name,
    shortType: value => String(value).toLowerCase().replaceAll('_', ' ').replace(/^./, value => value.toUpperCase()),
    sceneDocumentImageHref: paint => { reads.push(['asset', paint]); return paint?.imageUrl || paint?.posterUrl || ''; } };
  for (const name of ['rgbaParts', 'figmaColorChannelByte', 'rgbaToHex', 'colorHexToken',
    'paintDisplayColor', 'paintPreviewBackground', 'paintKindLabel', 'designVariableNameForPaint',
    'designVariableInspectorLabel', 'assetPreviewUrlForPaint']) env[name] = native(name, env);
  const deps = { ...env, clamp: utils.clamp,
    paintDisplayColor(paint, fallback) { reads.push(['color', paint]); return env.paintDisplayColor(paint, fallback); } };
  const projector = createInspectorFillPresentation(deps);
  function renderer(node, ui = {}) {
    const state = { activeColorEditor: ui.editor ? { nodeId: node.id, collection: ui.editor.collection, index: ui.editor.sourceIndex } : null,
      fillHexAutocomplete: ui.autocomplete ? { nodeId: node.id, collection: ui.autocomplete.collection, index: ui.autocomplete.sourceIndex } : null };
    let section;
    const render = createFillSectionRenderer({ ...deps, state, escapeHtml,
      selectedId: () => node.id, figmaIconMarkup: name => `<svg data-icon="${name}"></svg>`,
      designMenuIsOpen: id => id === `paint-apply-styles-${ui.libraryCollection}`,
      designSectionMarkup(id, title, _summary, body, actions, options) { section = { id, title, body, actions, options }; return `${actions}${body}`; },
    });
    return { ...render, section: () => section };
  }
  return { deps, projector, renderer, reads };
}

function compareRow(h, node, row, ui = {}) {
  const paint = node[row.collection][row.sourceIndex];
  const markup = h.renderer(node, ui).designFillRowMarkup(paint, row.sourceIndex, row.collection,
    { node, suppressVariableLabel: row.collection === 'fills' && !!node.sourceLocalObjectId });
  assert.match(markup, new RegExp(`data-layer-collection="${row.collection}"\\s+data-layer-index="${row.sourceIndex}"`));
  assert.equal(markup.includes('data-design-fill-hex-input="true"'), row.hex.present);
  assert.equal(markup.includes('data-design-fill-opacity-input="true"'), row.opacity.mode === 'input');
  assert.equal(markup.includes('data-design-fill-variable-detach="true"'), row.binding?.detachVisible || false);
  assert.equal(markup.includes('data-design-fill-row-grabber="true"'), row.controls.reorderVisible);
  assert.match(markup, new RegExp(`aria-checked="${row.visible}"`));
  assert.match(markup, new RegExp(`aria-label="${escapeHtml(row.valueAriaLabel).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`));
  if (row.hex.present) assert.match(markup, new RegExp(`value="${row.hex.value}"\\s+data-design-fill-hex-input`));
  if (row.opacity.mode === 'input') {
    assert.equal(Number(markup.match(/data-design-current-value="([^"]+)"/)?.[1]), row.opacity.value);
    assert.match(markup, new RegExp(`value="${row.opacity.label}"\\s+data-design-fill-opacity-input`));
  }
  if (row.opacity.mode === 'picker') {
    assert.match(markup, /class="design-fill-opacity-scrub"\s+type="button"/);
    assert.match(markup, new RegExp(`data-design-fill-opacity-value="true">${row.opacity.label}<`));
  }
  if (row.carrier === 'media') {
    assert.equal(markup.includes('has-preview'), !!row.preview.assetUrl);
    if (row.preview.assetUrl) assert.ok(markup.includes(`src="${escapeHtml(row.preview.assetUrl)}"`));
    else assert.ok(markup.includes(`data-icon="${row.preview.placeholderIcon}"`));
  } else assert.ok(markup.includes(`background:${escapeHtml(row.preview.background)}`));
  return markup;
}

test('Fill and shared Stroke projection are cold for inactive or absent routes before reading any record/helper', () => {
  const deps = new Proxy({}, { get() { assert.fail('inactive helper read'); } });
  const node = new Proxy({}, { get() { assert.fail('inactive node read'); } });
  const p = createInspectorFillPresentation(deps);
  for (const input of [undefined, {}, { active: false, node }, { active: true, node: null },
    ...['page', 'player', 'scale', 'grid', 'local-slice', 'tool', 'history', 'prototype', 'unknown']
      .map(route => ({ active: true, route, node }))]) {
    assert.equal(p.read(input).kind, 'absent');
    assert.deepEqual(p.paintRows(input, 'fills'), []);
    assert.deepEqual(p.paintRows(input, 'strokes'), []);
  }
  assert.equal(p.read({ active: true, route: 'connector', node }).kind, 'absent');
  assert.deepEqual(p.paintRows({ active: true, node }, 'effects'), []);
});

test('Fill reverses only presentation while shared Stroke rows retain exact source indices and native paint identity', () => {
  const paints = [solid('#ff0000'), solid('#00ff00'), solid('#0000ff')];
  const node = shape(paints, { strokes: paints }), h = owners();
  const fill = h.projector.read(active(node));
  assert.deepEqual(fill.rows.map(row => row.sourceIndex), [2, 1, 0]);
  assert.deepEqual(fill.rows.map(row => row.displayIndex), [0, 1, 2]);
  assert.deepEqual(h.reads.filter(([kind]) => kind === 'color').map(([, paint]) => paint), [...paints].reverse());
  h.reads.forEach(([kind, paint], index) => { if (kind === 'color') assert.strictEqual(paint, paints[2 - index]); });
  fill.rows.forEach(row => compareRow(h, node, row));
  const strokes = h.projector.paintRows(active(node, { route: 'connector' }), 'strokes');
  assert.deepEqual(strokes.map(row => row.sourceIndex), [0, 1, 2]);
  strokes.forEach(row => { compareRow(h, node, row); assert.equal(row.controls.reorder, false); });
  assert.deepEqual(node.fills, paints, 'native storage order stays intact');
});

test('solid color alpha and precise opacity remain independent from rounded percent labels', () => {
  const h = owners(), node = shape([solid('rgba(17, 34, 51, 0.2)', { opacity: 0.4567 })]);
  const row = h.projector.read(active(node)).rows[0];
  compareRow(h, node, row);
  assert.equal(row.hex.value, '112233');
  assert.equal(row.preview.color, 'rgba(17, 34, 51, 0.2)');
  assert.equal(row.opacity.value, 0.4567);
  assert.equal(row.opacity.label, '46');
  assert.equal(row.opacity.scrubStep, 0.004);
  assert.equal(row.opacity.placement, 'inline');
  for (const [value, expected] of [[undefined, 1], [-1, 0], [2, 1], [0, 0]]) {
    const item = shape([solid('#fff', { opacity: value })]), next = h.projector.read(active(item)).rows[0];
    compareRow(h, item, next); assert.equal(next.opacity.value, expected);
  }
});

test('gradients and media preserve native label, swatch, resource lookup and empty-media fallback', () => {
  const h = owners();
  for (const paint of [
    ...['GRADIENT_LINEAR', 'GRADIENT_RADIAL', 'GRADIENT_ANGULAR', 'GRADIENT_DIAMOND']
      .map(type => ({ type, stops: [{ color: '#00ff88', position: 0.126 }, { color: '#992f42', position: 1 }], opacity: 0.603 })),
    { type: 'IMAGE', imageUrl: 'data:image/png;base64,AA==', opacity: 1 },
    { type: 'VIDEO', posterUrl: '/jobs/private/poster.png', opacity: 0.8 },
    { type: 'IMAGE', imageRef: '', opacity: 1 }, { type: 'VIDEO', videoRef: '', opacity: 1 },
  ]) {
    const node = shape([paint]), row = h.projector.read(active(node)).rows[0];
    compareRow(h, node, row);
    assert.equal(row.hex.present, false);
    assert.equal(row.opacity.placement, 'trailing');
    if (row.carrier === 'media') assert.ok(h.reads.some(([kind, value]) => kind === 'asset' && value === paint));
    if (paint.type === 'GRADIENT_LINEAR' || paint.type === 'GRADIENT_RADIAL')
      assert.equal(row.preview.background, 'linear-gradient(90deg, #00ff88 13%, #992f42 100%)');
    else if (paint.type.startsWith('GRADIENT')) assert.equal(row.preview.background, '#00ff88', 'native row fallback is not a fabricated full-gradient preview');
  }
});

test('only an explicit resolved binding creates a variable carrier; equal color and missing definitions do not', () => {
  const h = owners([{ id: 'white', name: 'Colors/Surface/White' }]);
  for (const binding of [{ colorVariableId: 'white' }, { boundVariables: { color: { id: 'white' } } },
    { variableBindings: [{ field: 'COLOR', value: { type: 'ALIAS', aliasId: 'white' } }] }]) {
    const node = shape([solid('#ffffff', binding)]), row = h.projector.read(active(node)).rows[0];
    compareRow(h, node, row);
    assert.equal(row.binding.id, 'white');
    assert.equal(row.carrier, 'variable');
    assert.equal(row.binding.displayLabel, 'Colors/Surface/White');
    assert.equal(row.valueAriaLabel, 'Color Variable Colors/Surface/White with value #FFF · 100%');
    assert.equal(row.hex.present, false); assert.equal(row.opacity.present, false);
  }
  const equal = shape([solid('#ffffff')]), equalRow = h.projector.read(active(equal)).rows[0];
  compareRow(h, equal, equalRow); assert.equal(equalRow.binding, null); assert.equal(equalRow.carrier, 'solid');
  const missing = shape([solid('#fff', { colorVariableId: 'missing' })]), missingRow = h.projector.read(active(missing)).rows[0];
  compareRow(h, missing, missingRow);
  assert.equal(missingRow.binding.id, 'missing'); assert.equal(missingRow.binding.label, '');
  assert.equal(missingRow.carrier, 'solid'); assert.equal(missingRow.controls.detachVariable, false);
});

test('local Fill suppresses its known variable label while the reused local Stroke row does not', () => {
  const paint = solid('#fff', { colorVariableId: 'white' }), node = shape([paint], { sourceLocalObjectId: 'local', strokes: [paint] });
  const h = owners([{ id: 'white', name: 'White' }]);
  const fill = h.projector.read(active(node, { route: 'local-primitive' })).rows[0];
  const stroke = h.projector.paintRows(active(node, { route: 'local-primitive' }), 'strokes')[0];
  compareRow(h, node, fill); compareRow(h, node, stroke);
  assert.equal(fill.binding.suppressed, true); assert.equal(fill.hex.present, true); assert.equal(fill.opacity.present, true);
  assert.equal(stroke.binding.suppressed, false); assert.equal(stroke.carrier, 'variable'); assert.equal(stroke.opacity.present, false);
});

test('actual mixed aggregation yields replacement rather than primary paint/style leakage, including unequal stacks', () => {
  const h = owners();
  for (const nodes of [
    [shape([solid('#fff')], { fillStyleRef: { id: 'primary' }, fillStyleName: 'Primary style' }), shape([solid('#000')])],
    [shape([]), shape([solid('#fff'), { type: 'IMAGE' }])],
    [shape([solid('#fff')], { sourceLocalObjectId: 'local' }), shape([{ type: 'GRADIENT_LINEAR', stops: [] }])],
  ]) {
    const aggregate = buildMixedInspectorSelectionAggregate(nodes.map(inspectorNode => ({ inspectorNode })));
    assert.equal(aggregate.__mixedSelectionValues.fills.kind, 'mixed');
    const before = structuredClone(aggregate), snapshot = h.projector.read(active(aggregate, { route: 'mixed' }));
    assert.equal(snapshot.kind, 'mixed'); assert.equal(snapshot.header.addMode, 'replace');
    assert.equal(snapshot.replacementText, 'Click + to replace mixed content');
    assert.deepEqual(snapshot.rows, []); assert.equal(snapshot.style, null);
    assert.equal(snapshot.disclosure.fixedOpen, false);
    assert.deepEqual(aggregate, before);
  }
});

test('shared mixed rows keep the native opacity-picker control, while unsupported aggregate paints are absent', () => {
  const h = owners(), fills = [solid('#abcdef', { opacity: 0.61 })];
  const aggregate = buildMixedInspectorSelectionAggregate([shape(fills), shape(structuredClone(fills))]);
  const snapshot = h.projector.read(active(aggregate, { route: 'mixed-text' }));
  assert.equal(snapshot.kind, 'rows'); assert.equal(snapshot.multi, true);
  compareRow(h, aggregate, snapshot.rows[0]);
  assert.equal(snapshot.rows[0].opacity.mode, 'picker'); assert.equal(snapshot.rows[0].opacity.scrubbable, false);
  const malformed = buildMixedInspectorSelectionAggregate([shape([{ color: '#fff' }]), shape(fills)]);
  assert.equal(malformed.__mixedSelectionValues.fills.kind, 'unsupported');
  h.reads.length = 0;
  assert.equal(h.projector.read(active(malformed, { route: 'mixed' })).kind, 'absent');
  assert.deepEqual(h.projector.paintRows(active(malformed)), []); assert.deepEqual(h.reads, []);
  const empty = buildMixedInspectorSelectionAggregate([shape([]), shape([])]);
  assert.equal(h.projector.read(active(empty, { route: 'mixed' })).kind, 'empty');
  const explicitMixedText = { ...malformed, __mixedSelectionValues: { fills: { kind: 'mixed', compatible: false } } };
  assert.equal(h.projector.read(active(explicitMixedText, { route: 'mixed-text' })).kind, 'mixed');
  assert.equal(h.projector.read(active(explicitMixedText, { route: 'mixed' })).kind, 'absent');
});

test('named styles use the first visible source paint and suppress ordinary rows/header controls', () => {
  const h = owners(), node = shape([solid('#112233', { visible: false }), solid('#445566'), solid('#778899')],
    { fillStyleRef: { nodeId: 'style' }, fillStyleName: '  Brand / Surface  ' });
  const ui = { libraryCollection: 'fills' }, snapshot = h.projector.read(active(node), ui);
  assert.equal(snapshot.kind, 'style'); assert.equal(snapshot.header, null); assert.deepEqual(snapshot.rows, []);
  assert.equal(snapshot.style.name, 'Brand / Surface'); assert.equal(snapshot.style.sourceIndex, 1);
  assert.equal(snapshot.style.background, '#445566'); assert.equal(snapshot.style.libraryOpen, true);
  assert.deepEqual(snapshot.disclosure, { defaultOpen: true, fixedOpen: true, forceClosed: false, semanticHeading: true });
  for (const extra of [{ fillStyleRef: null }, { fillStyleName: '  ' }]) assert.equal(h.projector.read(active({ ...node, ...extra })).kind, 'rows');
  const hidden = { ...node, fills: node.fills.map(paint => ({ ...paint, visible: false })) };
  assert.equal(h.projector.read(active(hidden)).style.sourceIndex, 0);
  assert.equal(h.projector.read(active({ ...node, fills: [] })).style.sourceIndex, null);
});

test('empty/open and single-frame export capability match the native section gate exactly', () => {
  const h = owners();
  for (const node of [shape([]), shape([solid()]), shape([solid()], { type: 'FRAME', exportSettings: [{}] }),
    shape([solid()], { type: 'FRAME', exportSettings: [{}], backgroundVisible: false }),
    shape([solid()], { type: 'FRAME', exportSettings: [] }), shape([solid()], { type: 'INSTANCE', exportSettings: [{}] }),
    shape([solid()], { type: 'FRAME', sourceLocalObjectId: 'local', exportSettings: [{}] })]) {
    const snapshot = h.projector.read(active(node));
    assert.deepEqual(snapshot.disclosure, { defaultOpen: node.fills.length > 0, fixedOpen: node.fills.length > 0, forceClosed: node.fills.length === 0, semanticHeading: true });
    assert.equal(!!snapshot.exportVisibility, frameSupportsBackgroundVisibleInExports(node));
    if (snapshot.exportVisibility) assert.equal(snapshot.exportVisibility.checked, node.backgroundVisible !== false);
    assert.equal(snapshot.header.addMode, 'append'); assert.equal(snapshot.header.openLibrary, true);
  }
});

test('read-only and inert keep the same scalar controls but separate inspection from mutations', () => {
  const h = owners(), node = shape([solid()]);
  const editable = h.projector.read(active(node)), readOnly = h.projector.read(active(node, { editable: false }));
  assert.equal(readOnly.rows[0].hex.present, editable.rows[0].hex.present);
  assert.equal(readOnly.rows[0].opacity.present, editable.rows[0].opacity.present);
  assert.equal(readOnly.rows[0].controls.openEditor, true);
  assert.equal(readOnly.header.openLibrary, true); assert.equal(readOnly.header.add, false);
  for (const key of ['toggleVisibility', 'remove', 'reorder']) assert.equal(readOnly.rows[0].controls[key], false);
  assert.equal(readOnly.rows[0].hex.enabled, false); assert.equal(readOnly.rows[0].opacity.enabled, false);
  const inert = h.projector.read(active(node, { inert: true }));
  assert.equal(inert.rows[0].controls.openEditor, false); assert.equal(inert.header.openLibrary, false);
  assert.equal(h.projector.read({ active: true, node }).header.add, false, 'mutation permission is explicit');
});

test('only caller-scoped scalar source index and collection descriptors paint active editor/autocomplete states', () => {
  const h = owners(), node = shape([solid(), solid('#000')]);
  const ui = { editor: { collection: 'fills', sourceIndex: 1 }, autocomplete: { collection: 'fills', sourceIndex: 0 }, libraryCollection: 'strokes' };
  const snapshot = h.projector.read(active(node), ui);
  for (const row of snapshot.rows) {
    const markup = compareRow(h, node, row, ui);
    assert.equal(/class="design-fill-row[^\"]* is-active/.test(markup), row.active);
    const input = markup.match(/<input\s+class="design-fill-value-hex"[^>]*>/)?.[0];
    assert.equal(input?.includes('aria-expanded="true"'), row.autocompleteOpen);
  }
  assert.equal(snapshot.header.libraryOpen, false);
  assert.equal(snapshot.rows[0].active, true); assert.equal(snapshot.rows[1].autocompleteOpen, true);
  assert.ok(h.projector.read(active(node), { editor: { collection: 'strokes', sourceIndex: 1 } }).rows.every(row => !row.active));
});

test('point-edit Fill remains available and placeholder Pattern/Custom rows do not claim renderer support', () => {
  const h = owners();
  for (const route of ['vector-point', 'local-vector-point', 'local-vector', 'line']) {
    const node = shape([solid()], { type: 'VECTOR' });
    assert.equal(h.projector.read(active(node, { route })).kind, 'rows');
  }
  for (const paint of [{ type: 'PATTERN', patternSourceNodeId: 'pattern' }, { type: 'CUSTOM', shaderPreview: 'linear-gradient(red, blue)' }]) {
    const node = shape([paint]), row = h.projector.read(active(node)).rows[0];
    compareRow(h, node, row); assert.equal(row.carrier, 'solid'); assert.equal(row.hex.present, true);
    assert.equal(Object.hasOwn(row, 'renderable'), false);
  }
});

test('DTOs are deeply immutable JSON data detached from every source paint, reference and nested variable definition', () => {
  const variable = { id: 'white', name: 'White', privateDefinition: { mutate() {} } }, h = owners([variable]);
  const node = shape([{ type: 'GRADIENT_LINEAR', opacity: 0.473, stops: [{ color: '#123456', position: 0 }, { color: '#abcdef', position: 1 }],
    vectorPaths: [{ svgPath: 'private' }], callback() {} }, solid('#fff', { colorVariableId: 'white' })]);
  const snapshot = h.projector.read(active(node)), serialized = JSON.stringify(snapshot);
  function validate(value) {
    if (value === null || ['string', 'boolean'].includes(typeof value)) return;
    if (typeof value === 'number') { assert.ok(Number.isFinite(value)); return; }
    assert.equal(typeof value, 'object'); assert.ok(Object.isFrozen(value));
    assert.ok(Array.isArray(value) || Object.getPrototypeOf(value) === Object.prototype);
    Object.values(value).forEach(validate);
  }
  validate(snapshot); assert.deepEqual(JSON.parse(serialized), snapshot);
  assert.throws(() => { snapshot.rows[0].binding.label = 'bad'; }, TypeError);
  assert.equal(Object.isFrozen(node), false); assert.equal(Object.isFrozen(node.fills[0].stops), false);
  node.fills[0].stops[0].color = '#000000'; node.fills.reverse(); variable.name = 'Changed';
  assert.equal(JSON.stringify(snapshot), serialized);
  for (const banned of ['vectorPaths', 'privateDefinition', 'callback', 'fillStyleRef', 'stops']) assert.equal(serialized.includes(`"${banned}"`), false);
});


test('the active Stroke section consumes the shared row projection policy in forward order and retains its own header', () => {
  const node = shape([], { strokes: [solid('#112233'), solid('#445566'), solid('#778899')], strokeWeight: 2 });
  const h = owners(), rows = h.projector.paintRows(active(node), 'strokes');
  const fill = h.renderer(node), calls = [];
  const stroke = createStrokeSectionRenderer({
    state: {}, utils, escapeHtml, figmaIconMarkup: name => `<svg data-icon="${name}"></svg>`,
    designSectionMarkup: (_id, _title, _summary, body, actions) => `${actions}${body}`,
    designControlDataAttrs: () => '', designMenuIsOpen: () => false,
    strokeSideWeights: () => ({}), STROKE_ALIGN_OPTIONS: [], STROKE_ENDPOINT_OPTIONS: [],
    STROKE_JOIN_OPTIONS: [], STROKE_SIDE_OPTIONS: [],
    getFillSectionRenderer: () => ({ ...fill,
      designFillRowMarkup(paint, index, collection, options) {
        calls.push({ paint, index, collection, node: options.node });
        return fill.designFillRowMarkup(paint, index, collection, options);
      },
    }),
  });
  const markup = stroke.designStrokeSectionMarkup(node);
  assert.deepEqual(calls.map(call => call.index), rows.map(row => row.sourceIndex));
  calls.forEach((call, index) => {
    assert.strictEqual(call.paint, node.strokes[index]); assert.strictEqual(call.node, node);
    assert.equal(call.collection, 'strokes');
    assert.equal(rows[index].hex.value, h.deps.colorHexToken(h.deps.paintDisplayColor(call.paint)));
  });
  assert.match(markup, /aria-label="Add stroke fill"/);
  assert.match(markup, /aria-label="Stroke, Apply styles and variables"/);
  assert.doesNotMatch(markup, /data-design-fill-row-grabber/);
});

test('gradient binding retains the native gradient carrier while detachment replaces the opacity control', () => {
  const h = owners([{ id: 'gradient-color', name: 'Brand/Color' }]);
  const node = shape([{ type: 'GRADIENT_LINEAR', opacity: 0.625, colorVariableId: 'gradient-color',
    stops: [{ color: '#123456', position: 0 }, { color: '#abcdef', position: 1 }] }]);
  const row = h.projector.read(active(node)).rows[0];
  compareRow(h, node, row);
  assert.equal(row.carrier, 'gradient'); assert.equal(row.valueLabel, 'Linear');
  assert.equal(row.binding.chipVisible, false); assert.equal(row.binding.detachVisible, true);
  assert.equal(row.opacity.present, false); assert.equal(row.hex.present, false);
  assert.equal(row.opacity.value, 0.625);
});
