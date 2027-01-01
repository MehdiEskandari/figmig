import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { createInspectorFillReactAdapter } from './inspector-fill-react-adapter.js';
import { createRecordPaintTestHarness } from './paint-editor-record-test-support.mjs';
import { createInspectorFillPresentation } from './inspector-fill-presentation.js';
import { createInspectorFillRowValues } from './inspector-fill-values.js';
import { createPaintEditorValues } from './paint-editor-values.js';
import { createRecordPaintEditorAdapter } from './paint-editor-record-adapter.js';
import { createInspectorPaintRecordPlan } from './inspector-paint-record-plan.js';
import { installedNative } from './inspector-appearance-native-test-support.mjs';
import { inspectorNumericArrowAdjustment } from './numeric-input-step-utils.js';
import { parseInspectorNumericExpression } from './inspector-numeric-expression.js';

const bundle = await build({ entryPoints: [new URL('../src/features/inspector-fill/store.ts', import.meta.url).pathname], bundle: true, write: false, platform: 'node', format: 'esm' });
const { createInspectorFillStore } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].contents).toString('base64')}`);
const copy = value => structuredClone(value);
const target = (sourceIndex = 0) => ({ collection: 'fills', sourceIndex });
const row = (kind, sourceIndex = 0, extra = {}) => ({ kind, target: target(sourceIndex), ...extra });
const paint = (color = '#123456', opacity = .6) => ({ type: 'SOLID', color, opacity, visible: true });

// Real typed section store -> scalar projector -> complete native capture ->
// pure row/collection planners -> silent native record installation -> native
// history/Undo/Redo. Browser focus, pixels and picker DOM are not asserted here.
function fixture({ mixed = false, local = false, paints = null, unequal = false, readonly = false } = {}) {
  const h = createRecordPaintTestHarness({ mixed, local }), { env, native, scope } = h;
  if (paints) {
    h.documents.get('shape').fills = copy(paints);
    h.state.localObjects[0].fills = copy(paints);
  }
  if (unequal) h.state.localObjects[0].fills = [paint('#abcdef'), paint('#112233')];
  scope.editable = !readonly;
  for (const name of ['reorderArray', 'paintKindLabel', 'normalizedDesignHexInputValue']) env[name] = installedNative(name, env);
  env.parseInspectorNumericValue = parseInspectorNumericExpression;
  const reports = [], reads = { selection: 0, resolve: 0, project: 0, picker: 0 }, tickets = new Map(), dependencies = new Map();
  let fill, retireDuringPicker = false, throwPublication = false;
  const store = createInspectorFillStore({ report: error => reports.push(error) }), get = () => store.getState();
  const projector = createInspectorFillPresentation({ ...env, clamp: native.clamp,
    designVariableNameForPaint: () => '', designVariableInspectorLabel: value => value });
  const rowValues = createInspectorFillRowValues({ ...env, inspectorNumericArrowAdjustment, paintValues: createPaintEditorValues(env) });
  const ports = { ...native,
    rowValues, getContext: () => scope,
    cloneRecord: (_owner, record) => copy(record),
    captureSelection() { reads.selection++;return env.selectedInspectorSelectionModel(); },
    resolveSection(selection, context) {
      reads.resolve++;
      const sources = selection.entries.map(entry => native.readSource(entry.owner, entry.sourceId, context));
      sources.push(...[...dependencies].map(([id, record]) => ({ owner: 'variable', id, record, version: record.revision })));
      return { sources, guard: () => true };
    },
    readSource(owner, id, context) {
      if (owner === 'variable') { const record = dependencies.get(id);return record && { owner, id, record, version: record.revision }; }
      return native.readSource(owner, id, context);
    },
    canUse: (_snapshot, intent, context) => intent === 'inspect' || context.editable,
    canEdit: source => scope.editable && source.record.locked !== true,
    reorderArray: env.reorderArray,
    project(snapshot, ui, selection) {
      reads.project++;
      const nodes = selection.entries.map(entry => entry.owner === 'local' ? env.inspectorNodeForLocalObject(entry.record) : entry.record);
      const node = nodes.length > 1 ? env.buildMixedInspectorSelectionAggregate(nodes) : nodes[0];
      return projector.read({ active: true, node, editable: snapshot.context.editable }, ui);
    },
    autocomplete(snapshot, _target, raw) {
      return { formatted: { label: raw, color: '#123456' }, variables: [] };
    },
    capturePicker(descriptor, { selection, snapshot, operation }) {
      assert.equal(operation.isCurrent(), true);
      reads.picker++;
      const token = `picker:${reads.picker}`;
      tickets.set(token, { descriptor, selection, snapshot, operation });
      if (retireDuringPicker) scope.generation++;
      return token;
    },
    releasePicker: token => tickets.delete(token),
    publishUi() { if (throwPublication) throw Error('publish failure');get().publish(); },
    report: error => reports.push(error),
  };
  fill = createInspectorFillReactAdapter(ports);
  function connect() { get().connect(fill);return get().sectionToken; }
  const operation = token => ({ sectionToken: token, signal: new AbortController().signal, isCurrent: () => fill.isCurrent(token) });
  return { ...h, fill, ports, reports, reads, tickets, dependencies, store, get, connect, operation,
    setRetireDuringPicker: () => { retireDuringPicker = true; },
    setThrowPublication: () => { throwPublication = true; } };
}

function wireRealPicker(h) {
  const { env } = h;
  env.paintAuxiliaryRecordVersions = new WeakMap();
  for (const name of ['paintAuxiliaryRecordVersion', 'pageBackgroundSyntheticPaint',
    'currentPageStoredBackgroundColor', 'normalizeCanvasPageBackgroundColor']) env[name] = installedNative(name, env);
  let handoff = null, selectionReads = 0;
  const picker = createRecordPaintEditorAdapter({ ...env, ...h.native,
    getContext: () => h.scope, readUi: () => h.ui().ui, getState: () => h.state,
    selectedInspectorSelectionModel: () => assert.fail('picker must not rediscover selection'),
    captureSelection(_target, operation) {
      selectionReads++;
      assert.equal(operation, handoff.operation);
      return { selection: handoff.selection, isCurrent: operation.isCurrent };
    },
    readTarget: env.readInspectorPositionTarget, readRecord: env.readInspectorPositionTarget,
    readPage: id => env.pageById.get(id),
    readPageRecord(id) { const record = env.pageById.get(id);return record && { record, version: env.paintAuxiliaryRecordVersion(record) }; },
    readCollection: () => null, readCatalog: () => ({ styles: [], variables: [], collections: [] }),
    capturePrimary: () => assert.fail('section primary must be pinned'), parentTarget: () => null, resolveStyleNode: () => null,
    readStyle: () => null, readVariable: () => null,
    readAuxiliaryVersion: (_owner, _id, record) => env.paintAuxiliaryRecordVersion(record),
    cloneRecord: (_owner, record) => copy(record), normalizedDrawToolName: () => 'pen', pencilToolId: 'design-pencil',
    selectionColorEntry: () => null, selectionColorScopeForEntry: () => null, selectionColorScopeIsCurrent: () => false,
    allowMissingSlot: request => request.entrance === 'apply-style' && request.index === 0,
    missingPaint: () => env.defaultPaintForType('SOLID', null), pageBackgroundSyntheticPaint: env.pageBackgroundSyntheticPaint,
    presentation(resources) { return { ...env, variableById: resources.variableById, variableResolver: resources.variableResolver,
      activeVariableModesForNode: () => resources.activeModes, localStyleNodes: () => [...resources.styleById.values()] }; },
    publishUi() { h.ui().publish();h.get().publish(); },
  });
  h.ports.capturePicker = (descriptor, captured) => {
    handoff = captured;
    return picker.captureEntrance({ collection: 'fills', index: descriptor.kind === 'editor' ? descriptor.target.sourceIndex : 0,
      entrance: descriptor.kind === 'library' ? 'apply-style' : 'paint' }, captured.operation);
  };
  h.ports.releasePicker = picker.releaseEntrance;
  h.ui().connect(picker);
  return { picker, selectionReads: () => selectionReads };
}

for (const local of [false, true]) test(`HEX defers ${local ? 'local' : 'document'} writes until terminal; full records undo/redo once`, () => {
  const h = fixture({ local, paints: [paint('#123456'), paint('#abcdef')] }), before = h.records(), token = h.connect();
  assert.ok(token);
  const id = h.get().begin(token, target(1), 'hex');assert.ok(id);
  assert.equal(h.get().input(token, id, '00ffaa'), true);
  assert.deepEqual(h.records(), before);assert.equal(h.count(), 0);
  const done = h.get().finish(token, id, 'enter');assert.equal(done.status, 'committed');
  assert.equal(h.get().sectionToken, token, 'own ACK preserves section and input owner');
  assert.equal(h.get().snapshot.rows[0].hex.value, '00FFAA');
  const after = h.records();assert.equal(h.count(), 1);
  assert.equal(h.env.undoLocalHistory(), true);assert.deepEqual(h.records(), before);
  assert.equal(h.env.redoLocalHistory(), true);assert.deepEqual(h.records(), after);
  assert.equal(h.reads.selection, 1);assert.equal(h.reads.resolve, 1);assert.deepEqual(h.reports, []);
});

test('HEX Escape/IME and untouched field produce no records/history; opacity live preview Escape commits once', () => {
  const h = fixture(), before = h.records(), token = h.connect();
  let id = h.get().begin(token, target(), 'hex');h.get().input(token, id, 'abcdef');
  assert.equal(h.get().finish(token, id, 'escape').status, 'cancelled');assert.deepEqual(h.records(), before);
  id = h.get().begin(token, target(), 'hex');h.get().input(token, id, 'abcdef', true);
  assert.equal(h.get().finish(token, id, 'enter').status, 'cancelled');assert.deepEqual(h.records(), before);
  id = h.get().begin(token, target(), 'opacity');assert.equal(h.get().finish(token, id, 'blur').status, 'unchanged');
  assert.equal(h.count(), 0);
  id = h.get().begin(token, target(), 'opacity');assert.equal(h.get().input(token, id, '50/2'), true);
  assert.equal(h.documents.get('shape').fills[0].opacity, .25);
  assert.equal(h.get().finish(token, id, 'escape').status, 'committed');assert.equal(h.count(), 1);
  assert.equal(h.state.inspectorMultiSelectionMutationPreview, null);assert.deepEqual(h.reports, []);
});

test('opacity scrub keeps precise baseline, ACKs multiple writes, and pointer cancel restores exact records/history', () => {
  const h = fixture({ paints: [paint('#123456', .4567)] }), before = h.records(), token = h.connect();
  const id = h.get().begin(token, target(), 'opacity', 7);assert.equal(h.get().edit.draft, '.4567'.replace(/^\./, '0.'));
  for (const value of [.6, .7123, .5123]) assert.equal(h.get().previewScrub(token, id, value), true);
  assert.equal(h.documents.get('shape').fills[0].opacity, .5123);assert.equal(h.count(), 1);
  assert.equal(h.get().finish(token, id, 'pointer-cancel').status, 'cancelled');
  assert.deepEqual(h.records(), before);assert.equal(h.count(), 0);assert.equal(h.get().sectionToken, token);
  assert.equal(h.state.inspectorMultiSelectionMutationPreview, null);assert.deepEqual(h.reports, []);
});

test('opacity Arrow parses current draft and uses rounded field entry, preserving native step history boundaries', () => {
  const h = fixture({ paints: [paint('#123456', .4567)] }), token = h.connect();
  let id = h.get().begin(token, target(), 'opacity');assert.equal(h.get().edit.draft, '46');
  id = h.get().step(token, id, 1, false);assert.ok(id);assert.equal(h.documents.get('shape').fills[0].opacity, .47);
  h.get().input(token, id, '50/2');id = h.get().step(token, id, 1, true);
  assert.ok(id);assert.equal(h.documents.get('shape').fills[0].opacity, .35);
  assert.equal(h.count(), 2);h.get().finish(token, id, 'cancel');assert.deepEqual(h.reports, []);
});

for (const local of [false, true]) test(`empty ${local ? 'local' : 'document'} section sentinel supports append, row removal and reappend without recapture`, () => {
  const h = fixture({ local, paints: [] }), before = h.records(), token = h.connect();
  assert.equal(h.get().snapshot.kind, 'empty');
  assert.equal(h.get().begin(token, target(), 'hex'), null, 'absent sentinel grants no field authority');
  assert.equal(h.get().command(token, { kind: 'add', collection: 'fills', mode: 'append' }), true);
  assert.equal(h.get().snapshot.kind, 'rows');assert.equal(h.get().sectionToken, token);
  assert.equal(h.get().command(token, row('remove')), true);assert.equal(h.get().snapshot.kind, 'empty');
  const record = local ? h.state.localObjects[0] : h.documents.get('shape');assert.deepEqual(record.fills, []);
  assert.equal(h.get().command(token, { kind: 'add', collection: 'fills', mode: 'append' }), true);
  assert.equal(h.count(), 3);assert.equal(h.reads.selection, 1);assert.deepEqual(h.reports, []);
  h.env.undoLocalHistory();h.env.undoLocalHistory();h.env.undoLocalHistory();assert.deepEqual(h.records(), before);
});

test('compatible mixed HEX + discrete raw-index reorder and visibility use original complete document/local batch', () => {
  const h = fixture({ mixed: true, paints: [paint('#123456'), paint('#abcdef')] }), before = h.records(), token = h.connect();
  assert.deepEqual(h.get().snapshot.rows.map(value => value.sourceIndex), [1, 0]);
  const id = h.get().begin(token, target(1), 'hex');assert.ok(id);
  h.get().input(token, id, 'eeccaa');assert.equal(h.get().finish(token, id, 'blur').status, 'committed');
  for (const record of [h.documents.get('shape'), h.state.localObjects[0]]) assert.equal(h.env.colorHexToken(record.fills[1].color), 'EECCAA');
  assert.equal(h.get().command(token, row('reorder', 1, { toSourceIndex: 0 })), true);
  assert.equal(h.get().command(token, row('toggle-visibility', 0)), true);
  for (const record of [h.documents.get('shape'), h.state.localObjects[0]]) {
    assert.equal(h.env.colorHexToken(record.fills[0].color), 'EECCAA');assert.equal(record.fills[0].visible, false);
  }
  assert.equal(h.count(), 3);assert.equal(h.reads.selection, 1);assert.deepEqual(h.reports, []);
  for (let i = 0; i < 3; i++) h.env.undoLocalHistory();assert.deepEqual(h.records(), before);
});

test('mixed replacement captures a picker ticket only AFTER complete batch acknowledgment with refreshed original selection', () => {
  const h = fixture({ mixed: true, unequal: true }), token = h.connect();assert.equal(h.get().snapshot.kind, 'mixed');
  let opened = 0;
  assert.equal(h.get().command(token, { kind: 'add', collection: 'fills', mode: 'replace' }, ticket => {
    opened++;const captured = h.tickets.get(ticket);
    assert.deepEqual(captured.selection.entries.map(entry => entry.record.fills.length), [1, 1]);
    for (const entry of captured.selection.entries) assert.equal(entry.record, entry.owner === 'local' ? h.state.localObjects[0] : h.documents.get('shape'));
    assert.equal(captured.operation.isCurrent(), true);return true;
  }), true);
  assert.equal(opened, 1);assert.equal(h.tickets.size, 0);assert.equal(h.reads.selection, 1);assert.equal(h.count(), 1);
  assert.deepEqual(h.reports, []);
});

test('readonly projection and exact picker inspection remain available while mutation stays blocked and cold unavailable never traverses', () => {
  const h = fixture({ readonly: true }), token = h.connect(), before = h.records();assert.ok(token);
  assert.equal(h.get().snapshot.rows[0].controls.openEditor, true);assert.equal(h.get().begin(token, target(), 'hex'), null);
  assert.equal(h.get().command(token, row('remove')), false);
  assert.equal(h.get().picker(token, { kind: 'editor', target: target() }, () => true), true);
  assert.deepEqual(h.records(), before);assert.equal(h.count(), 0);
  h.get().disconnect();h.scope.available = false;const count = h.reads.selection;
  assert.equal(h.connect(), null);assert.equal(h.reads.selection, count);
});

for (const retire of ['record', 'other-row', 'dependency', 'actor-aba', 'page-aba', 'permission', 'route']) test(`${retire} retirement cannot finish a captured old draft or rollback foreign records`, () => {
  const h = fixture({ paints: [paint('#123456'), paint('#abcdef')] });
  h.dependencies.set('color', { id: 'color', revision: 0 });
  const token = h.connect(), id = h.get().begin(token, target(1), 'opacity');h.get().input(token, id, '25');
  if (retire === 'record' || retire === 'other-row') {
    const previous = h.documents.get('shape');h.documents.set('shape', { ...copy(previous), custom: { foreign: true }, ...(retire === 'other-row' ? { fills: [paint('#fedcba'), previous.fills[1]] } : {}) });
  } else if (retire === 'dependency') h.dependencies.set('color', { id: 'color', revision: 1 });
  else if (retire === 'actor-aba') h.scope.generation += 2;
  else if (retire === 'page-aba') h.scope.editorEpoch += 2;
  else if (retire === 'permission') { h.scope.editable = false;h.scope.permissionEpoch++; }
  else h.scope.routeKey = 'prototype';
  const foreign = h.records(), history = h.count();
  assert.equal(h.get().input(token, id, '80'), false);h.get().finish(token, id, 'cancel');
  assert.deepEqual(h.records(), foreign);assert.equal(h.count(), history);
  assert.equal(h.state.inspectorMultiSelectionMutationPreview, null);assert.equal(h.get().edit, null);
});

test('picker retirement while its capture port runs discards ticket and never calls host open', () => {
  const h = fixture(), token = h.connect();h.setRetireDuringPicker();let open = 0;
  assert.equal(h.get().picker(token, { kind: 'editor', target: target() }, () => { open++;return true; }), false);
  assert.equal(open, 0);assert.equal(h.tickets.size, 0);assert.equal(h.count(), 0);
});

test('publication reentry cannot keep editing the old selection or release a newer preview owner', () => {
  const h = fixture(), token = h.connect(), id = h.get().begin(token, target(), 'opacity');
  h.onPublication(() => { h.scope.generation++;h.state.inspectorMultiSelectionMutationPreview = { interactionId: 'newer-preview' }; });
  assert.equal(h.get().input(token, id, '25'), false);
  assert.equal(h.state.inspectorMultiSelectionMutationPreview.interactionId, 'newer-preview');
  const foreign = h.records();h.get().finish(token, id, 'cancel');assert.deepEqual(h.records(), foreign);
  assert.equal(h.get().edit, null);
});

test('current direct store disconnect must rollback its live preview before retiring the native lease', () => {
  const h = fixture(), before = h.records(), token = h.connect(), id = h.get().begin(token, target(), 'opacity');
  h.get().input(token, id, '25');assert.equal(h.count(), 1);
  h.get().disconnect();assert.deepEqual(h.records(), before);assert.equal(h.count(), 0);
  assert.equal(h.state.inspectorMultiSelectionMutationPreview, null);assert.equal(h.get().sectionToken, null);
});

test('engine replacement cancels its old current preview before capturing the successor section', () => {
  const h = fixture(), before = h.records(), token = h.connect(), id = h.get().begin(token, target(), 'opacity');
  h.get().input(token, id, '25');const next = createInspectorFillReactAdapter(h.ports);
  h.get().connect(next);
  assert.deepEqual(h.records(), before);assert.equal(h.count(), 0);
  assert.equal(h.get().ready, true);assert.ok(h.get().sectionToken);assert.notEqual(h.get().sectionToken, token);
  assert.equal(h.get().snapshot.rows[0].opacity.value, .6);assert.equal(h.fill.isCurrent(token), false);
  assert.deepEqual(h.reports, []);
});

test('reentrant engine connection during old cancellation retains the newer draft, records, preview and ready state', () => {
  const h = fixture(), token = h.connect(), id = h.get().begin(token, target(), 'opacity');
  h.get().input(token, id, '25');const next = createInspectorFillReactAdapter(h.ports);
  let nextToken, nextId;
  h.onPublication(() => {
    h.onPublication(() => {});
    h.get().connect(next);nextToken = h.get().sectionToken;
    nextId = h.get().begin(nextToken, target(), 'opacity');assert.ok(nextId);
    assert.equal(h.get().input(nextToken, nextId, '90'), true);
  });
  h.get().disconnect();
  assert.equal(h.get().ready, true);assert.equal(h.get().sectionToken, nextToken);
  assert.equal(h.get().edit.id, nextId);assert.equal(h.get().edit.draft, '90');
  assert.equal(h.documents.get('shape').fills[0].opacity, .9);assert.equal(h.count(), 1);
  assert.ok(h.state.inspectorMultiSelectionMutationPreview);
  assert.equal(h.get().finish(nextToken, nextId, 'enter').status, 'committed');
  assert.equal(h.state.inspectorMultiSelectionMutationPreview, null);
});

test('all planned successor sources are acknowledged before any native publication or picker capture', () => {
  const h = fixture({ mixed: true, paints: [paint('#123456'), paint('#abcdef')] }), token = h.connect();
  let observations = 0;
  h.onPublication(() => {
    observations++;
    assert.equal(h.fill.isCurrent(token), true);
    const selected = h.fill.selectionFor(token);
    for (const entry of selected.entries) {
      assert.equal(entry.record, entry.owner === 'local' ? h.state.localObjects[0] : h.documents.get('shape'));
      assert.equal(entry.inspectorNode.fills[1].visible, false);
    }
    assert.equal(selected.rootEntries[0], selected.entries[0]);
  });
  assert.equal(h.get().command(token, row('toggle-visibility', 1)), true);
  assert.ok(observations);assert.equal(h.reads.selection, 1);assert.deepEqual(h.reports, []);
});

test('absent slot, mismatched source index, unsupported Stroke and foreign operation cannot borrow the section sentinel', () => {
  const h = fixture(), token = h.connect(), op = h.operation(token), before = h.records();
  for (const value of [target(99), { collection: 'strokes', sourceIndex: 0 }, { collection: 'fills', sourceIndex: -1 }]) {
    assert.equal(h.fill.begin(token, value, 'hex', 'field', op), null);
    assert.equal(h.fill.execute(token, { kind: 'remove', target: value }, op), false);
  }
  assert.equal(h.fill.begin(token, target(), 'hex', 'field', { ...op, sectionToken: 'other' }), null);
  assert.deepEqual(h.records(), before);assert.equal(h.count(), 0);assert.equal(h.fill.isCurrent(token), true);
});

test('failed publication is a failed preview, retires its lease and cannot later turn into a successful terminal', () => {
  const h = fixture(), token = h.connect(), id = h.get().begin(token, target(), 'opacity');h.setThrowPublication();
  assert.equal(h.get().input(token, id, '25'), false);const installed = h.records();
  assert.equal(h.get().edit, null);assert.equal(h.state.inspectorMultiSelectionMutationPreview, null);
  assert.equal(h.get().finish(token, id, 'enter'), null);assert.deepEqual(h.records(), installed);
  assert.ok(h.reports.some(error => /publish failure/.test(error.message)));
});

test('real shared picker consumes section row capture once, after own row edits, and keeps its own accepted source lease', () => {
  const h = fixture({ paints: [paint('#123456'), paint('#abcdef')] }), { picker, selectionReads } = wireRealPicker(h);
  const token = h.connect(), id = h.get().begin(token, target(1), 'hex');
  h.get().input(token, id, '00ffaa');h.get().finish(token, id, 'enter');
  const beforePicker = h.records();let ticket;
  assert.equal(h.get().picker(token, { kind: 'editor', target: target(1) }, captured => {
    ticket = captured;return h.ui().open({ collection: 'fills', index: 1, captureToken: captured });
  }), true, h.calls.reports.map(String).join('\n'));
  assert.equal(h.ui().snapshot.color.hex, '00FFAA');assert.equal(selectionReads(), 1);
  assert.equal(h.ui().begin({ kind: 'field', field: 'hex' }), true);
  assert.equal(h.ui().setDraft('112233'), true);assert.equal(h.ui().setDraft('223344'), true);
  assert.equal(h.ui().finish('enter').accepted, true);
  assert.notEqual(h.get().sectionToken, token, 'section observes shared picker write as a new captured source');
  assert.equal(h.get().snapshot.rows[0].hex.value, '223344');assert.equal(selectionReads(), 1);
  const afterPicker = h.records();assert.equal(h.count(), 2);
  h.env.undoLocalHistory();assert.deepEqual(h.records(), beforePicker);
  h.env.redoLocalHistory();assert.deepEqual(h.records(), afterPicker);
  assert.equal(picker.open({ collection: 'fills', index: 1, captureToken: ticket }), null, 'used handoff cannot reopen');
  assert.deepEqual(h.reports, []);assert.deepEqual(h.calls.reports, []);
});

test('optional binding planner receives actual nonzero row slots and uses the same complete record/history owner', () => {
  const h = fixture({ paints: [paint('#123456'), paint('#abcdef')] });
  const planner = createInspectorPaintRecordPlan(h.ports), before = h.records();
  h.ports.autocomplete = () => ({ formatted: { label: '#ABCDEF', color: '#ABCDEF' }, variables: [{ id: 'blue', label: 'Blue', color: '#abcdef', enabled: true }] });
  h.dependencies.set('blue', { id: 'blue', revision: 0 });
  h.ports.planCommand = (snapshot, command, options) => {
    assert.equal(command.kind, 'bind-variable');assert.equal(snapshot.request.index, 1);
    assert.equal(snapshot.slots.length, 1);assert.equal(snapshot.slots[0].index, 1);
    assert.ok(snapshot.sources.some(source => source.owner === 'variable' && source.id === command.variableId));
    return planner(snapshot, paint => ({ valid: true, nextPaint: { ...paint, colorVariableId: command.variableId } }), options);
  };
  const token = h.connect();assert.equal(h.get().command(token, row('bind-variable', 1, { variableId: 'blue' })), true);
  assert.equal(h.documents.get('shape').fills[0].colorVariableId, undefined);
  assert.equal(h.documents.get('shape').fills[1].colorVariableId, 'blue');assert.equal(h.count(), 1);
  h.env.undoLocalHistory();assert.deepEqual(h.records(), before);assert.deepEqual(h.reports, []);
});
