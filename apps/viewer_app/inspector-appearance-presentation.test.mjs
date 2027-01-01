import test from 'node:test';
import assert from 'node:assert/strict';
import { createInspectorAppearancePresentation } from './viewer-app/inspector-appearance-presentation.js';
import { createAppearanceSectionRenderer } from './inspector/testfixtures/appearance-section-native.fixture.mjs';
import { decodedCornerRadiiValues } from './viewer-app/corner-smoothing-geometry.js';
import { buildMixedInspectorSelectionAggregate } from './viewer-app/mixed-inspector-selection-utils.js';
import { createLocalObjectRecordUtils } from './viewer-app/local-object-record-utils.js';
import { APPEARANCE_BLEND_MODE_GROUPS } from './viewer-app/inspector-options-data.js';
import { createNumericScrubController } from './viewer-app/numeric-scrub-controller.js';

const escapeHtml = value => String(value ?? '').replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const decode = value => String(value ?? '').replaceAll('&quot;', '"').replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&');
const rect = (id = 'rect', extra = {}) => ({ id, type: 'RECTANGLE', width: 110, height: 75, opacity: 1, cornerRadius: 4, visible: true, ...extra });
const alias = aliasId => ({ type: 'ALIAS', aliasId });
const bound = (field, id) => ({ field, value: alias(id) });
const collection = (id, name, extra = {}) => ({ id, name, defaultModeId: 'light', modes: [{ id: 'light', name: 'Light' }, { id: 'dark', name: 'Dark' }], ...extra });
const source = (node, extra = {}) => ({ active: true, route: 'node', node, ...extra });
const field = (snapshot, target) => snapshot.fields.find(entry => entry.target === target);

function owners({ nodes = [], children = [], variables = [], collections = [], inherited = new Map(), activeModes, variant = () => false, revision } = {}) {
  const nodeById = new Map(nodes.map(node => [node.id, node])), childrenById = new Map(children);
  const variableById = new Map(variables.map(variable => [variable.id, variable]));
  const variableCollectionById = new Map(collections.map(value => [value.id, value]));
  const deps = { nodeById, childrenById, variableById, variableCollectionById,
    formatMetric: String, formatPercent: value => `${Math.round(value * 100)}%`, variableDisplayName: variable => variable.name || variable.id,
    selectionHasVariantOwner: variant, variableBindingRevision: revision,
    activeVariableModesForNode: activeModes || (node => new Map((node.variableModeBySet || []).map(entry => [entry.setId, entry.modeId]))),
    inheritedVariableModesForNode: () => inherited };
  const native = expanded => createAppearanceSectionRenderer({
    state: { appearanceIndividualCornersOpen: expanded }, ...deps,
    variableCollections: collections, designVariableDisplayName: deps.variableDisplayName,
    designSelectionHasVariantOwner: deps.selectionHasVariantOwner,
    utils: { formatMetric: deps.formatMetric, formatPercent: deps.formatPercent, clamp: (n, min, max) => Math.min(max, Math.max(min, n)) },
    escapeHtml, figmaIconMarkup: name => `<svg data-icon="${name}"></svg>`,
    designSectionMarkup: (_id, _title, _summary, body, actions) => `${actions || ''}${body}`,
    designControlDataAttrs: options => Object.entries(options || {}).filter(([, value]) => value !== undefined)
      .map(([key, value]) => `data-design-${key}="${escapeHtml(value)}"`).join(' '),
    designFlyoutPositionBelow: () => ({ left: 0, top: 0 }), designInspectorSidePopoverPosition: () => ({ left: 0, top: 0 }),
    designMenuIsOpen: () => false, figmaCornerRadiiValues: decodedCornerRadiiValues, APPEARANCE_BLEND_MODE_GROUPS,
  });
  return { deps, projector: createInspectorAppearancePresentation(deps), native };
}

function nativeField(markup, label) {
  for (const match of markup.matchAll(/<label\b[^>]*>([\s\S]*?)<\/label>/g)) {
    const input = match[1].match(/<input\b[^>]*>/)?.[0];
    if (!input || !input.includes(`aria-label="${escapeHtml(label)}"`)) continue;
    return { editorValue: decode(input.match(/\bvalue="([^"]*)"/)?.[1]),
      placeholder: decode(input.match(/\bplaceholder="([^"]*)"/)?.[1]), editable: !/\sdisabled(?:\s|>)/.test(input),
      scrubbable: /class="[^"]*design-appearance-field-icon[^"]* is-scrubbable"/.test(match[1]),
      current: match[1].match(/data-design-current-value="([^"]*)"/)?.[1] };
  }
  return null;
}

function compareFields(node, owner, expanded = false) {
  const snapshot = owner.projector.read(source(node), { individualCornersOpen: expanded });
  const markup = owner.native(expanded).figmaAppearanceSectionMarkup(node);
  for (const projected of snapshot.fields.filter(value => !value.binding)) {
    const native = nativeField(markup, projected.label);
    assert.ok(native, projected.label);
    assert.equal(projected.editorValue, native.editorValue, projected.label);
    assert.equal(projected.placeholder, native.placeholder, projected.label);
    assert.equal(projected.editable, native.editable, projected.label);
    assert.equal(projected.scrubbable, native.scrubbable, projected.label);
    assert.equal(projected.value, native.current === undefined ? null : Number(native.current), projected.label);
  }
  return { snapshot, markup };
}

test('both read and menu are cold for absent/inactive/point/Scale/player routes before any dependency or record access', () => {
  const deps = new Proxy({}, { get() { assert.fail('Inactive Appearance read a native dependency'); } });
  const projector = createInspectorAppearancePresentation(deps);
  const poison = new Proxy({}, { get() { assert.fail('Inactive Appearance read a source record'); } });
  for (const input of [undefined, {}, { active: false, node: poison }, ...['vector-point', 'scale', 'slice', 'page', 'tool', 'player', 'inactive', 'unknown']
    .map(route => ({ active: true, node: poison, route }))]) {
    const snapshot = projector.read(input, { individualCornersOpen: true });
    assert.equal(snapshot.visible, false); assert.equal(snapshot.fields.length, 0);
    for (const descriptor of [{ kind: 'blend', source: 'row' }, { kind: 'variable-mode-main' }, { kind: 'variable-mode', source: 'main', collectionId: 'theme' }]) {
      assert.equal(projector.menu(input, descriptor), null);
    }
  }
  assert.equal(projector.read({ active: true, node: null }).visible, false);
});

test('ordinary opacity rounds its edit percent while uniform and unequal corner editors retain native authored fractions', () => {
  const node = rect('fractional', { opacity: 0.3333, cornerRadii: { topLeft: 3.25, topRight: 7.5, bottomRight: 12.75, bottomLeft: 1.125 } });
  const owner = owners({ nodes: [node] });
  const { snapshot } = compareFields(node, owner);
  assert.equal(field(snapshot, 'opacity').value, 33);
  assert.equal(field(snapshot, 'cornerRadius').mixed, true);
  assert.equal(field(snapshot, 'cornerRadius').value, null);
  assert.equal(field(snapshot, 'cornerRadius').scrubKind, 'delta');
  assert.equal(field(snapshot, 'cornerRadius').scrubValue, 0);
  assert.equal(Object.hasOwn(snapshot, 'cornerRadii'), false, 'Native scrub baseline must not become UI state');
  const expanded = compareFields(node, owner, true).snapshot;
  assert.deepEqual(expanded.fields.slice(2).map(entry => [entry.target, entry.value]), [
    ['topLeft', 3.25], ['topRight', 7.5], ['bottomLeft', 1.125], ['bottomRight', 12.75],
  ]);
  assert.equal(expanded.fields.slice(2).every(entry => entry.manualEditOnValue), true);
  compareFields(rect('uniform', { cornerRadius: 12.75 }), owner, true);
});

test('mixed document/local and mixed Text use the actual native aggregate instead of primary-only values', () => {
  const localRecord = { id: 'local', pageId: 'page', kind: 'rectangle', type: 'RECTANGLE', x: 0, y: 0, width: 100, height: 70, opacity: 0.8, cornerRadius: 6 };
  const page = { id: 'page', type: 'PAGE' };
  const localTools = createLocalObjectRecordUtils({ state: { localObjects: [localRecord] }, pageById: new Map([['page', page]]),
    currentPage: () => page, sanitizeLocalObjectParentId: () => null, worldRectForItem: item => item,
    currentPageBackgroundColor: () => '#FFFFFF', rgbaParts: () => ({ r: 255, g: 255, b: 255, a: 1 }) });
  const local = localTools.inspectorNodeForLocalObject(localTools.normalizeLocalObjectRecord(localRecord));
  const aggregate = buildMixedInspectorSelectionAggregate([rect(), local]);
  const owner = owners();
  const snapshot = compareFields(aggregate, owner, true).snapshot;
  assert.equal(snapshot.multi, true);
  assert.equal(field(snapshot, 'opacity').mixed, true); assert.equal(field(snapshot, 'opacity').editorValue, '');
  assert.equal(field(snapshot, 'opacity').scrubbable, false); assert.equal(field(snapshot, 'cornerRadius').scrubbable, false);
  assert.equal(field(snapshot, 'topLeft').scrubbable, true, 'Do not silently disable the native individual-corner aggregate handle');
  const scrubState = {};
  const controller = createNumericScrubController({ state: scrubState, el: {},
    documentRef: { body: { classList: { add() {} } } }, windowRef: {},
    setPointerCaptureSafe() {}, numericScrubUsesFixedSpeed: () => false,
    designInlineFieldLiveCommitsMutation: () => false, clearPaintMutationRefresh() {},
    createNumericScrubInteractionId: () => 'test' });
  controller.beginNumericScrub({ classList: { contains: () => true }, dataset: { designProperty: 'topLeft' },
    querySelector: () => null, closest: () => null, ownerDocument: {} }, { pointerId: 1, clientX: 10, clientY: 20, preventDefault() {}, stopPropagation() {} });
  assert.equal(field(snapshot, 'topLeft').scrubValue, scrubState.numericScrub.initialValue,
    'Native mixed per-corner handle has no current scalar and starts at zero; its first value is not an invented primary average');
  const mixedText = { ...buildMixedInspectorSelectionAggregate([rect('a', { type: 'TEXT' }), rect('b', { type: 'TEXT', cornerRadius: 8 })]), __mixedTextSelection: true };
  const text = compareFields(mixedText, owner, true).snapshot;
  assert.equal(text.individualCorners.supported, false); assert.equal(field(text, 'cornerRadius').editable, false);
  assert.equal(text.applyVariableProperty, true);
});

test('Text, Ellipse, Line and Arrow disable corners while general mixed unsupported shapes retain their native aggregate capability', () => {
  const owner = owners();
  for (const type of ['TEXT', 'ELLIPSE', 'LINE', 'ARROW']) {
    const snapshot = compareFields(rect(type, { type }), owner, true).snapshot;
    assert.equal(field(snapshot, 'opacity').editable, true); assert.equal(field(snapshot, 'cornerRadius').editable, false);
    assert.equal(snapshot.individualCorners.open, false); assert.equal(snapshot.smoothing, null);
  }
  const aggregate = buildMixedInspectorSelectionAggregate([rect('a', { type: 'ELLIPSE' }), rect('b', { type: 'LINE' })]);
  const snapshot = compareFields(aggregate, owner, true).snapshot;
  assert.equal(snapshot.individualCorners.supported, true); assert.equal(field(snapshot, 'cornerRadius').editable, true);
});

test('Count/Ratio capability, native fallback order and expanded suppression match the historical renderer comparison', () => {
  const owner = owners();
  for (const node of [rect('polygon', { type: 'REGULAR_POLYGON', pointCount: 5 }), rect('star', { type: 'STAR', count: 5.7, innerRatio: 0.382 }),
    rect('tool', { type: 'VECTOR', nativeToolKind: 'star', appearanceCount: 7, starInnerRatio: 0.45 })]) {
    const snapshot = compareFields(node, owner).snapshot;
    assert.ok(field(snapshot, 'count')); assert.equal(field(snapshot, 'count').min, 0);
    assert.equal(field(compareFields(node, owner, true).snapshot, 'count'), undefined);
  }
  const hiddenShape = rect('stale', { shapeType: 'STAR', pointCount: 6 });
  assert.equal(field(compareFields(hiddenShape, owner).snapshot, 'count'), undefined);
  assert.equal(field(compareFields(rect('vector', { type: 'VECTOR', pointCount: 6 }), owner).snapshot, 'count'), undefined);
});

test('smoothing projects normalized/percent-like source values with native clamping and no geometry transport', () => {
  const owner = owners();
  for (const [value, percent] of [[0.6, 60], [60, 60], [-1, 0], [300, 100], [NaN, 0]]) {
    const node = rect('smooth', { cornerSmoothing: value });
    const snapshot = owner.projector.read(source(node), { individualCornersOpen: true });
    const native = owner.native(true).designAppearanceCornerSmoothingPopoverMarkup(node, { left: 500, right: 530, top: 300, bottom: 330 });
    assert.equal(snapshot.smoothing.percent, percent);
    assert.ok(native.includes(`value="${percent}" aria-label="Corner smoothing"`));
    assert.ok(native.includes(`value="${percent}%" aria-label="Corner smoothing percentage"`));
    assert.equal(Object.hasOwn(snapshot, 'vectorPaths'), false);
  }
  assert.equal(owner.projector.read(source(rect())).smoothing, null);
});

test('blend projection distinguishes implicit defaults, explicit Normal, child containers, local SCREEN and Mixed', () => {
  const owner = owners({ children: [['container', ['child']]] });
  for (const node of [rect(), rect('frame', { type: 'FRAME' }), rect('container', { type: 'GROUP' }),
    rect('normal', { blendMode: 'NORMAL', blendModeApplied: true }), rect('local', { sourceLocalObjectId: 'local', blendMode: 'SCREEN' }),
    rect('mixed', { __mixedSelection: true, __mixedSelectionValues: { blendMode: { kind: 'mixed' } } })]) {
    const snapshot = owner.projector.read(source(node)), native = owner.native(false).figmaAppearanceSectionMarkup(node);
    assert.equal(snapshot.blend.applied, native.includes('aria-label="Remove blend mode"'));
    assert.equal(snapshot.blend.row, native.includes('class="design-appearance-blend-row"'));
    assert.equal(snapshot.blend.header === 'apply', native.includes('aria-label="Apply blend mode"'));
    if (snapshot.blend.row) assert.ok(native.includes(`>${escapeHtml(snapshot.blend.label)}</span>`));
    const descriptor = { kind: 'blend', source: snapshot.blend.applied ? 'row' : 'header' };
    const menu = owner.projector.menu(source(node), descriptor);
    const html = descriptor.source === 'header'
      ? owner.native(false).designAppearanceBlendMenuMarkup(node, { left: 400, right: 430, top: 650, bottom: 680 })
      : owner.native(false).designAppearanceBlendSelectMenuMarkup(node, { left: 400, right: 430, top: 350, bottom: 380 });
    assert.equal(menu.role, descriptor.source === 'header' ? 'menu' : 'listbox');
    assert.deepEqual(menu.groups.flat().map(option => option.value), APPEARANCE_BLEND_MODE_GROUPS.flat().map(option => option.value));
    for (const option of menu.groups.flat()) {
      const tag = html.match(new RegExp(`<[^>]*data-design-value="${option.value}"[^>]*>`))?.[0];
      assert.ok(tag, option.value);
      assert.ok(tag.includes(`aria-${descriptor.source === 'header' ? 'checked' : 'selected'}="${option.selected}"`));
    }
    assert.equal(owner.projector.menu(source(node), { kind: 'blend', source: descriptor.source === 'row' ? 'header' : 'row' }), null);
  }
  assert.equal(owner.projector.read(source(rect('local', { sourceLocalObjectId: 'local', blendMode: 'SCREEN' }))).blend.applied, true);
  assert.equal(owner.projector.read(source(rect('local', { sourceLocalObjectId: 'local', blendMode: 'NORMAL' }))).blend.applied, false);
});

test('visibility hidden/Mixed/bound metadata and numeric variable chips use the existing binding helper', () => {
  const variables = [{ id: 'visible', name: 'Controls/Visible' }, { id: 'opacity', name: 'Tone/Alpha' }, { id: 'radius', name: 'Shape/Radius' }];
  const owner = owners({ variables });
  const node = rect('bound', { visible: false, variableBindings: [bound('VISIBLE', 'visible'), bound('OPACITY', 'opacity'), bound('CORNER_RADIUS', 'radius')] });
  const snapshot = owner.projector.read(source(node), { individualCornersOpen: true });
  const native = owner.native(true).figmaAppearanceSectionMarkup(node);
  assert.equal(snapshot.visibility.checked, true); assert.equal(snapshot.visibility.binding.name, 'Controls/Visible');
  assert.ok(native.includes(`aria-label="${snapshot.visibility.label}"`)); assert.ok(native.includes(`title="${snapshot.visibility.title}"`));
  for (const target of ['opacity', 'cornerRadius', ...['topLeft', 'topRight', 'bottomLeft', 'bottomRight']]) {
    const item = field(snapshot, target);
    assert.equal(item.editable, false); assert.equal(item.scrubbable, false); assert.equal(item.binding.detachable, true);
    assert.ok(native.includes(`data-appearance-variable-carrier="${item.binding.id}"`));
  }
  assert.deepEqual(field(snapshot, 'topLeft').binding.fields, ['CORNER_RADIUS']);
  const mixed = owner.projector.read(source(rect('mixed', { __mixedSelection: true, __mixedSelectionValues: { visible: { kind: 'mixed' } } })));
  assert.equal(mixed.visibility.checked, 'mixed'); assert.equal(mixed.visibility.label, 'Toggle visibility for selected layers');
  const local = owner.projector.read(source({ ...node, sourceLocalObjectId: 'local' }));
  assert.equal(local.visibility.binding, null); assert.equal(local.visibility.variablePicker, false); assert.equal(field(local, 'opacity').binding, null);
});

test('descendant/instance-master paints, effect gradients, alias cycles and explicit modes retain native collection order without parent rows', () => {
  const collections = [collection('z', 'Zulu'), collection('mapped', 'Mapped tokens'), collection('a', 'Alpha')];
  const variables = [
    { id: 'surface', collectionId: 'z', valuesByMode: { light: alias('mapped-color') } },
    { id: 'mapped-color', collectionId: 'mapped', value: alias('surface') },
    { id: 'effect', collectionId: 'a' },
  ];
  const root = rect('parent', { type: 'FRAME' }), child = rect('child', { type: 'INSTANCE', symbolId: 'master' });
  const master = rect('master', { fills: [{ type: 'SOLID', colorVariableId: 'surface' }], effects: [{ gradientStops: [{ colorVariableId: 'effect' }] }] });
  const owner = owners({ nodes: [root, child, master], children: [['parent', ['child']], ['master', ['parent']]], variables, collections });
  const snapshot = owner.projector.read(source(root));
  const menu = owner.projector.menu(source(root), { kind: 'variable-mode-main' });
  const native = owner.native(false).designAppearanceVariableModeMenuMarkup(root, { right: 1400, bottom: 300 });
  assert.equal(snapshot.applyVariableMode, true); assert.equal(snapshot.modeRows.length, 0);
  assert.deepEqual(menu.collections.map(item => item.id), ['mapped', 'a', 'z']);
  const nativeIds = [...native.matchAll(/data-design-appearance-variable-collection="([^"]*)"/g)].map(match => match[1]);
  assert.deepEqual(menu.collections.map(item => item.id), nativeIds);
  assert.doesNotMatch(owner.native(false).figmaAppearanceSectionMarkup(root), /design-appearance-variable-mode-rows/);
});

test('Guide numeric/color aliases expose their real collections to the shared mode UI without consuming unknown Guide fields', () => {
  const collections = [collection('numbers', 'Guide Numbers'), collection('colors', 'Guide Colors'), collection('unknown', 'Opaque')];
  const variables = [{ id: 'grid-alias', collectionId: 'numbers', values: [{ modeId: 'light', value: alias('grid-value') }] },
    { id: 'grid-value', collectionId: 'numbers' }, { id: 'color', collectionId: 'colors' }, { id: 'opaque', collectionId: 'unknown' }];
  const node = rect('frame', { type: 'FRAME', layoutGrids: [{ sectionSize: 10, variableBindings: [
    { field: 'SECTION_SIZE', value: alias('grid-alias') }, { field: 'COLOR', value: alias('color') },
    { field: 'FUTURE_GUIDE_FIELD', value: alias('opaque') }] }] });
  const before = structuredClone(node), owner = owners({ collections, variables, inherited: new Map([['numbers', 'dark']]) });
  const snapshot = owner.projector.read(source(node)), menu = owner.projector.menu(source(node), { kind: 'variable-mode-main' });
  assert.equal(snapshot.applyVariableMode, true);
  assert.deepEqual(menu.collections.map(row => row.id), ['colors', 'numbers']);
  assert.equal(snapshot.modeRows.find(row => row.collectionId === 'numbers').label, 'Auto (Dark)');
  assert.deepEqual(node, before);
  const object = { ...node, layoutGrids: [{ variableBindings: { gutter: 'grid-value' }, boundVariables: { color: { type: 'VARIABLE_ALIAS', id: 'color' } } }] };
  assert.deepEqual(owner.projector.menu(source(object), { kind: 'variable-mode-main' }).collections.map(row => row.id), ['colors', 'numbers']);
});

test('valid explicit and inherited modes match native rows; soft-deleted collections remain detachable but absent from Apply', () => {
  const collections = [collection('theme', 'Theme'), collection('mapped', 'Mapped colors'), collection('retired', 'Retired', { isSoftDeleted: true })];
  const variables = [{ id: 'color', collectionId: 'theme' }, { id: 'mapped-color', collectionId: 'mapped' }];
  const node = rect('modes', { fills: [{ colorVariableId: 'color' }, { colorVariableId: 'mapped-color' }],
    variableModeBySet: [{ setId: 'retired', modeId: 'dark' }, { setId: 'mapped', modeId: 'dark' }, { setId: 'theme', modeId: 'missing' }] });
  const owner = owners({ collections, variables, inherited: new Map([['theme', 'dark']]) });
  const snapshot = owner.projector.read(source(node));
  assert.deepEqual(snapshot.modeRows.map(row => [row.collectionId, row.label, row.explicit]), [
    ['mapped', 'Dark', true], ['retired', 'Dark', true], ['theme', 'Auto (Dark)', false],
  ]);
  const native = owner.native(false).figmaAppearanceSectionMarkup(node);
  assert.deepEqual([...native.matchAll(/data-design-variable-set-id="([^"]*)"/g)].map(match => match[1]), snapshot.modeRows.map(row => row.collectionId));
  for (const row of snapshot.modeRows) assert.ok(native.includes(`aria-label="${row.label}"`));
  const apply = owner.projector.menu(source(node), { kind: 'variable-mode-main' });
  assert.deepEqual(apply.collections.map(item => item.id), ['mapped', 'theme']);
  assert.equal(owner.projector.menu(source(node), { kind: 'variable-mode', source: 'main', collectionId: 'retired' }), null);
  assert.ok(owner.projector.menu(source(node), { kind: 'variable-mode', source: 'row', collectionId: 'retired' }));
});

test('main and direct variable-mode options preserve distinct role/Auto/selected contracts and reject stale collection routes', () => {
  const node = rect('mode', { variableModeBySet: [{ setId: 'theme', modeId: 'dark' }] });
  const owner = owners({ collections: [collection('theme', 'Theme')], inherited: new Map([['theme', 'light']]) });
  for (const origin of ['main', 'row']) {
    const menu = owner.projector.menu(source(node), { kind: 'variable-mode', source: origin, collectionId: 'theme' });
    const native = owner.native(false).designAppearanceVariableModeSelectMenuMarkup(node, 'theme', { left: 400, right: 450, top: 400, bottom: 432 }, { fromMainMenu: origin === 'main' });
    assert.equal(menu.role, origin === 'main' ? 'menu' : 'listbox'); assert.equal(menu.activeIndex, 1);
    assert.equal(menu.auto.label, 'Auto (Light)'); assert.equal(menu.auto.selected, false);
    assert.ok(native.includes(`role="${menu.role}" aria-label="${menu.label}"`));
    for (const option of [menu.auto, ...menu.modes]) {
      const tag = native.match(new RegExp(`<button[^>]*data-design-value="${option.value}"[^>]*>`))?.[0];
      assert.ok(tag.includes(`aria-${origin === 'main' ? 'checked' : 'selected'}="${option.selected}"`));
    }
  }
  assert.equal(owner.projector.menu(source(rect()), { kind: 'variable-mode', source: 'row', collectionId: 'theme' }), null);
  assert.equal(owner.projector.menu(source(node), { kind: 'variable-mode', source: 'row', collectionId: 'missing' }), null);
});

test('header eligibility preserves unknown bindings, explicit stale modes and the Text/variant property distinction', () => {
  const owner = owners({ variant: node => node.id === 'variant' });
  for (const node of [rect('variant'), rect('text', { type: 'TEXT' }), rect(),
    rect('unknown', { variableBindings: [bound('OPACITY', 'unknown-variable')] }),
    rect('stale', { variableModeBySet: [{ setId: 'missing', modeId: 'missing' }] })]) {
    const snapshot = owner.projector.read(source(node)), native = owner.native(false).figmaAppearanceSectionMarkup(node);
    assert.equal(snapshot.applyVariableMode, native.includes('aria-label="Apply variable mode"'));
    assert.equal(snapshot.applyVariableProperty, native.includes('aria-label="Apply variable/property"'));
  }
  assert.deepEqual(owner.projector.menu(source(rect('unknown', { boundVariables: { opacity: alias('unknown') } })), { kind: 'variable-mode-main' }).collections, []);
});

test('authoritative document revision invalidates descendant consumption cache; unchanged UI reads never rescan descendants', () => {
  let revision = 1, reads = 0;
  const firstPaints = [{ colorVariableId: 'a' }], secondPaints = [{ colorVariableId: 'b' }];
  let paints = firstPaints;
  const child = { id: 'child', get fills() { reads++; return paints; } };
  const root = rect('root', { type: 'FRAME' });
  const owner = owners({ nodes: [root, child], children: [['root', ['child']]], revision: () => revision,
    variables: [{ id: 'a', collectionId: 'a' }, { id: 'b', collectionId: 'b' }], collections: [collection('a', 'A'), collection('b', 'B')] });
  owner.projector.read(source(root)); const initial = reads;
  assert.ok(initial > 0);
  owner.projector.read(source(root), { individualCornersOpen: true });
  assert.deepEqual(owner.projector.menu(source(root), { kind: 'variable-mode-main' }).collections.map(item => item.id), ['a']);
  assert.equal(reads, initial);
  paints = secondPaints; revision++;
  assert.deepEqual(owner.projector.menu(source(root), { kind: 'variable-mode-main' }).collections.map(item => item.id), ['b']);
  assert.ok(reads > initial);
  const afterRevision = reads; owner.projector.read(source(root)); assert.equal(reads, afterRevision);
});

test('all outputs are deeply immutable detached scalars; readonly permission disables writes without hiding existing values', () => {
  const theme = collection('theme', 'Theme'), variable = { id: 'alpha', collectionId: 'theme', name: 'Tone/Alpha' };
  const node = rect('bound', { variableBindings: [bound('OPACITY', 'alpha')], variableModeBySet: [{ setId: 'theme', modeId: 'dark' }] });
  const owner = owners({ collections: [theme], variables: [variable] });
  const snapshot = owner.projector.read(source(node, { editable: false }), { individualCornersOpen: true });
  const menu = owner.projector.menu(source(node, { editable: false }), { kind: 'variable-mode', source: 'row', collectionId: 'theme' });
  function audit(value) {
    if (value === null || typeof value !== 'object') { assert.ok(['string', 'number', 'boolean'].includes(typeof value) || value === null); return; }
    assert.ok(Object.isFrozen(value)); assert.ok(Array.isArray(value) || Object.getPrototypeOf(value) === Object.prototype);
    assert.notEqual(value, node); assert.notEqual(value, theme); assert.notEqual(value, variable);
    for (const child of Object.values(value)) audit(child);
  }
  audit(snapshot); audit(menu);
  assert.equal(snapshot.fields.every(item => !item.editable && !item.scrubbable), true);
  assert.equal(snapshot.visibility.enabled, false); assert.equal(snapshot.visibility.variablePicker, false);
  assert.equal(snapshot.modeRows[0].removable, false); assert.equal(menu.modes.every(item => item.disabled), true);
  assert.equal(field(snapshot, 'opacity').binding.detachable, false);
  variable.name = 'Changed'; theme.modes[1].name = 'Changed'; node.variableBindings[0].field = 'VISIBLE';
  assert.equal(field(snapshot, 'opacity').binding.name, 'Tone/Alpha'); assert.equal(menu.modes[1].label, 'Dark');
  assert.throws(() => { menu.modes[0].label = 'Mutated'; }, TypeError);
});
