import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createInspectorPaintRecordPlan } from './inspector-paint-record-plan.js';
import { createInspectorPaintCapture } from './inspector-paint-capture.js';
import { createInspectorPaintTargets } from './inspector-paint-targets.js';
import { createPaintEditorValues } from './paint-editor-values.js';
import { createLocalObjectRecordUtils } from './local-object-record-utils.js';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import { applyTypographyDraftToLocalTextRecord } from './typography-mutation-utils.js';
import { nodeWithDetachedPaintStyle } from './paint-style-binding-utils.js';
import { paintColorVariableId, paintWithoutColorVariableBinding } from '../data/paint-variable-bindings.js';
import { documentRecordsEquivalent } from '../core/document-records.js';
import * as utils from '../core/utils.js';

const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const installed = (name, env) => Function('env', `with(env){return (${viewerFunctionSource(source, name)});}`)(env);
const clone = value => value == null ? value : JSON.parse(JSON.stringify(value));
const key = value => `${value.owner}:${value.id}`;
const solid = (extra = {}) => ({ type: 'SOLID', color: 'rgba(51,102,153,0.4)', opacity: .75,
  visible: true, blendMode: 'MULTIPLY', custom: { paint: ['keep'] }, ...extra });
const effect = (extra = {}) => ({ type: 'DROP_SHADOW', radius: 7, spread: 2, offset: { x: 3, y: 8 },
  color: 'rgba(11,22,33,0.3)', visible: false, blendMode: 'SCREEN', custom: { effect: 'keep' }, ...extra });
const context = () => ({ scopeKey: 'document', documentId: 'doc', actorKey: 'actor', pageId: 'page',
  selectionKey: 'selection', routeKey: 'design', generation: 0, permissionEpoch: 0, editorEpoch: 0,
  available: true, editable: true });
const freeze = value => { if (value && typeof value === 'object') { Object.values(value).forEach(freeze);Object.freeze(value); } return value; };

function harness({ collection = 'fills', index = 0, selection = false, styled = false, missing = false } = {}) {
  const page = { id: 'page' }, docs = new Map(), locals = new Map(), styles = new Map();
  const doc = { id: 'same', pageId: 'page', parentId: 'page', type: 'RECTANGLE', x: 1.23456, y: 7.98765, width: 45, height: 33,
    fills: [solid(), solid({ color: '#112233', opacity: .123 })], strokes: [solid({ color: '#556677' })],
    effects: [effect(), effect({ type: 'GLASS', radius: 20 })],
    layoutGrids: [{ type: 'COLUMN', sectionCount: 4, gutter: 8, color: 'rgba(255,0,0,0.12)', custom: { guide: true } }, { type: 'GRID' }],
    variableBindings: [{ field: 'WIDTH', value: { aliasId: 'width' } }], custom: { node: 'untouched' } };
  const local = { ...clone(doc), kind: 'star', x: 1.98765, y: 12.34567, pointCount: 7, innerRatio: .35,
    cornerSmoothing: .67, variableModeBySet: [{ setId: 'theme', modeId: 'dark' }],
    points: [{ x: 1, y: 2, controlIn: { x: 3, y: 4 }, custom: 'anchor' }],
    fills: [solid({ color: 'rgba(80,90,100,0.6)', opacity: .5 }), solid({ color: '#ABCDEF' })],
    effects: [effect({ radius: 27, spread: 12, offset: { x: 13, y: 18 }, custom: { peer: true } }), effect({ type: 'GLASS' })] };
  delete local.type;delete local.opacity;delete local.cornerRadius;delete local.strokeAlign;
  if (styled) for (const record of [doc, local]) { record.fillStyleRef = { id: 'style' };record.fillStyleName = 'Brand'; }
  if (missing) { delete doc.fills;delete local.fills; }
  docs.set(doc.id, doc);locals.set(local.id, local);styles.set('style', { id: 'style', styleType: 'FILL', fills: [solid()] });
  let scope = context(), targets = collection === 'layoutGrids' ? ['document:same'] : ['document:same', 'local:same'];
  const env = { utils, state: {}, nodeById: docs, inspectorPositionRecordVersions: new Map(), contextMenuIdentities: new WeakMap(), contextMenuIdentitySequence: 0,
    localObjectForId: id => locals.get(id), applyTypographyDraftToLocalTextRecord, paintWithoutColorVariableBinding,
    nodeWithDetachedPaintStyle, documentRecordsEquivalent, paintColorVariableId };
  for (const name of ['rgbaParts', 'rgbaFromParts', 'roundMetric', 'clonePaint', 'effectTypeValue', 'effectDefaultColorForType',
    'effectSupportsColor', 'normalizeEffectRecord', 'normalizeLayoutGuide', 'selectionColorStyleReplacementPaint',
    'contextMenuIdentity', 'readInspectorPositionTarget', 'rgbToHsv', 'hsvToRgb', 'paintDisplayColor',
    'defaultPaintForType', 'defaultGradientCompanionColor', 'gradientStopsForPaint', 'paintWithGradientStops',
    'gradientStopColorAtPosition', 'gradientStopInsertIndex', 'gradientHandlePositionPoints', 'normalizedGradientHandleTriplet',
    'gradientPaintTransformForType', 'gradientPaintTransformFromHandles', 'gradientPaintTransformFromThreeHandles',
    'invertPaintMatrix', 'transformPaintPoint', 'linearGradientHandleAttrs', 'radialGradientHandleAttrs', 'mediaAdjustmentPatch']) env[name] = installed(name, env);
  const localUtils = createLocalObjectRecordUtils({ state: {}, pageById: new Map([['page', page]]), currentPage: () => page,
    sanitizeLocalObjectParentId: value => value, worldRectForItem: record => record, currentPageBackgroundColor: () => '#fff', rgbaParts: env.rgbaParts });
  env.normalizeLocalObjectRecord = localUtils.normalizeLocalObjectRecord;
  env.localObjectFromInspectorDraft = installed('localObjectFromInspectorDraft', env);
  const readers = createInspectorPaintTargets({ getState: () => ({}),
    selectedInspectorSelectionModel: () => {
      const entries = targets.map(target => { const [owner, id] = target.split(':');return { owner, sourceId: id, pageId: 'page',
        record: (owner === 'local' ? locals : docs).get(id) }; });
      return { entries, primary: entries[0] };
    },
    readTarget: env.readInspectorPositionTarget, readPage: id => id === page.id ? page : null,
    normalizedDrawToolName: () => 'pen', selectionColorEntry: () => null, selectionColorScopeForEntry: () => null,
    selectionColorScopeIsCurrent: () => false, readStyle: id => styles.get(id), readVariable: () => null,
    readAuxiliaryVersion: () => 0, dependencies: () => ({ sources: [{ owner: 'style', id: 'style' }] }),
    allowMissingSlot: () => missing, pencilToolId: 'pencil',
  });
  const native = { ...env, readSource: readers.readSource, readSlot: readers.readSlot, projectLocal: localUtils.inspectorNodeForLocalObject,
    clamp: utils.clamp, ...(missing ? { missingPaint: () => solid() } : {}) };
  const plan = createInspectorPaintRecordPlan(native), values = createPaintEditorValues(env);
  function snapshot() {
    if (!selection) {
      const resolved = readers.resolveTarget({ collection, index }, scope);
      assert.ok(resolved);
      return { request: { collection, index }, context: scope, ...resolved, sources: [...resolved.sources], slots: [...resolved.slots],
        originals: resolved.sources.map(source => ({ ...source, record: clone(source.record) })) };
    }
    const sources = targets.map(target => { const [owner, id] = target.split(':');return readers.readSource(owner, id, scope); });
    sources.push(readers.readSource('style', 'style', scope));
    const slots = sources.filter(source => ['document', 'local'].includes(source.owner)).flatMap(source =>
      (styled ? source.record.fills.map((_, index) => index) : [index]).map(index => readers.readSlot(source, { owner: source.owner, id: source.id, collection: 'fills', index })));
    return { request: { collection: 'selectionColors', index: 0, key: 'captured-native-key' }, context: scope, sources, slots,
      originals: sources.map(source => ({ ...source, record: clone(source.record) })) };
  }
  const options = { isCurrent: () => scope.available, ...(selection ? { selectionStyle: styled } : {}) };
  const mutate = (field, value) => (paint, target) => values.value(paint, { kind: 'field', field }, value, target);
  return { env, native, plan, values, readers, snapshot, options, mutate, docs, locals, styles, doc, local, localUtils,
    setScope: next => { scope = next; }, setTargets: next => { targets = next; } };
}

test('mixed fills use exact owner-qualified backing and real local converter without materializing unrelated defaults', () => {
  const h = harness(), snapshot = h.snapshot(), beforeDoc = clone(h.doc), beforeLocal = clone(h.local);
  freeze(h.doc);freeze(h.local);
  const result = h.plan(snapshot, h.mutate('opacity', '22.5'), h.options);
  assert.ok(result);assert.equal(result.changed, true);assert.equal(result.changes.length, 2);
  assert.equal(result.documentRecords.size, 1);assert.equal(result.localRecords.size, 1);
  for (const [record, before] of [[result.documentRecords.get('same'), h.doc], [result.localRecords.get('same'), h.local]]) {
    assert.deepEqual(record, { ...before, fills: [{ ...before.fills[0], opacity: .225 }, before.fills[1]] });
    assert.equal(record.fills[1], before.fills[1]);assert.equal(record.strokes, before.strokes);
  }
  assert.deepEqual(h.doc, beforeDoc);assert.deepEqual(h.local, beforeLocal);
  assert.equal(Object.hasOwn(result.localRecords.get('same'), 'cornerRadius'), false);
  assert.equal(Object.hasOwn(result.localRecords.get('same'), 'type'), false);
  assert.equal(Object.hasOwn(result.localRecords.get('same'), 'opacity'), false);
  assert.deepEqual(result.touchedSlots.map(key), ['document:same', 'local:same']);
  assert.equal(result.documentRecords.has('style'), false, 'definition dependency is not a write target');
});

test('Fill/Stroke style detachment, aliases and unrelated paint fields match actual native policy', () => {
  for (const collection of ['fills', 'strokes']) {
    const h = harness({ collection });
    const prefix = collection === 'fills' ? 'fill' : 'stroke';
    for (const record of [h.doc, h.local]) {
      record[`${prefix}StyleRef`] = { id: 'style' };record[`${prefix}StyleName`] = 'Brand';
      record[collection][0].colorVariableId = 'legacy-variable';
      record[collection][0].boundVariables = { color: { id: 'legacy-variable' }, opacity: { id: 'separate' } };
    }
    const opacity = h.plan(h.snapshot(), h.mutate('opacity', '33'), h.options);
    const color = h.plan(h.snapshot(), h.mutate('hex', 'ABCDEF'), h.options);
    for (const [owner, record] of [['document', h.doc], ['local', h.local]]) {
      const maps = result => owner === 'local' ? result.localRecords : result.documentRecords;
      const next = maps(opacity).get('same');
      assert.equal(next[`${prefix}StyleRef`], null);assert.equal(next[`${prefix}StyleName`], '');
      assert.equal(next[collection][0].colorVariableId, 'legacy-variable');
      const expected = nodeWithDetachedPaintStyle(record, collection, record[collection].map((paint, index) => index ? paint : { ...paint, opacity: .33 }));
      assert.deepEqual(next, expected);
      assert.equal(paintColorVariableId(maps(color).get('same')[collection][0]), '');
      assert.deepEqual(maps(color).get('same')[collection][0].boundVariables, { opacity: { id: 'separate' } });
    }
  }
});

test('unchanged native values retain exact sources and no touched slots; style detach itself remains an intentional write', () => {
  const h = harness();
  const result = h.plan(h.snapshot(), paint => ({ valid: true, changed: true, nextPaint: clone(paint) }), h.options);
  assert.equal(result.changed, false);assert.equal(result.changes.length, 0);assert.equal(result.touchedSlots.length, 0);
  assert.equal(result.documentRecords.get('same'), h.doc);assert.equal(result.localRecords.get('same'), h.local);
  h.doc.fillStyleRef = { id: 'style' };
  const detached = h.plan(h.snapshot(), paint => ({ valid: true, changed: false, nextPaint: paint }), h.options);
  assert.equal(detached.changed, true);assert.equal(detached.documentRecords.get('same').fillStyleRef, null);
});

test('local complete records survive actual normalization/JSON reload/reprojection and preserve path/geometry/mode metadata', () => {
  const h = harness({ collection: 'strokes' });
  h.locals.set('same', h.localUtils.normalizeLocalObjectRecord(h.local));
  const start = h.locals.get('same'), result = h.plan(h.snapshot(), h.mutate('hex', '112233'), h.options);
  const next = result.localRecords.get('same'), reloaded = h.localUtils.normalizeLocalObjectRecord(clone(next));
  assert.deepEqual(next, reloaded);
  const projected = h.localUtils.inspectorNodeForLocalObject(reloaded);
  assert.deepEqual(projected.strokes, next.strokes);
  for (const field of Object.keys(start).filter(key => !['strokes', 'strokeStyleRef', 'strokeStyleName'].includes(key))) assert.deepEqual(next[field], start[field], field);
  assert.equal(next.x, 1.98765);assert.deepEqual(next.points, start.points);
});

test('Selection Colors independently preserves authored alpha and only detaches aliases on effective color/alpha edits', () => {
  const cases = [
    { name: 'effective opacity', field: 'opacity', value: '20', authoredPaint: false },
    { name: 'authored opacity', field: 'opacity', value: '20', authoredPaint: true },
    { name: 'effective color', field: 'hex', value: '224466', authoredPaint: false },
    { name: 'bound blend', authoredPaint: false },
  ];
  for (const intent of cases) {
    const h = harness({ selection: true });
    for (const record of [h.doc, h.local]) Object.assign(record.fills[0], {
      colorVariableId: 'legacy-alias', boundVariables: { color: { id: 'legacy-alias' }, opacity: { id: 'private-opacity' } },
    });
    const before = clone({ document: h.doc, local: h.local, style: h.styles.get('style') });
    const mutate = intent.field ? h.mutate(intent.field, intent.value)
      : (paint, target) => h.values.command(paint, { kind: 'blend', value: 'SCREEN' }, target);
    const result = h.plan(h.snapshot(), mutate, { ...h.options, authoredPaint: intent.authoredPaint });
    assert.ok(result, intent.name);assert.equal(result.changes.length, 2);
    for (const owner of ['document', 'local']) {
      const prior = before[owner], paint = prior.fills[0];
      const rgb = owner === 'document' ? [51, 102, 153] : [80, 90, 100];
      // Independent contract values: effective alpha is authored color alpha times
      // paint opacity; authored edits and blend changes retain the authored pair.
      let nextPaint;
      if (intent.name === 'authored opacity') nextPaint = { ...paint, opacity: .2 };
      else if (intent.name === 'bound blend') nextPaint = { ...paint, blendMode: 'SCREEN' };
      else {
        const [r, g, b] = intent.name === 'effective color' ? [34, 68, 102] : rgb;
        nextPaint = { ...paint, color: `rgba(${r}, ${g}, ${b}, 1)`,
          opacity: intent.name === 'effective opacity' ? .2 : owner === 'document' ? .4 * .75 : .6 * .5,
          boundVariables: { opacity: { id: 'private-opacity' } } };
        delete nextPaint.colorVariableId;
      }
      const expected = { ...prior, fills: [nextPaint, prior.fills[1]] };
      assert.deepEqual((owner === 'document' ? result.documentRecords : result.localRecords).get('same'), expected, `${intent.name}:${owner}`);
    }
    assert.deepEqual({ document: h.doc, local: h.local, style: h.styles.get('style') }, before, 'planning publishes no source changes');
    assert.equal(result.touchedSlots.length, 2);
  }
});

test('a no-op effective Selection Colors edit preserves authored alpha and every alias without writes', () => {
  const h = harness({ selection: true });
  for (const record of [h.doc, h.local]) Object.assign(record.fills[0], {
    colorVariableId: 'legacy-alias', boundVariables: { color: { id: 'legacy-alias' }, opacity: { id: 'private-opacity' } },
  });
  const before = clone({ document: h.doc, local: h.local, style: h.styles.get('style') });
  const result = h.plan(h.snapshot(), paint => ({ valid: true, nextPaint: paint }), h.options);
  assert.ok(result);assert.equal(result.changed, false);
  assert.equal(result.documentRecords.get('same'), h.doc);assert.equal(result.localRecords.get('same'), h.local);
  assert.deepEqual(result.changes, []);assert.deepEqual(result.touchedSlots, []);
  assert.deepEqual({ document: h.doc, local: h.local, style: h.styles.get('style') }, before);
});

test('Selection Colors edits only concrete captured sparse usages across collections and preserves dependency-only nodes', () => {
  const h = harness({ selection: true }), snapshot = h.snapshot();
  const docSource = snapshot.sources.find(value => value.owner === 'document');
  snapshot.slots = [h.readers.readSlot(docSource, { ...docSource, collection: 'fills', index: 1 }),
    h.readers.readSlot(docSource, { ...docSource, collection: 'strokes', index: 0 })];
  const result = h.plan(snapshot, h.mutate('hex', '102030'), h.options);
  assert.equal(result.localRecords.size, 0);assert.equal(result.documentRecords.size, 1);
  const next = result.documentRecords.get('same');
  assert.equal(next.fills[0], h.doc.fills[0]);assert.notDeepEqual(next.fills[1], h.doc.fills[1]);
  assert.notDeepEqual(next.strokes[0], h.doc.strokes[0]);assert.equal(next.effects, h.doc.effects);
});

test('styled Selection Colors collapse only fully captured stacks and continue after acknowledged tombstones', () => {
  const h = harness({ selection: true, styled: true }), snapshot = h.snapshot();
  const first = h.plan(snapshot, h.mutate('hex', 'AABBCC'), h.options);
  assert.ok(first);assert.equal(first.touchedSlots.length, 4);
  for (const item of first.changes) assert.equal(item.record.fills.length, 1);
  assert.equal(first.touchedSlots.filter(slot => !slot.exists).length, 2);
  assert.equal(h.plan({ ...snapshot, slots: snapshot.slots.filter(slot => slot.index === 0) }, h.mutate('hex', 'AABBCC'), h.options), null);
  for (const change of first.changes) (change.owner === 'local' ? h.locals : h.docs).set(change.id, change.record);
  const accepted = { ...snapshot, sources: snapshot.sources.map(value => h.readers.readSource(value.owner, value.id, snapshot.context)) };
  accepted.slots = snapshot.slots.map(slot => h.readers.readSlot(accepted.sources.find(value => key(value) === key(slot)), slot));
  const next = h.plan(accepted, h.mutate('opacity', '35'), h.options);
  assert.ok(next);assert.equal(next.documentRecords.get('same').fills[0].opacity, .35);
  assert.equal(next.touchedSlots.length, 2, 'already missing higher slots do not become new writes');
  assert.equal(h.plan(accepted, h.mutate('opacity', '35'), { isCurrent: () => true }), null, 'style intent must be captured explicitly');
});

test('explicit styled-entry intent collapses a name-only full stack and preserves complete private records', () => {
  const h = harness({ selection: true, styled: true });
  for (const record of [h.doc, h.local]) delete record.fillStyleRef;
  const before = clone({ document: h.doc, local: h.local, style: h.styles.get('style') });
  const result = h.plan(h.snapshot(), h.mutate('opacity', '35'), h.options);assert.ok(result);
  for (const owner of ['document', 'local']) {
    const prior = before[owner], rgb = owner === 'document' ? [51, 102, 153] : [80, 90, 100];
    const expected = { ...prior, fillStyleRef: null, fillStyleName: '',
      fills: [{ ...prior.fills[0], color: `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, 1)`, opacity: .35 }] };
    assert.deepEqual((owner === 'document' ? result.documentRecords : result.localRecords).get('same'), expected, owner);
  }
  assert.equal(result.touchedSlots.length, 4);
  assert.equal(result.touchedSlots.filter(slot => !slot.exists).length, 2, 'every removed higher slot is represented');
  assert.deepEqual({ document: h.doc, local: h.local, style: h.styles.get('style') }, before);
});

test('effect plans use per-target pseudo paint; real old mixed writer incorrectly copies primary effect metadata', () => {
  const h = harness({ collection: 'effects' }), before = clone(h.local.effects[0]);
  const result = h.plan(h.snapshot(), h.mutate('hex', 'ABCDEF'), h.options);
  for (const [owner, record] of [['document', h.doc], ['local', h.local]]) {
    const next = (owner === 'local' ? result.localRecords : result.documentRecords).get('same');
    const expected = h.env.normalizeEffectRecord({ ...record.effects[0], color: h.env.rgbaFromParts({ r: 171, g: 205, b: 239, a: .3 }) });
    assert.deepEqual(next.effects[0], expected);assert.equal(next.effects[1], record.effects[1]);
    assert.equal(Object.hasOwn(next.effects[0], 'opacity'), false);
    assert.equal(next.fillStyleRef, record.fillStyleRef);
  }
  let legacy;
  const env = { ...h.env, selectedLocalInspectorTarget: () => null, selectedNode: () => h.doc,
    effectInspectorPresentationOptions: () => ({}), renderDesignFlyouts() {},
    updateEffectLayer: (_index, mutate) => { legacy = h.env.normalizeEffectRecord(mutate(h.env.normalizeEffectRecord(before))); } };
  env.colorPickerCollectionIsSupported = installed('colorPickerCollectionIsSupported', env);
  installed('updatePaintCollection', env)('effects', 0, paint => h.mutate('hex', 'ABCDEF')(paint, { collection: 'effects' }).nextPaint);
  assert.equal(legacy.radius, h.doc.effects[0].radius, 'retained native primary-pseudo defect is proven');
  assert.notEqual(legacy.radius, before.radius);
  assert.equal(result.localRecords.get('same').effects[0].radius, before.radius);
  assert.deepEqual(result.localRecords.get('same').effects[0].custom, before.custom);
});

test('effect alpha roundtrip uses actual normalization and does not transport a paint type or opacity into effect storage', () => {
  const h = harness({ collection: 'effects' });
  for (const type of ['DROP_SHADOW', 'INNER_SHADOW', 'GLASS', 'GRAIN', 'FOREGROUND_BLUR']) {
    h.doc.effects[0].type = type;
    const result = h.plan(h.snapshot(), h.mutate('opacity', '62.5'), h.options);
    assert.ok(result);const next = result.documentRecords.get('same').effects[0];
    assert.equal(h.env.rgbaParts(next.color).a, .625);assert.equal(next.type, h.env.effectTypeValue(h.doc.effects[0]));
    assert.equal(Object.hasOwn(next, 'opacity'), false);
  }
  assert.equal(h.plan(h.snapshot(), paint => ({ valid: true, nextPaint: { ...paint, type: 'GRADIENT_LINEAR' } }), h.options), null);
});

test('Effects explicit color edits detach every compatible COLOR binding while alpha keeps it and unrelated bindings survive', () => {
  const h = harness({ collection: 'effects' });
  for (const record of [h.doc, h.local]) Object.assign(record.effects[0], {
    colorVariableId: 'theme-color', variableAliasId: 'theme-color',
    boundVariables: { color: { id: 'theme-color' }, radius: { id: 'blur-size' } },
    variableBindings: [{ field: 'COLOR', value: { aliasId: 'theme-color' } }, { field: 'RADIUS', value: { aliasId: 'blur-size' } }],
  });
  const original = clone([h.doc, h.local]), changed = h.plan(h.snapshot(), h.mutate('hex', '112233'), h.options);assert.ok(changed);
  const alpha = h.plan(h.snapshot(), h.mutate('opacity', '62.5'), h.options);assert.ok(alpha);
  for (const [owner, record] of [['document', h.doc], ['local', h.local]]) {
    const next = (owner === 'local' ? changed.localRecords : changed.documentRecords).get(record.id).effects[0];
    assert.equal(paintColorVariableId(next), '');assert.equal(Object.hasOwn(next, 'colorVariableId'), false);assert.equal(Object.hasOwn(next, 'variableAliasId'), false);
    assert.deepEqual(next.boundVariables, { radius: { id: 'blur-size' } });assert.deepEqual(next.variableBindings, [{ field: 'RADIUS', value: { aliasId: 'blur-size' } }]);
    assert.equal(next.radius, record.effects[0].radius);assert.deepEqual(next.offset, record.effects[0].offset);assert.deepEqual(next.custom, record.effects[0].custom);
    const transparent = (owner === 'local' ? alpha.localRecords : alpha.documentRecords).get(record.id).effects[0];
    assert.equal(paintColorVariableId(transparent), 'theme-color');assert.deepEqual(transparent.boundVariables, record.effects[0].boundVariables);
    assert.equal(h.env.rgbaParts(transparent.color).a, .625);
  }
  assert.deepEqual([h.doc, h.local], original);
});

test('the installed paint-only local translator accepts captured Effects color while excluding derived geometry and other paint stacks', () => {
  const h = harness({ collection: 'effects' }), before = clone(h.local);
  const translate = installed('localObjectFromInspectorPaintDraft', h.env);
  h.native.localObjectFromInspectorDraft = (record, draft) => translate(record, draft, record, ['effects']);
  const result = h.plan(h.snapshot(), h.mutate('hex', '112233'), h.options);assert.ok(result);assert.equal(result.changed, true);
  const next = result.localRecords.get(h.local.id), color = 'rgba(17, 34, 51, 0.3)';
  assert.deepEqual(next, { ...before, effects: [h.env.normalizeEffectRecord({ ...before.effects[0], color }), before.effects[1]] });
  assert.deepEqual(h.local, before);assert.equal(Object.hasOwn(next, 'opacity'), false);
});

test('Direct Effect Color detaches only its consumed Effect style across complete document/local records', () => {
  const h = harness({ collection: 'effects', styled: true }), translate = installed('localObjectFromInspectorPaintDraft', h.env);
  for (const record of [h.doc, h.local]) {
    record.effects = record.effects.map(h.env.normalizeEffectRecord);
    record.effectStyleRef = { nodeId: 'effect-style' };record.effectStyleName = 'Shared/Effect';
  }
  h.native.localObjectFromInspectorDraft = (record, draft) => translate(record, draft, record, ['effects', 'effectStyleRef', 'effectStyleName']);
  const before = [clone(h.doc), clone(h.local)], result = h.plan(h.snapshot(), h.mutate('hex', '112233'), h.options);assert.ok(result);
  for (const [index, records] of [result.documentRecords, result.localRecords].entries()) {
    const next = records.get('same'), expected = before[index];expected.effects[0].color = 'rgba(17, 34, 51, 0.3)';expected.effectStyleRef = null;expected.effectStyleName = '';
    assert.deepEqual(next, expected);
  }
  const unchanged = h.plan(h.snapshot(), (paint) => ({ valid: true, nextPaint: paint }), h.options);assert.ok(unchanged);
  assert.equal(unchanged.changed, false);assert.equal(unchanged.documentRecords.get('same').effectStyleName, 'Shared/Effect');assert.equal(unchanged.localRecords.get('same').effectStyleName, 'Shared/Effect');
});

test('unchanged Effect Color preserves sparse authored records and style/variable bindings without a normalization write', () => {
  const h = harness({ collection: 'effects' });
  for (const record of [h.doc, h.local]) {
    record.effects[0] = { type: 'DROP_SHADOW', color: 'rgba(11,22,33,0.3)', colorVariableId: 'theme-color', privateMetadata: { keep: true } };
    record.effectStyleRef = { nodeId: 'effect-style' };record.effectStyleName = 'Shared/Effect';
  }
  const before = clone([h.doc, h.local]);
  const result = h.plan(h.snapshot(), paint => ({ valid: true, changed: true, nextPaint: clone(paint) }), h.options);
  assert.ok(result);assert.equal(result.changed, false);assert.deepEqual(result.changes, []);assert.deepEqual(result.touchedSlots, []);
  assert.equal(result.documentRecords.get('same'), h.doc);assert.equal(result.localRecords.get('same'), h.local);assert.deepEqual([h.doc, h.local], before);
});

test('unchanged Guide Color preserves sparse records, GRID style and independent variable bindings', () => {
  const h = harness({ collection: 'layoutGrids' });h.setTargets(['document:same', 'local:same']);
  for (const record of [h.doc, h.local]) {
    record.layoutGrids[0] = { type: 'GRID', color: 'rgba(255,0,0,0.10)', colorVariableId: 'color',
      variableBindings: { size: { aliasId: 'size' } }, privateGuide: { retained: true } };
    record.gridStyleRef = { nodeId: 'guide-style' };record.gridStyleName = 'Shared/Guides';
  }
  const before = clone([h.doc, h.local]);
  const result = h.plan(h.snapshot(), h.mutate('opacity', '10%'), h.options);
  assert.ok(result);assert.equal(result.changed, false);assert.deepEqual(result.changes, []);
  assert.deepEqual(result.touchedSlots, []);assert.equal(result.documentRecords.get('same'), h.doc);
  assert.equal(result.localRecords.get('same'), h.local);assert.deepEqual([h.doc, h.local], before);
});

test('guide color/alpha uses actual native policy and target normalization without materializing untouched guide defaults', () => {
  const h = harness({ collection: 'layoutGrids' }), before = clone(h.doc);
  for (const [field, value] of [['hex', '112233'], ['opacity', '35']]) {
    const result = h.plan(h.snapshot(), h.mutate(field, value), h.options), next = result.documentRecords.get('same');
    const normalized = h.env.normalizeLayoutGuide(before.layoutGrids[0]);
    const expected = h.env.normalizeLayoutGuide(h.values.value(normalized, { kind: 'field', field }, value, { collection: 'layoutGrids' }).nextPaint);
    assert.deepEqual(next, { ...h.doc, layoutGrids: [expected, h.doc.layoutGrids[1]], gridStyleRef: null, gridStyleName: '' });
    assert.equal(next.layoutGrids[1], h.doc.layoutGrids[1]);assert.equal(Object.hasOwn(next.layoutGrids[1], 'count'), false);
    assert.equal(next.layoutGrids[0].type, 'COLUMNS');assert.equal(next.layoutGrids[0].gutterSize, 8);
  }
  let legacy;
  const env = { ...h.env, selectedNode: () => h.doc, selectedLayoutGuides: () => h.doc.layoutGrids.map(h.env.normalizeLayoutGuide),
    withLocalHistorySuppressed: callback => callback(), syncSelectedNodeFast: mutate => { legacy = mutate(h.doc);return legacy; } };
  installed('updateLayoutGuidesFast', env)(guides => { guides[0].color = '#112233';return guides; }, { history: false });
  assert.equal(legacy.layoutGrids[1].count, 5, 'retained writer broadens untouched raw guide footprint');
  assert.deepEqual(h.doc, before);
});

test('explicit captured missing fills/strokes require a native template; no implicit slots or sparse extension', () => {
  const h = harness({ missing: true }), snapshot = h.snapshot();
  const result = h.plan(snapshot, h.mutate('hex', 'ABCDEF'), h.options);
  assert.ok(result);assert.equal(result.touchedSlots.every(slot => !slot.previousExists && slot.exists), true);
  assert.equal(result.localRecords.get('same').fills.length, 1);
  const noPermission = createInspectorPaintRecordPlan({ ...h.native, missingPaint: undefined });
  assert.equal(noPermission(snapshot, h.mutate('hex', 'ABCDEF'), h.options), null);
  const bad = { ...snapshot, request: { collection: 'fills', index: 1 }, slots: snapshot.slots.map(slot => ({ ...slot, index: 1 })) };
  assert.equal(h.plan(bad, h.mutate('hex', 'ABCDEF'), h.options), null);
  h.doc.fills = null;
  assert.ok(h.plan(h.snapshot(), h.mutate('hex', 'ABCDEF'), h.options), 'explicit native empty collection may be null');
});

test('local shape variants pass only owned paint fields to the real converter, preserving raw geometry and sparse records', () => {
  for (const kind of ['line', 'arrow', 'pen', 'text', 'polygon', 'ellipse']) {
    const h = harness();h.local.kind = kind;
    if (kind === 'text') { h.local.text = 'Actual text';h.local.fontSize = 15.25;h.local.textMetricBaseline = { width: 19.5 }; }
    const before = clone(h.local);
    const result = h.plan(h.snapshot(), h.mutate('hex', 'ABCDEF'), h.options), next = result.localRecords.get('same');
    assert.ok(next, kind);
    for (const field of Object.keys(before).filter(field => field !== 'fills')) assert.deepEqual(next[field], before[field], `${kind}.${field}`);
    assert.equal(next.fills[1], h.local.fills[1]);assert.equal(Object.hasOwn(next, 'type'), false);
  }
});

test('malformed capture originals, sources, slots and wrong local projection fail closed', () => {
  for (const change of [snapshot => { snapshot.slots[0] = null; }, snapshot => { snapshot.sources[0] = null; },
    snapshot => { snapshot.originals[0].record.id = 'foreign'; }, snapshot => { snapshot.originals.pop(); },
    snapshot => { snapshot.slots[0] = { ...snapshot.slots[0], item: clone(snapshot.slots[0].item) }; }]) {
    const h = harness(), snapshot = h.snapshot();change(snapshot);
    assert.equal(h.plan(snapshot, h.mutate('hex', 'ABCDEF'), h.options), null);
  }
  const h = harness(), planner = createInspectorPaintRecordPlan({ ...h.native,
    projectLocal: record => ({ ...h.native.projectLocal(record), sourceLocalObjectId: 'foreign' }) });
  assert.equal(planner(h.snapshot(), h.mutate('hex', 'ABCDEF'), h.options), null);
});

test('full closure rejects replaced same-ID sources, slot replacement, dependencies and foreign owner/page/version before mutation', () => {
  for (const corruption of ['record', 'slot', 'version', 'dependency', 'page', 'owner', 'duplicate-source', 'duplicate-slot', 'missing-slot']) {
    const h = harness(), snapshot = h.snapshot();let calls = 0;
    if (corruption === 'record') h.docs.set('same', clone(h.doc));
    if (corruption === 'slot') h.doc.fills[0] = clone(h.doc.fills[0]);
    if (corruption === 'version') h.env.inspectorPositionRecordVersions.set('document:same', 2);
    if (corruption === 'dependency') h.styles.set('style', clone(h.styles.get('style')));
    if (corruption === 'page') h.doc.pageId = 'foreign';
    if (corruption === 'owner') snapshot.sources[0] = { ...snapshot.sources[0], owner: 'local' };
    if (corruption === 'duplicate-source') snapshot.sources.push(snapshot.sources[0]);
    if (corruption === 'duplicate-slot') snapshot.slots.push(snapshot.slots[0]);
    if (corruption === 'missing-slot') h.doc.fills.splice(0, 1);
    const result = h.plan(snapshot, paint => { calls++;return { valid: true, nextPaint: paint }; }, h.options);
    assert.equal(result, null, corruption);assert.equal(calls, 0, corruption);
  }
});

test('planning rejects entire batch on late dependency/context replacement, invalid mutation or missing final target', () => {
  for (const fail of ['dependency', 'context', 'last-target', 'invalid', 'promise']) {
    const h = harness(), snapshot = h.snapshot(), before = clone(h.doc);let calls = 0;
    const result = h.plan(snapshot, (paint, target) => {
      calls++;
      if (fail === 'dependency') h.styles.set('style', clone(h.styles.get('style')));
      if (fail === 'context') h.setScope({ ...context(), available: false });
      if (fail === 'last-target') h.locals.delete('same');
      if (fail === 'invalid' && target.owner === 'local') return { valid: false, nextPaint: paint };
      if (fail === 'promise') return Promise.resolve({ valid: true, nextPaint: paint });
      return h.mutate('opacity', '22')(paint, target);
    }, h.options);
    assert.equal(result, null, fail);assert.ok(calls > 0);assert.deepEqual(h.doc, before, 'no earlier planned target is installed');
  }
});

test('real capture revalidates actor ABA and owns commit success; pure plan never acknowledges or installs', () => {
  const h = harness();let scope = context(), consumed = 0;
  const capture = createInspectorPaintCapture({ getContext: () => scope, resolveTarget: () => h.snapshot(),
    readSource: h.readers.readSource, readSlot: h.readers.readSlot, cloneRecord: (_owner, record) => clone(record), canUse: () => true,
    consume: (snapshot, _intent, protocol) => {
      const result = h.plan(snapshot, h.mutate('opacity', '22'), { isCurrent: protocol.isCurrent });
      assert.ok(result);consumed++;return true; // No installation/ack: capture MUST reject this.
    } });
  let token = capture.capture({ collection: 'fills', index: 0 });assert.ok(token);
  const before = clone(h.doc);assert.equal(capture.consume(token, { kind: 'field' }), false);
  assert.equal(consumed, 1);assert.deepEqual(h.doc, before);assert.equal(capture.isCurrent(token), false);
  token = capture.capture({ collection: 'fills', index: 0 });
  scope = { ...scope, actorKey: 'second', generation: 1 };capture.reconcile();
  scope = { ...scope, actorKey: 'actor', generation: 2 };
  assert.equal(capture.consume(token, { kind: 'field' }), false);assert.equal(consumed, 1);
});

test('nested native plan calls are rejected, thrown mutation is not hidden, and later independent plan remains usable', () => {
  const h = harness(), snapshot = h.snapshot();let nested;
  const result = h.plan(snapshot, (paint, target) => {
    nested = h.plan(snapshot, h.mutate('hex', '123456'), h.options);
    return h.mutate('opacity', '10')(paint, target);
  }, h.options);
  assert.equal(nested, null);assert.ok(result);
  assert.throws(() => h.plan(snapshot, () => { throw new Error('native policy rejected'); }, h.options), /native policy rejected/);
  assert.ok(h.plan(snapshot, h.mutate('opacity', '10'), h.options));
});

test('gradient edits preserve full parent paint and report only scalar active-stop metadata', () => {
  const h = harness();
  for (const record of [h.doc, h.local]) record.fills[0] = { ...record.fills[0], type: 'GRADIENT_LINEAR',
    gradientStops: [{ position: 0, color: '#112233' }, { position: 1, color: '#FFFFFF' }],
    gradientTransform: [[1, 2, 3], [4, 5, 6]], imageRef: 'untargeted', custom: { original: true } };
  const result = h.plan(h.snapshot(), (paint, target) => h.values.value(paint,
    { kind: 'gradient-stop', stopIndex: 0 }, .75, target), h.options);
  assert.ok(result);assert.equal(result.slotResults.length, 2);
  assert.equal(result.slotResults.every(value => Object.keys(value).sort().join(',') === 'activeGradientStop,collection,id,index,owner'), true);
  const next = result.documentRecords.get('same').fills[0];
  assert.deepEqual(next.gradientTransform, h.doc.fills[0].gradientTransform);assert.equal(next.imageRef, 'untargeted');
  assert.deepEqual(next.custom, { original: true });
});
