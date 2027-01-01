import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createInspectorFillRecordPlan } from './inspector-fill-record-plan.js';
import { createInspectorPaintTargets } from './inspector-paint-targets.js';
import { createLocalObjectRecordUtils } from './local-object-record-utils.js';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import { applyTypographyDraftToLocalTextRecord } from './typography-mutation-utils.js';
import { nodeWithDetachedPaintStyle } from './paint-style-binding-utils.js';
import { buildMixedInspectorSelectionAggregate } from './mixed-inspector-selection-utils.js';
import { documentRecordsEquivalent } from '../core/document-records.js';
import { fillInspectorPresentationEntries, fillReorderDestinationSourceIndex } from '../inspector/fill-section.js';
import * as utils from '../core/utils.js';

const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const installed = (name, env) => Function('env', `with(env){return (${viewerFunctionSource(source, name)});}`)(env);
const clone = value => value == null ? value : JSON.parse(JSON.stringify(value));
const solid = (extra = {}) => ({ type: 'SOLID', color: '#336699', opacity: .75, visible: true,
  blendMode: 'MULTIPLY', custom: { keep: ['paint'] }, ...extra });
const key = value => `${value.owner}:${value.id}`;
const owned = ['fills', 'fillStyleRef', 'fillStyleName'];
const freeze = value => { if (value && typeof value === 'object') { Object.values(value).forEach(freeze);Object.freeze(value); } return value; };
const row = (kind, sourceIndex = 0, extra = {}) => ({ kind, target: { collection: 'fills', sourceIndex }, ...extra });

function harness() {
  const page = { id: 'page' }, docs = new Map(), locals = new Map(), styles = new Map();
  const doc = { id: 'same', pageId: 'page', parentId: 'page', type: 'RECTANGLE', x: 1.23456, y: 9.87654,
    width: 55.4321, height: 33.2345, fills: [solid(), solid({ color: '#ABCDEF', visible: false })],
    strokes: [solid({ color: '#FFEECC' })], effects: [{ type: 'DROP_SHADOW', radius: 12, custom: true }],
    fillStyleRef: { id: 'style' }, fillStyleName: 'Brand', strokeStyleRef: { id: 'stroke-style' },
    variableBindings: [{ field: 'WIDTH', value: { aliasId: 'width' } }], custom: { record: ['keep'] } };
  const local = { ...clone(doc), kind: 'star', pointCount: 7, innerRatio: .35, cornerSmoothing: .67,
    variableModeBySet: [{ setId: 'theme', modeId: 'dark' }],
    points: [{ x: 10, y: 20, controlIn: { x: 4, y: 6 }, custom: { mirror: true } }] };
  delete local.type;delete local.opacity;delete local.cornerRadius;delete local.strokeAlign;
  docs.set(doc.id, doc);locals.set(local.id, local);styles.set('style', { id: 'style', styleType: 'FILL', fills: [solid()] });
  const context = { scopeKey: 'document', documentId: 'doc', actorKey: 'actor', pageId: 'page',
    selectionKey: 'selected', routeKey: 'design', generation: 1, permissionEpoch: 0, available: true, editable: true };
  let targets = [{ owner: 'document', id: 'same' }, { owner: 'local', id: 'same' }], current = true;
  const env = { utils, state: {}, nodeById: docs, inspectorPositionRecordVersions: new Map(),
    contextMenuIdentities: new WeakMap(), contextMenuIdentitySequence: 0, localObjectForId: id => locals.get(id),
    applyTypographyDraftToLocalTextRecord, nodeWithDetachedPaintStyle, buildMixedInspectorSelectionAggregate,
    documentRecordsEquivalent };
  for (const name of ['rgbaParts', 'roundMetric', 'clonePaint', 'reorderArray', 'readPaintCollection',
    'contextMenuIdentity', 'readInspectorPositionTarget']) env[name] = installed(name, env);
  const localUtils = createLocalObjectRecordUtils({ state: {}, pageById: new Map([['page', page]]), currentPage: () => page,
    sanitizeLocalObjectParentId: value => value, worldRectForItem: record => record,
    currentPageBackgroundColor: () => '#fff', rgbaParts: env.rgbaParts });
  env.normalizeLocalObjectRecord = localUtils.normalizeLocalObjectRecord;
  env.localObjectFromInspectorDraft = installed('localObjectFromInspectorDraft', env);
  const readers = createInspectorPaintTargets({ getState: () => ({}), selectedInspectorSelectionModel: () => { throw Error('late selection read'); },
    readTarget: env.readInspectorPositionTarget, readPage: id => id === page.id ? page : null,
    normalizedDrawToolName: () => 'pen', selectionColorEntry: () => null, selectionColorScopeForEntry: () => null,
    selectionColorScopeIsCurrent: () => false, readStyle: id => styles.get(id), readVariable: () => null,
    readAuxiliaryVersion: () => 0, dependencies: () => ({ sources: [] }), allowMissingSlot: () => false, pencilToolId: 'pencil' });
  const native = { readSource: readers.readSource, readSlot: readers.readSlot,
    canEdit: value => value.record.locked !== true,
    projectLocal: localUtils.inspectorNodeForLocalObject,
    localObjectFromInspectorDraft: env.localObjectFromInspectorDraft, clonePaint: env.clonePaint, reorderArray: env.reorderArray };
  const plan = createInspectorFillRecordPlan(native);
  function snapshot() {
    const sources = targets.map(target => readers.readSource(target.owner, target.id, context));
    sources.push(readers.readSource('style', 'style', context));
    const slots = sources.filter(value => value.owner !== 'style').flatMap(value =>
      Array.from({ length: (value.record.fills?.length || 0) + 1 }, (_, index) => readers.readSlot(value, { ...value, collection: 'fills', index })));
    return { context, sources, slots, originals: sources.map(value => ({ ...value, record: clone(value.record) })) };
  }
  const options = () => ({ targets: targets.map(value => ({ ...value })), isCurrent: () => current });
  function nativePolicy(command) {
    const entries = targets.map(target => {
      const record = (target.owner === 'local' ? locals : docs).get(target.id);
      return { ...target, sourceId: target.id, record, node: target.owner === 'local' ? native.projectLocal(record) : record };
    });
    const expected = new Map(), events = [];
    const policyEnv = { ...env, state: { selectedId: doc.id }, selectedNode: () => doc, selectedLocalInspectorTarget: () => null,
      selectedInspectorSelectionModel: () => ({ isMulti: entries.length > 1, entries }),
      viewerSessionAllowsMutation: () => true,
      commitSelectedNodeMutation: callback => { for (const entry of entries) expected.set(key(entry), callback(entry.node));return true; },
      paintInspectorPresentationUpdate: () => ({ interactionId: 'reference-only', phase: 'change' }),
      discretePaintEffectVisibilityPresentationOptions: () => null,
      preserveInspectorScrollAcrossDiscreteMutation: callback => callback(),
      setActiveColorEditor: (...args) => events.push(['picker', ...args]),
    };
    for (const name of ['beginPaintMutationPreview', 'renderInteractivePaintPreviewLayer', 'schedulePaintMutationPreviewRelease',
      'renderInspector', 'renderInspectorForDiscreteLiveMutation', 'beginMixedPaintInspectorPresentationPreview',
      'finishPaintInspectorPresentationInteraction', 'scheduleInspectorMutationRefresh', 'scheduleInspectorMutationPreviewRelease']) policyEnv[name] = () => {};
    for (const name of ['colorPickerCollectionIsSupported', 'replaceMixedSelectionFills', 'updatePaintCollection', 'addPaintLayer', 'removePaintLayer',
      'removeSelectedPaintStyle', 'togglePaintVisibility', 'reorderDesignLayer']) policyEnv[name] = installed(name, policyEnv);
    if (command.kind === 'add') policyEnv.addPaintLayer('fills');
    else if (command.kind === 'remove') policyEnv.removePaintLayer('fills', command.target.sourceIndex);
    else if (command.kind === 'remove-style') policyEnv.removeSelectedPaintStyle('fills');
    else if (command.kind === 'toggle-visibility') policyEnv.togglePaintVisibility('fills', command.target.sourceIndex);
    else policyEnv.reorderDesignLayer('fills', command.target.sourceIndex, command.toSourceIndex);
    return { expected, events };
  }
  return { doc, local, docs, locals, styles, env, context, native, readers, plan, snapshot, options, nativePolicy, localUtils,
    setTargets: value => { targets = value; }, retire: () => { current = false; } };
}

function compareOwnedToNative(h, result, command) {
  const { expected, events } = h.nativePolicy(command);
  for (const change of result.changes) {
    const reference = expected.get(key(change));assert.ok(reference, key(change));
    for (const field of owned) assert.deepEqual(change.record[field], reference[field], `${key(change)}.${field}`);
    for (const field of Object.keys(change.previousRecord).filter(field => !owned.includes(field))) {
      assert.equal(change.record[field], change.previousRecord[field], `unowned ${key(change)}.${field}`);
    }
  }
  return events;
}

test('append matches actual native callback and preserves complete document/local owners without projected defaults', () => {
  const h = harness(), command = { kind: 'add', collection: 'fills', mode: 'append' }, captured = h.snapshot();
  freeze(h.doc);freeze(h.local);
  const result = h.plan(captured, command, h.options());
  assert.ok(result);assert.equal(result.changed, true);assert.equal(result.changes.length, 2);
  compareOwnedToNative(h, result, command);
  assert.equal(result.documentRecords.size, 1);assert.equal(result.localRecords.size, 1);
  assert.equal(result.documentRecords.has('style'), false);
  assert.equal(result.openPicker, undefined, 'ordinary append does not open the mixed replacement picker');
  for (const [next, before] of [[result.documentRecords.get('same'), h.doc], [result.localRecords.get('same'), h.local]]) {
    assert.equal(next.fills[0], before.fills[0]);assert.equal(next.fills[1], before.fills[1]);
    assert.deepEqual(next.fills[2], { type: 'SOLID', visible: true, opacity: 1, blendMode: 'NORMAL', color: 'rgba(110,126,181,1)' });
    assert.equal(next.fillStyleRef, null);assert.equal(next.fillStyleName, '');
  }
  assert.notEqual(result.documentRecords.get('same').fills[2], result.localRecords.get('same').fills[2]);
  for (const field of ['type', 'opacity', 'cornerRadius', 'strokeAlign']) assert.equal(Object.hasOwn(result.localRecords.get('same'), field), false, field);
  assert.deepEqual(result.touchedSlots.map(value => [key(value), value.index, value.previousExists, value.exists]),
    [['document:same', 2, false, true], ['local:same', 2, false, true]]);
});

test('mixed replacement matches installed native policy for every owner and returns only a post-ack picker hint', () => {
  const h = harness();h.local.fills = [solid({ color: '#998811' })];
  const command = { kind: 'add', collection: 'fills', mode: 'replace' }, before = clone([h.doc, h.local]);
  const result = h.plan(h.snapshot(), command, h.options());
  assert.ok(result);assert.equal(result.changes.length, 2);
  assert.deepEqual(compareOwnedToNative(h, result, command), [['picker', 'fills', 0]]);
  assert.deepEqual(result.openPicker, { collection: 'fills', sourceIndex: 0 });
  assert.ok(Object.isFrozen(result.openPicker));assert.equal(Object.hasOwn(result, 'pickerToken'), false);
  assert.deepEqual([h.doc, h.local], before);
  assert.equal(result.documentRecords.get('same').fills.length, 1);assert.equal(result.localRecords.get('same').fills.length, 1);
  assert.equal(result.touchedSlots.filter(value => !value.exists).length, 1);
  assert.equal(h.plan(h.snapshot(), { ...command, mode: 'append' }, h.options()), null);
  assert.equal(h.plan(h.snapshot(), row('remove'), h.options()), null, 'mixed surface has no primary-only row removal');
});

test('remove first/last fills matches native callbacks, preserves survivors and declares shifted slots/tombstones', () => {
  for (const index of [0, 1]) {
    const h = harness(), command = row('remove', index), result = h.plan(h.snapshot(), command, h.options());
    compareOwnedToNative(h, result, command);
    for (const [next, before] of [[result.documentRecords.get('same'), h.doc], [result.localRecords.get('same'), h.local]]) {
      assert.equal(next.fills.length, 1);assert.equal(next.fills[0], before.fills[index ? 0 : 1]);
    }
    assert.equal(result.touchedSlots.filter(value => !value.exists).length, 2);
    assert.equal(result.slotResults.filter(value => value.index === 1).every(value => !value.exists && value.item === null), true);
  }
  const h = harness();h.doc.fills = [solid()];h.local.fills = [solid()];
  const result = h.plan(h.snapshot(), row('remove'), h.options());
  assert.deepEqual(result.documentRecords.get('same').fills, []);assert.deepEqual(result.localRecords.get('same').fills, []);
});

test('toggle visibility runs actual mixed native paint callback and preserves bindings/style-independent metadata', () => {
  for (const visible of [false, true, undefined]) {
    const h = harness();for (const record of [h.doc, h.local]) {
      if (visible === undefined) delete record.fills[0].visible;else record.fills[0].visible = visible;
      record.fills[0].colorVariableId = 'stable-alias';record.fills[0].boundVariables = { color: { id: 'stable-alias' } };
    }
    const command = row('toggle-visibility'), result = h.plan(h.snapshot(), command, h.options());
    compareOwnedToNative(h, result, command);
    for (const next of [result.documentRecords.get('same'), result.localRecords.get('same')]) {
      assert.equal(next.fills[0].visible, visible === false);assert.equal(next.fills[0].colorVariableId, 'stable-alias');
      assert.deepEqual(next.fills[0].boundVariables, { color: { id: 'stable-alias' } });
    }
  }
});

test('remove-style means clearing the full stack and style identity, including name-only legacy styles', () => {
  const h = harness();delete h.doc.fillStyleRef;delete h.local.fillStyleRef;
  const command = { kind: 'remove-style', collection: 'fills' }, result = h.plan(h.snapshot(), command, h.options());
  compareOwnedToNative(h, result, command);
  for (const next of [result.documentRecords.get('same'), result.localRecords.get('same')]) {
    assert.deepEqual(next.fills, []);assert.equal(next.fillStyleRef, null);assert.equal(next.fillStyleName, '');
  }
  assert.equal(result.touchedSlots.length, 4);assert.equal(result.touchedSlots.every(value => !value.exists), true);
});

test('visual Fill reorder uses actual reverse-source translation and preserves duplicate equal row identities', () => {
  const h = harness();for (const record of [h.doc, h.local]) record.fills = [solid(), solid(), solid({ color: '#ABCDEF' })];
  const from = 0, display = fillInspectorPresentationEntries(h.doc.fills).map(value => value.index);
  assert.deepEqual(display, [2, 1, 0]);
  const toSourceIndex = fillReorderDestinationSourceIndex(display, from, 2, 'before');
  assert.equal(toSourceIndex, 2);
  const command = row('reorder', from, { toSourceIndex }), result = h.plan(h.snapshot(), command, h.options());
  compareOwnedToNative(h, result, command);
  for (const [next, before] of [[result.documentRecords.get('same'), h.doc], [result.localRecords.get('same'), h.local]]) {
    assert.equal(next.fills[0], before.fills[1]);assert.equal(next.fills[1], before.fills[2]);assert.equal(next.fills[2], before.fills[0]);
  }
  assert.equal(result.touchedSlots.length, 6);
});

test('same-index reorder and empty unstyled remove-style preserve no-op record identity', () => {
  const h = harness(), result = h.plan(h.snapshot(), row('reorder', 0, { toSourceIndex: 0 }), h.options());
  assert.equal(result.changed, false);assert.equal(result.documentRecords.get('same'), h.doc);assert.equal(result.localRecords.get('same'), h.local);
  assert.deepEqual(result.changes, []);assert.deepEqual(result.touchedSlots, []);
  for (const record of [h.doc, h.local]) { record.fills = [];delete record.fillStyleName;delete record.fillStyleRef; }
  const empty = h.plan(h.snapshot(), { kind: 'remove-style', collection: 'fills' }, h.options());
  assert.equal(empty.changed, false);assert.equal(empty.documentRecords.get('same'), h.doc);assert.equal(empty.localRecords.get('same'), h.local);
});

test('authored empty local fills survive an older converter that substitutes a default paint', () => {
  const h = harness(), convert = h.native.localObjectFromInspectorDraft;
  h.native.localObjectFromInspectorDraft = (record, draft) => ({ ...convert(record, draft), fills: draft.fills.length
    ? draft.fills : [{ type: 'SOLID', color: '#D9D9D9', opacity: 1, visible: true, blendMode: 'NORMAL' }] });
  const result = h.plan(h.snapshot(), { kind: 'remove-style', collection: 'fills' }, h.options());
  assert.deepEqual(result.localRecords.get('same').fills, []);
  assert.equal(result.localRecords.get('same').fillStyleRef, null);assert.equal(result.localRecords.get('same').fillStyleName, '');
  for (const field of Object.keys(h.local).filter(field => !owned.includes(field))) assert.equal(result.localRecords.get('same')[field], h.local[field], field);
});

test('final removal and remove-style retain empty fills through actual local conversion, normalization, JSON reload and reprojection', () => {
  for (const command of [row('remove'), { kind: 'remove-style', collection: 'fills' }]) {
    const h = harness();h.local.fills = [solid()];h.doc.fills = [solid()];
    const normalized = h.localUtils.normalizeLocalObjectRecord(h.local);h.locals.set('same', normalized);
    const result = h.plan(h.snapshot(), command, h.options()), next = result.localRecords.get('same');
    const converted = h.env.localObjectFromInspectorDraft(normalized, { sourceLocalObjectId: 'same', pageId: 'page', fills: [] });
    assert.deepEqual(converted.fills, [], 'shared native converter accepts authored empty collections');
    assert.deepEqual(next.fills, []);
    const reloaded = h.localUtils.normalizeLocalObjectRecord(clone(next));assert.deepEqual(reloaded, next);
    assert.deepEqual(h.localUtils.inspectorNodeForLocalObject(reloaded).fills, []);
    for (const field of Object.keys(normalized).filter(field => !owned.includes(field))) assert.deepEqual(next[field], normalized[field], field);
  }
});

test('an unbound local projection does not materialize absent style identity fields during a Fill edit', () => {
  for (const field of ['fillStyleRef', 'fillStyleName']) {
    const h = harness();h.setTargets([{ owner: 'local', id: 'same' }]);
    delete h.local.fillStyleRef;delete h.local.fillStyleName;h.local[field] = field === 'fillStyleRef' ? null : '';
    const result = h.plan(h.snapshot(), row('remove', 1), h.options()), next = result.localRecords.get('same');
    const absent = field === 'fillStyleRef' ? 'fillStyleName' : 'fillStyleRef';
    assert.equal(Object.hasOwn(next, absent), false);assert.equal(next[field], h.local[field]);
  }
});

test('appending an equal default is a new slot, not an alias of an existing paint', () => {
  const h = harness();for (const record of [h.doc, h.local]) record.fills = [
    { type: 'SOLID', visible: true, opacity: 1, blendMode: 'NORMAL', color: 'rgba(110,126,181,1)' }];
  const result = h.plan(h.snapshot(), { kind: 'add', collection: 'fills', mode: 'append' }, h.options());
  for (const [next, before] of [[result.documentRecords.get('same'), h.doc], [result.localRecords.get('same'), h.local]]) {
    assert.equal(next.fills[0], before.fills[0]);assert.notEqual(next.fills[1], before.fills[0]);assert.deepEqual(next.fills[1], before.fills[0]);
  }
});

test('raw unauthored local fills use native projection defaults only for the explicit requested collection', () => {
  const h = harness();delete h.local.fills;h.setTargets([{ owner: 'local', id: 'same' }]);
  const projected = h.native.projectLocal(h.local), before = clone(h.local);
  const result = h.plan(h.snapshot(), { kind: 'add', collection: 'fills', mode: 'append' }, h.options());
  assert.equal(result.localRecords.get('same').fills.length, projected.fills.length + 1);
  for (const field of Object.keys(before).filter(field => !owned.includes(field))) assert.deepEqual(result.localRecords.get('same')[field], before[field], field);
  assert.deepEqual(h.local, before);assert.equal(Object.hasOwn(result.localRecords.get('same'), 'type'), false);
});

test('local complete record survives actual normalizer, JSON reload and native reprojection', () => {
  const h = harness(), normalized = h.localUtils.normalizeLocalObjectRecord(h.local);h.locals.set('same', normalized);
  const command = row('remove', 0), result = h.plan(h.snapshot(), command, h.options()), next = result.localRecords.get('same');
  const reloaded = h.localUtils.normalizeLocalObjectRecord(clone(next));assert.deepEqual(reloaded, next);
  assert.deepEqual(h.localUtils.inspectorNodeForLocalObject(reloaded).fills, next.fills);
  for (const field of Object.keys(normalized).filter(field => !owned.includes(field))) assert.deepEqual(next[field], normalized[field], field);
});

test('invalid commands and partial/missing/duplicate/foreign target closure fail before any source change', () => {
  const h = harness(), captured = h.snapshot(), before = clone([h.doc, h.local]), command = row('remove');
  for (const invalid of [{ kind: 'add', collection: 'strokes', mode: 'append' }, { kind: 'detach-style', collection: 'fills' },
    row('remove', 8), row('remove', -1), row('reorder', 0, { toSourceIndex: 8 }), { kind: 'add', collection: 'fills', mode: 'replace' }]) {
    assert.equal(h.plan(captured, invalid, h.options()), null);
  }
  for (const targets of [[], [...h.options().targets, h.options().targets[0]], [{ owner: 'style', id: 'style' }],
    [{ owner: 'document', id: 'missing' }]]) assert.equal(h.plan(captured, command, { ...h.options(), targets }), null);
  assert.equal(h.plan({ ...captured, sources: captured.sources.filter(value => value.owner !== 'local') }, command, h.options()), null);
  assert.equal(h.plan({ ...captured, sources: [...captured.sources, captured.sources[0]] }, command, h.options()), null);
  assert.equal(h.plan({ ...captured, slots: [...captured.slots, captured.slots[0]] }, command, h.options()), null);
  assert.deepEqual([h.doc, h.local], before);
});

test('every canonical reference, version, raw slot and dependency is checked rather than looking up a new selection', () => {
  for (const replace of [h => h.docs.set('same', clone(h.doc)), h => h.locals.set('same', clone(h.local)),
    h => h.styles.set('style', clone(h.styles.get('style'))), h => h.env.inspectorPositionRecordVersions.set('local:same', 1),
    h => { h.local.fills[0] = clone(h.local.fills[0]); }, h => { h.doc.pageId = 'other'; }]) {
    const h = harness(), captured = h.snapshot();replace(h);
    assert.equal(h.plan(captured, row('remove'), h.options()), null);
  }
  const h = harness(), captured = h.snapshot();h.retire();
  assert.equal(h.plan(captured, row('remove'), h.options()), null, 'same IDs after actor/page/selection ABA do not revive retired native scope');
});

test('last-target capability denial and conversion-time retirement produce no partial write plan', () => {
  const h = harness(), captured = h.snapshot(), before = clone([h.doc, h.local]);
  h.native.canEdit = value => value.owner !== 'local';
  assert.equal(h.plan(captured, row('remove'), h.options()), null);assert.deepEqual([h.doc, h.local], before);
  h.native.canEdit = () => true;
  const convert = h.native.localObjectFromInspectorDraft;
  h.native.localObjectFromInspectorDraft = (...args) => { const value = convert(...args);h.retire();return value; };
  assert.equal(h.plan(captured, row('remove'), h.options()), null);assert.deepEqual([h.doc, h.local], before);
});

test('accepted replacement records require acknowledged successor capture; old source versions cannot plan a second edit', () => {
  const h = harness(), captured = h.snapshot();
  const first = h.plan(captured, row('remove', 1), h.options());assert.ok(first);
  for (const change of first.changes) {
    (change.owner === 'local' ? h.locals : h.docs).set(change.id, change.record);
    h.env.inspectorPositionRecordVersions.set(key(change), 1);
  }
  assert.equal(h.plan(captured, row('toggle-visibility'), h.options()), null);
  const second = h.plan(h.snapshot(), row('toggle-visibility'), h.options());assert.ok(second);
  assert.equal(second.documentRecords.get('same').fills.length, 1);assert.equal(second.localRecords.get('same').fills.length, 1);
  assert.equal(second.documentRecords.get('same').fills[0].visible, false);
  assert.equal(Object.hasOwn(second.changes[0], 'version'), false, 'native installation, not planning, allocates accepted versions');
});

test('native helper reentry is rejected and a failed helper cannot strand the planning lease', () => {
  const h = harness(), captured = h.snapshot(), reorder = h.native.reorderArray;let nested;
  h.native.reorderArray = (...args) => { nested = h.plan(captured, row('remove'), h.options());return reorder(...args); };
  assert.ok(h.plan(captured, row('reorder', 0, { toSourceIndex: 1 }), h.options()));assert.equal(nested, null);
  h.native.reorderArray = () => { throw Error('native planning failure'); };
  assert.throws(() => h.plan(captured, row('reorder', 0, { toSourceIndex: 1 }), h.options()), /native planning failure/);
  h.native.reorderArray = reorder;assert.ok(h.plan(captured, row('remove'), h.options()));
});

test('export visibility authors the requested boolean and changes only the complete captured frame flag', () => {
  for (const checked of [false, true]) {
    const h = harness();h.setTargets([{ owner: 'document', id: 'same' }]);
    h.doc.type = 'FRAME';h.doc.exportSettings = [{ format: 'PNG', constraint: { type: 'SCALE', value: 2 }, suffix: '@2x' }];
    h.doc.backgroundVisible = !checked;
    const before = clone(h.doc), captured = h.snapshot();freeze(h.doc);
    const expected = { ...h.doc, backgroundVisible: checked };
    const result = h.plan(captured, { kind: 'export-visibility', checked }, h.options());assert.ok(result);
    assert.deepEqual(result.documentRecords.get('same'), expected);assert.equal(result.localRecords.size, 0);
    assert.equal(result.changed, true);assert.equal(result.changes.length, 1);assert.deepEqual(result.touchedSlots, []);
    const next = result.documentRecords.get('same');
    for (const name of Object.keys(h.doc).filter(name => name !== 'backgroundVisible')) assert.equal(next[name], h.doc[name], name);
    assert.deepEqual(h.doc, before);assert.equal(result.documentRecords.has('style'), false);
    assert.ok(result.slotResults.every(slot => slot.item === captured.slots.find(value => value.owner === slot.owner && value.id === slot.id && value.index === slot.index).item));
  }
});

test('export visibility preserves actual helper capability, exact boolean intent, all-source fences and no-op identities', () => {
  const h = harness(), command = { kind: 'export-visibility', checked: false };
  h.doc.type = 'FRAME';h.doc.exportSettings = [{ format: 'SVG' }];
  assert.equal(h.plan(h.snapshot(), command, h.options()), null, 'Mixed selection has no export checkbox');
  h.setTargets([{ owner: 'document', id: 'same' }]);
  for (const patch of [{ type: 'RECTANGLE' }, { fills: [] }, { exportSettings: [] }, { exportSettings: null }, { __mixedSelection: true }, { locked: true }]) {
    const original = { ...h.doc };Object.assign(h.doc, patch);
    assert.equal(h.plan(h.snapshot(), command, h.options()), null, JSON.stringify(patch));
    for (const name of Object.keys(h.doc)) if (!Object.hasOwn(original, name)) delete h.doc[name];Object.assign(h.doc, original);
  }
  for (const checked of [undefined, 0, 1, 'false', null]) assert.equal(h.plan(h.snapshot(), { ...command, checked }, h.options()), null);
  h.doc.backgroundVisible = false;
  const unchanged = h.plan(h.snapshot(), command, h.options());assert.ok(unchanged);assert.equal(unchanged.changed, false);
  assert.equal(unchanged.documentRecords.get('same'), h.doc);assert.deepEqual(unchanged.changes, []);
  delete h.doc.backgroundVisible;
  const authored = h.plan(h.snapshot(), { ...command, checked: true }, h.options());assert.equal(authored.changed, true);
  assert.equal(authored.documentRecords.get('same').backgroundVisible, true, 'Actual native callback authors explicit true');
  const captured = h.snapshot();h.styles.set('style', { ...h.styles.get('style'), name: 'new dependency' });
  assert.equal(h.plan(captured, command, h.options()), null);
  const current = h.snapshot();h.docs.set('same', { ...h.doc });assert.equal(h.plan(current, command, h.options()), null);
});

test('eligible local frame export flag avoids old converter no-op and survives real normalization plus JSON restore without unrelated edits', () => {
  const h = harness();h.setTargets([{ owner: 'local', id: 'same' }]);h.local.kind = 'frame';
  h.local.exportSettings = [{ format: 'PNG' }];
  const projected = h.localUtils.inspectorNodeForLocalObject(h.local);
  assert.equal(projected.type, 'FRAME');assert.ok(projected.exportSettings.length);
  const legacy = h.env.localObjectFromInspectorDraft(h.local, { ...projected, backgroundVisible: false });
  assert.equal(legacy.backgroundVisible, undefined, 'Actual old generic converter drops the checkbox write');
  const captured = h.snapshot(), before = clone(h.local);
  const result = h.plan(captured, { kind: 'export-visibility', checked: false }, h.options());assert.ok(result);
  assert.equal(result.documentRecords.size, 0);const next = result.localRecords.get('same');
  assert.equal(next.backgroundVisible, false);
  for (const name of Object.keys(h.local)) assert.equal(next[name], h.local[name], name);
  assert.deepEqual(h.local, before);assert.deepEqual(result.touchedSlots, []);
  const restored = h.localUtils.normalizeLocalObjectRecord(JSON.parse(JSON.stringify(h.localUtils.normalizeLocalObjectRecord(next))));
  assert.equal(restored.backgroundVisible, false);assert.deepEqual(restored.exportSettings, next.exportSettings);
  const oldProjection = h.localUtils.inspectorNodeForLocalObject(restored);
  assert.equal(Object.hasOwn(oldProjection, 'backgroundVisible'), false, 'Separate section read overlay is required and reported to central owner');
  h.local.kind = 'rectangle';assert.equal(h.plan(h.snapshot(), { kind: 'export-visibility', checked: false }, h.options()), null);
});
