import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createInspectorAppearanceLocalRecord } from './inspector-appearance-local-record.js';
import { createLocalObjectRecordUtils } from './local-object-record-utils.js';
import { createInspectorAppearancePresentation } from './inspector-appearance-presentation.js';
import { applyTypographyDraftToLocalTextRecord } from './typography-mutation-utils.js';
import { nativeCountableShapePatch, nativeStarRatioPatch } from './native-shape-tool-utils.js';
import { nodeWithoutAppearanceVariableBindings } from '../inspector/appearance-variable-binding-utils.js';

const clone = value => JSON.parse(JSON.stringify(value));
const page = { id: 'page', type: 'PAGE' };
const records = createLocalObjectRecordUtils({
  state: { localObjects: [] }, pageById: new Map([[page.id, page]]),
  sanitizeLocalObjectParentId: (value, self) => value && value !== self ? value : null,
  currentPage: () => page, worldRectForItem: item => ({ x: item.x, y: item.y, width: item.width, height: item.height }),
  currentPageBackgroundColor: () => '#FFFFFF', rgbaParts: () => ({ r: 255, g: 255, b: 255, a: 1 }),
});
const owner = createInspectorAppearanceLocalRecord({
  projectLocal: records.inspectorNodeForLocalObject, normalizeLocal: records.normalizeLocalObjectRecord,
});
const presentation = createInspectorAppearancePresentation({
  formatMetric: String, formatPercent: value => Math.round(value * 100), variableDisplayName: item => item.name,
  variableBindingRevision: () => 1, nodeById: new Map(), childrenById: new Map(),
  variableById: new Map(), variableCollectionById: new Map(), activeVariableModesForNode: () => new Map(),
  inheritedVariableModesForNode: () => new Map(), selectionHasVariantOwner: () => false,
});
const view = (record, ui = {}) => presentation.read({ active: true, route: 'node', node: owner.read(record), editable: true }, ui);
const reload = record => records.normalizeLocalObjectRecord(clone(record));
const fixture = (kind = 'star', extra = {}) => records.normalizeLocalObjectRecord({
  id: 'shape', pageId: page.id, kind, parentId: 'frame', parentOwner: 'document',
  x: 10.2512, y: 20.5001, width: 90.7502, height: 80.2503, rotation: -17,
  fills: [{ type: 'SOLID', color: '#123456', opacity: 0.75 }],
  strokes: [{ type: 'SOLID', color: '#654321', opacity: 0.5 }], strokeWeight: 2,
  fillStyleRef: { id: 'fill' }, fillStyleName: 'Brand', strokeStyleRef: { id: 'stroke' },
  effects: [{ type: 'DROP_SHADOW', radius: 4 }], custom: { origin: ['retained'] },
  vectorPaths: [{ data: 'M0 0 L1 1', ownedBy: 'local renderer' }],
  pointCount: 5, innerRatio: 0.382, cornerSmoothing: 0.25,
  variableModeBySet: [{ setId: 'collection', modeId: 'dark' }],
  variableBindings: [{ field: 'OPACITY', value: { type: 'VARIABLE_ALIAS', aliasId: 'opacity' } },
    { field: 'STROKE_WEIGHT', value: { type: 'VARIABLE_ALIAS', aliasId: 'stroke' } }],
  ...extra,
});

// This is the real current generic converter, not a copy of its omitted-field
// policy. Geometry is an explicit unrelated port in this record-only test.
const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const start = source.indexOf('    function localObjectFromInspectorDraft(');
const end = source.indexOf('    function reflowLocalAutoLayoutObjects(', start);
assert.ok(start >= 0 && end > start);
const genericWrite = Function('env', `with(env){${source.slice(start, end)};return localObjectFromInspectorDraft;}`)({
  normalizeLocalObjectRecord: records.normalizeLocalObjectRecord, applyTypographyDraftToLocalTextRecord,
  roundMetric: value => Math.round(value * 100) / 100,
});

test('actual generic local projection/converter loses Appearance edits and cannot remove Blend; isolated owner preserves them', () => {
  const record = fixture('star', { blendMode: 'SCREEN', blendModeApplied: true });
  const generic = records.inspectorNodeForLocalObject(record);
  const omitted = ['pointCount', 'innerRatio', 'cornerSmoothing', 'variableModeBySet', 'variableBindings', 'blendModeApplied'];
  omitted.forEach(field => assert.equal(Object.hasOwn(generic, field), false, field));
  const changed = { ...generic, pointCount: 8, innerRatio: 0.6, cornerSmoothing: 0.8,
    variableModeBySet: [{ setId: 'collection', modeId: 'light' }], variableBindings: [] };
  delete changed.blendMode; delete changed.blendModeApplied;
  const legacy = genericWrite(record, changed);
  assert.equal(legacy.pointCount, 5); assert.equal(legacy.innerRatio, 0.382);
  assert.equal(legacy.cornerSmoothing, 0.25); assert.equal(legacy.blendMode, 'SCREEN');
  assert.equal(legacy.blendModeApplied, true); assert.deepEqual(legacy.variableBindings, record.variableBindings);
  const next = owner.write(record, changed, [...omitted, 'blendMode']);
  assert.equal(next.pointCount, 8); assert.equal(next.innerRatio, 0.6); assert.equal(next.cornerSmoothing, 0.8);
  assert.deepEqual(next.variableBindings, []); assert.deepEqual(next.variableModeBySet, changed.variableModeBySet);
  assert.equal(Object.hasOwn(next, 'blendMode'), false); assert.equal(Object.hasOwn(next, 'blendModeApplied'), false);
  assert.equal(next.x, record.x, 'no generic two-decimal geometry write');
});

test('read overlays authored Appearance metadata without lending mutable source arrays or inventing Blend presence', () => {
  const record = fixture('star', { appearanceCount: 5, count: 5, starPointCount: 5, starInnerRatio: 0.382, ratio: 0.382 });
  const before = clone(record), node = owner.read(record);
  for (const field of ['pointCount', 'appearanceCount', 'count', 'starPointCount', 'innerRatio', 'starInnerRatio',
    'ratio', 'cornerSmoothing', 'variableModeBySet', 'variableBindings']) assert.deepEqual(node[field], record[field]);
  node.variableModeBySet[0].modeId = 'mutated'; node.variableBindings[0].value.aliasId = 'mutated';
  assert.deepEqual(record, before);
  assert.equal(Object.hasOwn(node, 'blendMode'), false); assert.equal(Object.hasOwn(node, 'blendModeApplied'), false);
  assert.equal(node.sourceLocalObjectId, record.id); assert.equal(node.x, record.x);
});

test('actual shape helpers, normalization, JSON reload and Appearance reprojection retain count, ratio, smoothing and modes', () => {
  const original = fixture();
  let draft = nativeCountableShapePatch(owner.read(original), 8.4);
  draft = { ...nativeStarRatioPatch(draft, 100), cornerSmoothing: 0.625,
    variableModeBySet: [{ setId: 'collection', modeId: 'light' }] };
  const fields = ['appearanceCount', 'count', 'pointCount', 'starPointCount', 'innerRatio', 'starInnerRatio', 'ratio',
    'cornerSmoothing', 'variableModeBySet'];
  const next = owner.write(original, draft, fields), reopened = reload(next);
  assert.deepEqual(reopened, next);
  assert.equal(reopened.pointCount, 8); assert.equal(reopened.innerRatio, 0.95, 'actual local storage limit');
  assert.equal(reopened.starInnerRatio, 1, 'normalizer preserves supplied aliases; this helper adds no alias policy');
  assert.deepEqual(owner.read(reopened).variableModeBySet, draft.variableModeBySet);
  const shown = view(reopened);
  assert.equal(shown.fields.find(field => field.target === 'count').value, 8);
  assert.equal(shown.fields.find(field => field.target === 'starRatio').value, 95);
  assert.equal(view(reopened, { individualCornersOpen: true }).smoothing.percent, 62.5);
  assert.deepEqual(original, fixture(), 'input record remains immutable');
});

test('supported local shape clamps come only from actual normalizer, including the low Star ratio boundary', () => {
  for (const kind of ['polygon', 'star']) {
    const record = fixture(kind);
    const next = owner.write(record, { pointCount: 1.2, innerRatio: 0 }, ['pointCount', 'innerRatio']);
    assert.equal(next.pointCount, 3); assert.equal(next.innerRatio, 0.05);
    assert.deepEqual(reload(next), next);
    assert.equal(owner.read(reload(next)).pointCount, 3);
  }
  const rectangle = fixture('rectangle');
  const next = owner.write(rectangle, { cornerRadius: -8 }, ['cornerRadius']);
  assert.equal(next.cornerRadius, 0); assert.deepEqual(reload(next), next);
});

test('explicit Normal, implicit non-Normal and removed Blend keep distinct persisted presence and applied-row semantics', () => {
  const implicit = fixture('rectangle', { blendMode: 'SCREEN' });
  assert.equal(view(reload(implicit)).blend.applied, true);
  assert.equal(Object.hasOwn(reload(implicit), 'blendModeApplied'), false);
  const normal = owner.write(implicit, { blendMode: 'NORMAL', blendModeApplied: true }, ['blendMode', 'blendModeApplied']);
  assert.equal(view(reload(normal)).blend.applied, true); assert.equal(view(reload(normal)).blend.value, 'NORMAL');
  const removed = owner.write(normal, {}, ['blendMode', 'blendModeApplied']);
  const reopened = reload(removed);
  assert.equal(Object.hasOwn(reopened, 'blendMode'), false); assert.equal(Object.hasOwn(reopened, 'blendModeApplied'), false);
  assert.equal(Object.hasOwn(owner.read(reopened), 'blendMode'), false); assert.equal(view(reopened).blend.applied, false);
  const unapplied = owner.write(normal, { blendMode: 'NORMAL', blendModeApplied: false }, ['blendMode', 'blendModeApplied']);
  assert.equal(view(reload(unapplied)).blend.applied, false);
});

test('actual binding detachment removes only its target and leaves other aliases and modes intact across reload', () => {
  const record = fixture(), detachedDraft = nodeWithoutAppearanceVariableBindings(owner.read(record), 'opacity');
  const next = owner.write(record, detachedDraft, ['variableBindings']);
  assert.deepEqual(next.variableBindings, record.variableBindings.slice(1));
  assert.deepEqual(reload(next).variableBindings, record.variableBindings.slice(1));
  assert.deepEqual(next.variableModeBySet, record.variableModeBySet);
  const removed = owner.write(next, {}, ['variableBindings', 'variableModeBySet']);
  for (const field of ['variableBindings', 'variableModeBySet']) {
    assert.equal(Object.hasOwn(reload(removed), field), false);
    assert.equal(Object.hasOwn(owner.read(reload(removed)), field), false);
  }
});

test('owned writes preserve all unrelated data and records, reject broader fields and detach incoming metadata', () => {
  const record = fixture(), neighbor = fixture('polygon', { id: 'neighbor' });
  const before = clone([record, neighbor]), bindings = [{ field: 'VISIBLE', value: { aliasId: 'visible' } }];
  const draft = { opacity: 0.4, variableBindings: bindings, x: -500, name: 'wrong', vectorPaths: [] };
  const next = owner.write(record, draft, ['opacity', 'variableBindings']);
  assert.deepEqual(next, { ...record, opacity: 0.4, variableBindings: bindings });
  for (const field of Object.keys(record).filter(field => !['opacity', 'variableBindings'].includes(field))) {
    assert.equal(next[field], record[field], `${field} keeps its original value/reference`);
  }
  bindings[0].value.aliasId = 'later'; assert.equal(next.variableBindings[0].value.aliasId, 'visible');
  assert.deepEqual([record, neighbor], before);
  for (const field of ['x', 'id', 'points', 'fills', 'vectorPaths', '__proto__']) {
    assert.equal(owner.write(record, draft, ['opacity', field]), null, field);
  }
  assert.equal(owner.write(record, { opacity: 0.5, sourceLocalObjectId: 'neighbor' }, ['opacity']), null);
  assert.equal(owner.write(record, { opacity: 0.5, pageId: 'other' }, ['opacity']), null);
});

test('no-op, empty ownership and unavailable projection are cold and do not materialize unrelated defaults', () => {
  const sparse = { id: 'sparse', pageId: page.id, kind: 'rectangle', x: 1.2512, y: 2, width: 20, height: 30 };
  const next = owner.write(sparse, { opacity: 0.5 }, ['opacity']);
  assert.deepEqual(next, { ...sparse, opacity: 0.5 });
  assert.equal(owner.write(next, { opacity: 0.5 }, ['opacity']), next);
  let normalizations = 0, projections = 0;
  const cold = createInspectorAppearanceLocalRecord({ projectLocal: () => { projections++; return null; },
    normalizeLocal: value => { normalizations++; return value; } });
  assert.equal(cold.read(null), null); assert.equal(projections, 0);
  assert.equal(cold.read(sparse), null); assert.equal(projections, 1);
  assert.equal(cold.write(sparse, {}, []), sparse); assert.equal(normalizations, 0);
  assert.equal(cold.write(sparse, {}, ['not-owned']), null); assert.equal(normalizations, 0);
  assert.equal(cold.write(sparse, {}, undefined), null); assert.equal(normalizations, 0);
});
