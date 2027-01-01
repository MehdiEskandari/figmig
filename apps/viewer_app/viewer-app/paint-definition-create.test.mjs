import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createPaintDefinitionCreatePlan } from './paint-definition-create-plan.js';
import { createPaintDefinitionCreateTransaction } from './paint-definition-create-transaction.js';
import { createPaintDefinitionCreateLifecycle } from './paint-definition-create-lifecycle.js';
import { createPaintEditorNestedPresentation } from './paint-editor-nested-presentation.js';
import { colorStylePreviewBackground } from './color-style-editor.js';
import { createPaintEditorPresentation } from './paint-editor-presentation.js';
import { createPaintEditorValues } from './paint-editor-values.js';
import { createPaintDefinitionCustomEngine } from './paint-definition-custom-engine.js';
import { documentRecordsEquivalent } from '../core/document-records.js';
import { createVariableResolver } from '../data/variable-resolver.js';
import { paintColorVariableId, paintWithoutColorVariableBinding } from '../data/paint-variable-bindings.js';
import { createRecordPaintTestHarness } from './paint-editor-record-test-support.mjs';
import { installedNative } from './inspector-appearance-native-test-support.mjs';

const copy = value => structuredClone(value);
const identity = source => JSON.stringify([source.owner, source.id]);

// Consumer prepare/install, narrow local paint conversion, style policy, full
// history capture and Undo/Redo execute the actual installed native functions.
// Definition silent installation is an explicit fixture port: the current
// central replaceVariableDefinitionState still publishes synchronously and
// cannot be represented as a production silent installer here.
function fixture({ mixed = true, selectionColors = false, guides = false, definitions = { collections: [], variables: [] } } = {}) {
  const collection = guides ? 'layoutGrids' : 'fills';
  const h = createRecordPaintTestHarness({ mixed, rawLocal: false, collection });
  const { env, state, documents, localHistory } = h;
  if (guides) for (const record of [documents.get('shape'), state.localObjects[0]]) Object.assign(record, {
    gridStyleRef: 'guide-style', gridStyleName: 'Guide Style',
    layoutGrids: [{ pattern: 'GRID', size: 13.125, color: 'rgba(12,34,56,0.4)', privateGuide: { keep: true },
      variableBindings: { size: { id: 'size-alias' } } }, { pattern: 'ROWS', sectionSize: 17.125, privateSibling: true }] });
  let definitionState = copy(definitions), definitionVersion = 0, disposed = false;
  const events = [], faults = {};
  Object.assign(env, {
    clonePaintList: copy, styleNodeByRef: new Map(),
    variableDefinitionStateForStorage: () => copy(definitionState),
    replaceVariableDefinitionState(next) { definitionState = copy(next);definitionVersion++; },
  });
  for (const name of ['createLocalStyleNode', 'cloneStylePaintsForNode', 'styleRefForNode', 'paintStylePatch',
    'localObjectFromInspectorPaintDraft', 'syncStyleNodeRecord']) env[name] = installedNative(name, env);
  const originalSync = env.syncNodeRecord;
  env.syncNodeRecord = (id, record) => {
    const existed = env.nodes.some(node => node.id === id);
    const result = originalSync(id, record);
    if (!existed) env.nodes.push(record);
    return result;
  };
  if (selectionColors) {
    documents.get('shape').strokes = copy(documents.get('shape').fills);
    documents.get('shape').fills.push({ type: 'SOLID', color: '#ABCDEF', opacity: .4 });
  }
  const readSource = (owner, id, context) => owner === 'definitions'
    ? { record: definitionState, version: definitionVersion }
    : h.native.readSource(owner, id, context);
  const projectSource = source => source.owner === 'local' ? env.inspectorNodeForLocalObject(source.record) : source.record;
  function capture() {
    const selection = env.selectedInspectorSelectionModel();
    return {
      context: { ...h.scope },
      sources: [...selection.entries.map(entry => ({ owner: entry.owner, id: entry.sourceId,
        ...readSource(entry.owner, entry.sourceId, h.scope) })),
      { owner: 'definitions', id: 'catalog', ...readSource('definitions', 'catalog') }],
      targets: selection.entries.map(entry => ({ owner: entry.owner, id: entry.sourceId,
        usages: [{ collection, index: 0 }, ...(selectionColors && entry.owner === 'document'
          ? [{ collection: 'strokes', index: 0 }] : [])] })),
      primary: { owner: selection.primary.owner, id: selection.primary.sourceId, collection, index: 0 },
    };
  }
  const sameScope = snapshot => !disposed && JSON.stringify(snapshot.context) === JSON.stringify(h.scope)
    && snapshot.context.editable === true;
  const sourcesCurrent = snapshot => snapshot.sources.every(source => {
    const live = readSource(source.owner, source.id, snapshot.context);
    return live?.record === source.record && live.version === source.version;
  });
  const current = snapshot => sameScope(snapshot) && sourcesCurrent(snapshot)
    && snapshot.targets.every(target => !readSource(target.owner, target.id, snapshot.context)?.record.locked);
  const policy = {
    readSource, projectSource, canEdit: source => !source.record.locked,
    readPaintCollection: env.readPaintCollection,
    localObjectFromInspectorPaintDraft: env.localObjectFromInspectorPaintDraft,
    variableState: snapshot => snapshot.sources.find(source => source.owner === 'definitions').record,
    collectionWritable: value => value.remote !== true,
    activeModes: node => node.variableModes || {}, createStyle: env.createLocalStyleNode,
    paintStylePatch: env.paintStylePatch, defaultPaintForType: env.defaultPaintForType,
    rgbaParts: env.rgbaParts, rgbaFromParts: env.rgbaFromParts, clamp: env.utils.clamp,
    parseColor: env.utils.parseColorString, nextCollectionId: () => 'local-variable-collection-created',
    nextModeId: () => 'created-mode', nextVariableId: () => 'local-variable-created',
    nextCollectionName: name => name, now: () => 123,
  };
  const planner = createPaintDefinitionCreatePlan(policy);
  function preparedCurrent(prepared, phase) {
    if (!sameScope(prepared.before)) return false;
    for (const before of prepared.before.sources) {
      const after = prepared.after.sources.find(source => identity(source) === identity(before));
      const live = readSource(before.owner, before.id, prepared.before.context);
      const matches = source => live?.record === source.record && live.version === source.version;
      if (phase === 'before' ? !matches(before) : phase === 'after' ? !matches(after) : !matches(before) && !matches(after)) return false;
    }
    if (prepared.style) {
      const live = documents.get(prepared.style.id);
      if (phase === 'before' ? !!live : phase === 'after' ? live !== prepared.style : live && live !== prepared.style) return false;
    }
    return true;
  }
  const transaction = createPaintDefinitionCreateTransaction({
    history: localHistory, current,
    beforeBegin(snapshot, metadata) { events.push('before');faults.before?.();return metadata.isCurrent(); },
    prepare(snapshot, plan, metadata) {
      faults.prepare?.();
      if (!metadata.isCurrent()) return null;
      const records = env.preparePaintRecordPlan(plan.documentRecords, plan.localRecords,
        { isCurrent: metadata.isCurrent, willWrite: () => metadata.isCurrent() });
      if (!records) return null;
      const style = plan.definition?.kind === 'style' ? plan.definition.record : null;
      if (style && documents.has(style.id)) return null;
      const nextDefinitions = plan.definition?.kind === 'variable' ? plan.definition.state : definitionState;
      const replacements = new Map(records.changes.map(change => [identity(change), {
        owner: change.owner, id: change.id, record: change.record,
        version: env.nextPaintNodeRecordVersion(change.owner, change.id, change.record),
      }]));
      const after = { ...snapshot, sources: snapshot.sources.map(source => replacements.get(identity(source))
        || (source.owner === 'definitions' && nextDefinitions !== definitionState
          ? { ...source, record: nextDefinitions, version: definitionVersion + 1 } : source)) };
      return { before: snapshot, after, records, style, definition: plan.definition,
        changed: !!plan.definition || records.changes.length > 0 };
    },
    preparedCurrent,
    pushFull(label, metadata) { events.push('history');env.pushLocalHistorySnapshot(label, metadata); },
    install(prepared, metadata) {
      events.push('install');faults.installBefore?.(prepared);
      if (faults.noAck) return true;
      function installDefinitions() {
        if (prepared.style) env.syncStyleNodeRecord(prepared.style);
        if (prepared.definition?.kind === 'variable') {
          definitionState = prepared.definition.state;definitionVersion++;
        }
        faults.installed?.(prepared);
      }
      if (!prepared.records.changes.length) {
        installDefinitions();return metadata.acknowledge(prepared.after);
      }
      return env.installInspectorRecordPlan(prepared.records, {
        isCurrent: metadata.isCurrent, deferPublication: true, beforeAcknowledge: installDefinitions,
        acknowledge() {
          events.push('ack');
          if (faults.partialAck) return false;
          if (!metadata.acknowledge(prepared.after)) return false;
          if (faults.falseAfterAck) return false;
          return true;
        },
      });
    },
    validateSuccessor: (prepared, successor) => successor === prepared.after && preparedCurrent(prepared, 'after'),
    rollback(prepared) {
      events.push('rollback');
      for (const source of prepared.before.sources) {
        if (source.owner === 'definitions') { definitionState = source.record;definitionVersion++; }
        else if (source.owner === 'document') {
          env.syncNodeRecord(source.id, source.record);
        } else state.localObjects = state.localObjects.map(record => record.id === source.id ? source.record : record);
      }
      if (prepared.style) { documents.delete(prepared.style.id);env.nodes.splice(env.nodes.findIndex(node => node.id === prepared.style.id), 1); }
      return { ...prepared.before, sources: prepared.before.sources.map(source => ({ ...source,
        ...readSource(source.owner, source.id, prepared.before.context) })) };
    },
    validateRollback(prepared, successor) {
      return successor.targets === prepared.before.targets && successor.sources.length === prepared.before.sources.length
        && prepared.before.sources.every(source => successor.sources.some(next => identity(next) === identity(source) && next.record === source.record))
        && (!prepared.style || !documents.has(prepared.style.id));
    },
    publish(prepared, metadata) {
      events.push('publish');
      assert.ok(preparedCurrent(prepared, 'after'), 'every consumer and definition must exist before first publication');
      faults.publish?.(prepared);
      return metadata.isCurrent() && env.publishInspectorRecordPlan(prepared.records, metadata);
    },
    persist(metadata) { events.push('persist');faults.persist?.();return metadata.isCurrent(); },
    report(error) { events.push(error.message); },
  });

  const projection = createPaintEditorNestedPresentation({ ...env,
    colorStylePreviewBackground, paintColorVariableId,
    collectionRows: () => definitionState.collections.map(collection => ({ ...collection, variables: definitionState.variables.filter(variable => variable.collectionId === collection.id) })),
    variableResolvedType: variable => variable.resolvedType,
    variableValueColor: value => value?.color ? env.rgbaFromParts({ r: value.color.r * 255, g: value.color.g * 255, b: value.color.b * 255, a: value.color.a }) : '', variableValueForMode: (variable, mode) => variable.valuesByMode?.[mode],
    variableById: { get: id => definitionState.variables.find(value => value.id === id) },
    variableResolver: { resolveColor: (...args) => createVariableResolver({ variableCollections: definitionState.collections,
      variables: definitionState.variables }).resolveColor(...args) },
    designVariableDisplayName: variable => variable.name,
    selectionColorStackPreview: paints => colorStylePreviewBackground(paints, { backgroundForPaint: paint => paint.color }),
    readDraftPicker: (node, draft) => customProjection(node, draft, customUi),
  });
  const tickets = new Map();
  const lifecycle = createPaintDefinitionCreateLifecycle({ ...policy,
    consumeEntrance(ticket) { const value = tickets.get(ticket);tickets.delete(ticket);return value || null; },
    current, plan: planner, transaction,
    paintCssColorWithOpacity: env.paintCssColorWithOpacity, rgbaParts: env.rgbaParts, rgbaFromParts: env.rgbaFromParts,
    project(snapshot, draft) { return projection.readCreate({ active: true, current: current(snapshot), editable: true,
      node: projectSource(snapshot.sources.find(source => identity(source) === identity(snapshot.primary))), draft }); },
    projectAlias(snapshot, draft) { return projection.readAlias({ active: true, current: current(snapshot), editable: true,
      librariesGrid: draft.aliasGrid, node: projectSource(snapshot.sources.find(source => identity(source) === identity(snapshot.primary))), draft }); },
    resolveAlias(snapshot, id) {
      const variable = policy.variableState(snapshot).variables.find(row => row.id === id);
      if (!variable || variable.resolvedType !== 'COLOR') return null;
      const color = createVariableResolver({ variableCollections: definitionState.collections, variables: definitionState.variables })
        .resolveColor(id, policy.activeModes(projectSource(snapshot.sources.find(source => identity(source) === identity(snapshot.primary)))));
      return color ? { id: variable.id, color } : null;
    },
    publish() { events.push('ui');faults.ui?.(); },
    release(_snapshot, reason) { events.push(`release:${reason}`); },
  });
  const picker = createPaintEditorPresentation(env);
  const customUi = { tab: 'custom', model: 'hex', activeGradientStop: 0 };
  function customProjection(node, draft, ui) {
    const paint = draft.tab === 'style' ? draft.stylePaints[draft.stylePaintIndex] : draft.draftPaint;
    return picker.read({ active: true, node: { ...node, styleVariableDraft: [paint] }, editor: { collection: 'styleVariableDraft', index: 0 },
      itemOverride: draft.tab === 'style' ? draft.stylePaints[draft.stylePaintIndex] : draft.draftPaint, editable: true, activePickerTabOverride: 'custom',
      variantOverride: { name: 'styleVariableDraft', showLibrariesTab: true, showCreateStyleAction: false,
        showPaintTypeControls: false, showBlendControls: false, showContrastControls: false,
        allowColorModelMenu: true, allowNonSolidPaintTypes: false, customHeight: 496 } }, ui);
  }
  function projectCustom(value, ui, options = {}) {
    const primary = value.snapshot.sources.find(source => identity(source) === identity(value.snapshot.primary));
    if (Number.isInteger(options.gradientStopIndex)) {
      const stop = env.gradientStopsForPaint(value.paint)[options.gradientStopIndex];
      if (!stop) return null;
      const color = env.rgbaParts(stop.color), paint = { type: 'SOLID', color: env.rgbaFromParts({ ...color, a: 1 }), opacity: color.a };
      return picker.read({ active: true, node: { ...projectSource(primary), styleVariableDraft: [paint] },
        editor: { collection: 'styleVariableDraft', index: 0 }, editable: true, itemOverride: paint,
        dataCollection: 'styleVariableDraft', dataIndex: 0, gradientStopIndex: options.gradientStopIndex,
        activePickerTabOverride: 'custom', variantOverride: { name: 'gradientStop', showLibrariesTab: false,
          showCreateStyleAction: false, showPaintTypeControls: false, showBlendControls: false, showContrastControls: false } }, ui);
    }
    return customProjection(projectSource(primary), value.draft, ui);
  }
  const custom = createPaintDefinitionCustomEngine({ lifecycle, values: createPaintEditorValues(env),
    auxiliary: { ...env, equivalent: documentRecordsEquivalent, parseColorString: env.utils.parseColorString,
      clamp: env.utils.clamp, localSolidPaint: () => assert.fail('Custom draft never invokes Draw normalization'),
      pageBackgroundSyntheticPaint: installedNative('pageBackgroundSyntheticPaint', env),
      currentPageStoredBackgroundColor: installedNative('currentPageStoredBackgroundColor', env), readDrawDefaults: () => null },
    readUi: () => customUi, project: projectCustom,
    allowed(view, intent) {
      if (!view.editable) return false;
      if (intent.control === 'field') return view.color.model.fields.some(field => field.enabled);
      if (['spectrum', 'hue', 'alpha'].includes(intent.control)) return view.color[intent.control]?.enabled === true;
      if (intent.command === 'select-tab') return view.tabs.some(tab => tab.value === intent.tab && tab.enabled);
      if (['gradient-field', 'gradient-stop'].includes(intent.control)) return view.gradient?.stops.some(stop => stop.index === intent.stopIndex);
      if (intent.command === 'gradient-select') return view.gradient?.stops.some(stop => stop.index === intent.stopIndex);
      if (intent.command === 'swatch') return view.swatches.visible;
      return intent.request === 'eyedropper' && view.color.eyedropper;
    },
    request: (...args) => faults.request?.(...args),
  });
  const open = () => { const ticket = Symbol('entrance');tickets.set(ticket, capture());return lifecycle.open(ticket); };
  const stateSnapshot = () => ({ ...h.records(), definitions: copy(definitionState) });
  const draft = () => ({ tab: 'variable', name: 'Color', description: '', collectionId: '', detached: true,
    aliasVariableId: '', sourceColor: 'rgba(20,40,60,0.2)', stylePaints: copy(documents.get('shape').fills) });
  return { ...h, planner, transaction, lifecycle, custom, customUi, projectCustom, policy, events, faults, capture, open, current, draft,
    stateSnapshot, definitions: () => definitionState,
    retire() { h.scope.generation++; }, dispose() { disposed = true; } };
}

test('Guide Create seeds only its selected RGBA as a Solid definition draft and cancel after Add/Remove writes nothing', () => {
  const f = fixture({ guides: true }), before = f.stateSnapshot(), token = f.open();assert.ok(token);
  assert.equal(f.lifecycle.command(token, { kind: 'definition-tab', tab: 'style' }).accepted, true);
  assert.equal(f.lifecycle.read(token).snapshot.rows.length, 1);
  assert.equal(f.lifecycle.command(token, { kind: 'definition-add' }).accepted, true);
  assert.equal(f.lifecycle.read(token).snapshot.rows.length, 2);
  assert.equal(f.lifecycle.command(token, { kind: 'definition-remove', sourceIndex: 0 }).accepted, true);
  assert.equal(f.lifecycle.read(token).snapshot.rows.length, 1);
  assert.deepEqual(f.stateSnapshot(), before);assert.equal(f.count(), 0);
  assert.equal(f.lifecycle.close(token), true);assert.deepEqual(f.stateSnapshot(), before);
});

test('Guide Create color edits stay private until one complete final definition/consumer transaction', () => {
  const f = fixture({ guides: true }), before = f.stateSnapshot(), token = f.open();assert.ok(token);
  assert.equal(f.lifecycle.command(token, { kind: 'definition-tab', tab: 'style' }).accepted, true);
  assert.equal(f.lifecycle.input(token, { kind: 'definition-paint', sourceIndex: 0, field: 'color' }, 'FF8800').valid, true);
  assert.equal(f.lifecycle.input(token, { kind: 'definition-metadata', field: 'name' }, 'Guide Color').valid, true);
  assert.deepEqual(f.stateSnapshot(), before);
  assert.equal(f.lifecycle.command(token, { kind: 'definition-submit' }).accepted, true);assert.equal(f.count(), 1);
  const after = f.stateSnapshot(), style = after.documents.find(record => record.styleType === 'FILL');
  assert.deepEqual(style.fills, [{ type: 'SOLID', color: 'rgba(255, 136, 0, 1)', opacity: .4, visible: true, blendMode: 'NORMAL' }]);
  for (const domain of ['documents', 'locals']) {
    const expected = copy(before[domain][0]);expected.layoutGrids[0].color = 'rgba(255, 136, 0, 0.4)';
    expected.gridStyleRef = null;expected.gridStyleName = '';
    assert.deepEqual(after[domain].find(row => row.id === expected.id), expected);
  }
  f.env.undoLocalHistory();assert.deepEqual(f.stateSnapshot(), before);
  f.env.redoLocalHistory();assert.deepEqual(f.stateSnapshot(), after);
});

test('creation uses actual captured concrete Fill/Stroke slots, native variable policy and one full Undo/Redo', () => {
  const f = fixture({ selectionColors: true }), before = f.stateSnapshot(), snapshot = f.capture();
  const plan = f.planner.create(snapshot, f.draft(), { isCurrent: () => f.current(snapshot) });
  assert.ok(plan);
  assert.equal(f.transaction.commit(snapshot, plan).accepted, true);
  assert.equal(f.localHistory.undo.length, 1);
  assert.deepEqual(f.localHistory.undo[0].nodes, before.documents);
  assert.deepEqual(f.localHistory.undo[0].localObjects, before.locals);
  assert.deepEqual(f.localHistory.undo[0].variableState, before.definitions);
  assert.equal(f.definitions().collections[0].name, 'Variable collection');
  assert.equal(f.definitions().collections[0].modes[0].name, 'Mode 1');
  assert.deepEqual(f.definitions().variables[0].scopes, ['ALL_SCOPES']);
  for (const node of [f.documents.get('shape'), f.state.localObjects[0]]) {
    assert.equal(node.fills[0].colorVariableId, 'local-variable-created');
    assert.equal(node.fills[0].opacity, 1);
  }
  assert.equal(f.documents.get('shape').strokes[0].colorVariableId, 'local-variable-created');
  assert.deepEqual(f.documents.get('shape').fills[1], before.documents[0].fills[1]);
  const after = f.stateSnapshot();
  assert.deepEqual(f.events.filter(value => ['history', 'install', 'ack', 'publish', 'persist'].includes(value)),
    ['history', 'install', 'ack', 'publish', 'persist']);
  assert.equal(f.env.undoLocalHistory(), true);assert.deepEqual(f.stateSnapshot(), before);
  assert.equal(f.env.redoLocalHistory(), true);assert.deepEqual(f.stateSnapshot(), after);
});

test('style creation replaces complete touched stacks using actual native style reference and local conversion', () => {
  const f = fixture({ selectionColors: true }), before = f.stateSnapshot(), snapshot = f.capture();
  const draft = { ...f.draft(), tab: 'style', name: '', description: '  native description  ' };
  draft.stylePaints.push({ type: 'SOLID', color: '#000000', opacity: .2, visible: false });
  const plan = f.planner.create(snapshot, draft, { isCurrent: () => f.current(snapshot) });
  assert.ok(plan);
  assert.equal(plan.definition.record.name, 'Style');
  assert.equal(plan.definition.record.description, 'native description');
  assert.equal(f.transaction.commit(snapshot, plan).accepted, true);
  for (const node of [f.documents.get('shape'), f.state.localObjects[0]]) {
    assert.deepEqual(node.fills, draft.stylePaints);
    assert.equal(node.fillStyleRef.nodeId, plan.definition.record.id);
  }
  assert.deepEqual(f.documents.get('shape').strokes, draft.stylePaints);
  assert.equal(f.state.localObjects[0].width, before.locals[0].width);
  assert.deepEqual(f.state.localObjects[0].custom, before.locals[0].custom);
  assert.equal(f.count(), 1);
  const after = f.stateSnapshot();
  assert.equal(f.env.undoLocalHistory(), true);assert.deepEqual(f.stateSnapshot(), before);
  assert.equal(f.env.redoLocalHistory(), true);assert.deepEqual(f.stateSnapshot(), after);
});

test('source/permission/selection ABA and duplicate or missing consumers reject before history or definition', () => {
  for (const invalidate of [
    f => f.retire(), f => { f.scope.editable = false; },
    f => { f.documents.set('shape', copy(f.documents.get('shape'))); },
    f => { f.state.localObjects = []; },
    (_f, snapshot) => snapshot.targets.push(snapshot.targets[0]),
    (_f, snapshot) => { snapshot.targets[0].usages[0].index = 50; },
  ]) {
    const f = fixture(), snapshot = f.capture();invalidate(f, snapshot);
    const before = f.stateSnapshot();
    assert.equal(f.planner.create(snapshot, f.draft(), { isCurrent: () => f.current(snapshot) }), null);
    assert.equal(f.count(), 0);assert.deepEqual(f.stateSnapshot(), before);
  }
});

test('removed collection and unresolved alias reject instead of creating a fallback definition', () => {
  for (const patch of [{ collectionId: 'removed' }, { detached: false, aliasVariableId: 'missing' }]) {
    const f = fixture(), snapshot = f.capture();
    assert.equal(f.planner.create(snapshot, { ...f.draft(), ...patch }, { isCurrent: () => f.current(snapshot) }), null);
    assert.equal(f.count(), 0);assert.deepEqual(f.definitions(), { collections: [], variables: [] });
  }
});

test('transaction rejects missing or partial acknowledgment, rolls back only owned silent changes and the exact history cursor', () => {
  for (const fault of ['noAck', 'partialAck', 'falseAfterAck']) {
    const f = fixture(), before = f.stateSnapshot(), snapshot = f.capture();f.faults[fault] = true;
    const plan = f.planner.create(snapshot, f.draft(), { isCurrent: () => f.current(snapshot) });
    assert.equal(f.transaction.commit(snapshot, plan).accepted, false, fault);
    assert.deepEqual(f.stateSnapshot(), before, fault);
    assert.equal(f.count(), 0, fault);assert.equal(f.transaction.interaction(), null);
    assert.equal(f.events.includes('publish'), false);assert.equal(f.events.includes('persist'), false);
  }
});

test('foreign replacement after complete ACK suppresses persistence without restoring over the new owner', () => {
  const f = fixture(), snapshot = f.capture();
  const foreign = { ...f.documents.get('shape'), name: 'newer owner' };
  f.faults.publish = () => f.documents.set('shape', foreign);
  const plan = f.planner.create(snapshot, f.draft(), { isCurrent: () => f.current(snapshot) });
  assert.equal(f.transaction.commit(snapshot, plan).accepted, false);
  assert.equal(f.documents.get('shape'), foreign);
  assert.equal(f.events.includes('persist'), false);assert.equal(f.events.includes('rollback'), false);
  assert.equal(f.transaction.interaction(), null);
});

test('throwing preparation or installation never reports a commit or strands its transaction handle', () => {
  for (const port of ['before', 'prepare', 'installed']) {
    const f = fixture(), before = f.stateSnapshot(), snapshot = f.capture();
    f.faults[port] = () => { throw new Error(port); };
    const plan = f.planner.create(snapshot, f.draft(), { isCurrent: () => f.current(snapshot) });
    assert.equal(f.transaction.commit(snapshot, plan).accepted, false);
    assert.equal(f.transaction.interaction(), null);
    assert.deepEqual(f.stateSnapshot(), before);
    assert.equal(f.count(), 0);assert.equal(f.events.includes('persist'), false);
  }
});

test('live Style Add/Remove create separate history; color drafts never leak and cancel retains live edits', () => {
  const f = fixture(), before = f.stateSnapshot(), token = f.open();
  assert.ok(token);
  const command = intent => f.lifecycle.command(token, intent);
  assert.equal(command({ kind: 'definition-tab', tab: 'style' }).accepted, true);
  assert.equal(f.lifecycle.input(token, { kind: 'definition-paint', sourceIndex: 0, field: 'color' }, 'FF8800').valid, true);
  assert.equal(command({ kind: 'definition-add' }).accepted, true);
  assert.equal(f.count(), 1);
  assert.equal(f.documents.get('shape').fills[0].color, before.documents[0].fills[0].color);
  assert.equal(f.documents.get('shape').fills[1].opacity, .2);
  assert.equal(f.lifecycle.read(token).snapshot.rows[1].hex, 'FF8800');
  assert.equal(command({ kind: 'definition-remove', sourceIndex: 1 }).accepted, true);
  assert.equal(f.count(), 2);
  assert.equal(f.lifecycle.close(token), true);
  assert.equal(f.documents.get('shape').fills.length, 1);
  assert.equal(f.lifecycle.read(token), null);
  assert.equal(f.env.undoLocalHistory(), true);assert.equal(f.documents.get('shape').fills.length, 2);
  assert.equal(f.env.undoLocalHistory(), true);assert.deepEqual(f.stateSnapshot(), before);
});

test('tab resets read acknowledged authored paint, preserve collection identity and discard private metadata', () => {
  const f = fixture(), token = f.open();
  f.lifecycle.input(token, { kind: 'definition-metadata', field: 'name' }, 'Draft');
  f.lifecycle.command(token, { kind: 'definition-tab', tab: 'style' });
  assert.equal(f.lifecycle.read(token).snapshot.name, '');
  f.lifecycle.input(token, { kind: 'definition-paint', sourceIndex: 0, field: 'color' }, 'FF8800');
  f.lifecycle.command(token, { kind: 'definition-tab', tab: 'variable' });
  assert.equal(f.lifecycle.read(token).snapshot.name, 'Color');
  assert.equal(f.lifecycle.read(token).snapshot.direct.hex, '123456');
  assert.equal(f.count(), 0);
});

test('raw partial/IME drafts block Create; valid input applies without blur and field Enter focuses the dialog', () => {
  const f = fixture(), token = f.open(), control = { kind: 'definition-value', field: 'color' };
  assert.equal(f.lifecycle.input(token, control, '12').valid, false);
  assert.equal(f.lifecycle.read(token).edit.draft, '12');
  assert.equal(f.lifecycle.command(token, { kind: 'definition-submit' }).accepted, false);
  assert.equal(f.count(), 0);
  f.lifecycle.input(token, control, '123456', { composing: true });
  assert.equal(f.lifecycle.fieldKey(token, control, { key: 'Enter' }).handled, false);
  assert.equal(f.lifecycle.command(token, { kind: 'definition-submit' }).accepted, false);
  f.lifecycle.input(token, control, 'ABC');
  f.lifecycle.input(token, { kind: 'definition-value', field: 'opacity' }, '20');
  assert.deepEqual(f.lifecycle.fieldKey(token, control, { key: 'Enter' }).focus, { kind: 'dialog' });
  assert.ok(f.lifecycle.read(token));assert.equal(f.count(), 0);
  assert.equal(f.lifecycle.fieldKey(token, { kind: 'definition-metadata', field: 'name' }, { key: 'Enter' }).accepted, true);
  assert.equal(f.lifecycle.read(token), null);assert.equal(f.count(), 1);
  const resolver = createVariableResolver({ variableCollections: f.definitions().collections, variables: f.definitions().variables });
  assert.equal(f.env.rgbaParts(resolver.resolveColor('local-variable-created')).a, .2);
  assert.equal(f.documents.get('shape').fills[0].opacity, 1);
});

test('native style three-digit validation is not silently upgraded; Shift Enter and stale tokens do not create', () => {
  const f = fixture(), token = f.open();
  f.lifecycle.command(token, { kind: 'definition-tab', tab: 'style' });
  const before = f.lifecycle.read(token).snapshot.rows[0].hex;
  assert.equal(f.lifecycle.input(token, { kind: 'definition-paint', sourceIndex: 0, field: 'color' }, 'ABC').valid, true);
  assert.equal(f.lifecycle.read(token).snapshot.rows[0].hex, before);
  assert.equal(f.lifecycle.fieldKey(token, { kind: 'definition-metadata', field: 'description' }, { key: 'Enter', shiftKey: true }).handled, false);
  f.retire();
  assert.equal(f.lifecycle.command(token, { kind: 'definition-submit' }).accepted, false);
  assert.equal(f.lifecycle.read(token), null);assert.equal(f.count(), 0);
});

test('an acknowledged Add is already visible to synchronous native publication without retiring the creation draft', () => {
  const f = fixture(), token = f.open();
  f.lifecycle.command(token, { kind: 'definition-tab', tab: 'style' });
  let observed = 0;
  f.faults.publish = () => {
    const view = f.lifecycle.read(token);
    assert.ok(view, 'publication cannot see the old captured source after its own write');
    assert.equal(view.snapshot.rows.length, 2);
    assert.equal(f.lifecycle.command(token, { kind: 'definition-submit' }).accepted, false,
      'a synchronous subscriber cannot start a second transaction inside the first');
    observed++;
  };
  assert.equal(f.lifecycle.command(token, { kind: 'definition-add' }).accepted, true);
  assert.equal(observed, 1);assert.equal(f.count(), 1);assert.ok(f.lifecycle.isCurrent(token));
});

test('final creation adds one full history after a prior live Add instead of reusing its cursor', () => {
  const f = fixture(), original = f.stateSnapshot(), token = f.open();
  f.lifecycle.command(token, { kind: 'definition-tab', tab: 'style' });
  assert.equal(f.lifecycle.command(token, { kind: 'definition-add' }).accepted, true);
  const afterAdd = f.stateSnapshot();
  assert.equal(f.lifecycle.command(token, { kind: 'definition-submit' }).accepted, true);
  assert.equal(f.count(), 2);
  const afterCreate = f.stateSnapshot();
  assert.equal(f.env.undoLocalHistory(), true);assert.deepEqual(f.stateSnapshot(), afterAdd);
  assert.equal(f.env.undoLocalHistory(), true);assert.deepEqual(f.stateSnapshot(), original);
  assert.equal(f.env.redoLocalHistory(), true);assert.deepEqual(f.stateSnapshot(), afterAdd);
  assert.equal(f.env.redoLocalHistory(), true);assert.deepEqual(f.stateSnapshot(), afterCreate);
});

test('all-consumer mode resolution uses the real resolver and stores variable alpha once per target', () => {
  const definitions = { collections: [
    { id: 'destination', name: 'Palette', modes: [{ id: 'dest-mode', name: 'Mode 1' }] },
    { id: 'theme', name: 'Palette', defaultModeId: 'light', modes: [{ id: 'light', name: 'Light' }, { id: 'dark', name: 'Dark' }] },
  ], variables: [{ id: 'alias-source', collectionId: 'theme', name: 'Source', resolvedType: 'COLOR',
    values: [{ modeId: 'light', value: { color: 'rgba(10,20,30,0.2)' } }, { modeId: 'dark', value: { color: 'rgba(40,50,60,0.8)' } }] }] };
  const f = fixture({ definitions });
  f.documents.get('shape').variableModes = { theme: 'light' };
  f.state.localObjects[0].variableModes = { theme: 'dark' };
  // Actual local projection omits this fixture-only mode map; the authoritative
  // captured lineage port retrieves it from the captured local source, as the
  // production owner-qualified mode resolver does.
  f.policy.activeModes = (node, snapshot) => snapshot.sources.find(source => ['document', 'local'].includes(source.owner)
    && f.policy.projectSource(source).id === node.id)?.record.variableModes || {};
  const planner = createPaintDefinitionCreatePlan(f.policy), snapshot = f.capture();
  const plan = planner.create(snapshot, { ...f.draft(), collectionId: 'destination', detached: false, aliasVariableId: 'alias-source' },
    { isCurrent: () => f.current(snapshot) });
  assert.ok(plan);
  assert.equal(plan.definition.state.variables.at(-1).collectionId, 'destination', 'same collection names do not change identity');
  assert.equal(plan.documentRecords.get('shape').fills[0].color, 'rgba(10,20,30,0.2)');
  assert.equal(plan.localRecords.get('local').fills[0].color, 'rgba(40,50,60,0.8)');
  assert.equal(plan.localRecords.get('local').fills[0].opacity, 1);
  assert.equal(f.transaction.commit(snapshot, plan).accepted, true);
});

test('same raw document/local ID remains owner-qualified through creation and whole-record installation', () => {
  const f = fixture(), snapshot = f.capture();
  f.state.localObjects[0] = { ...f.state.localObjects[0], id: 'shape' };
  snapshot.sources = snapshot.sources.map(source => source.owner === 'local'
    ? { ...source, id: 'shape', ...f.native.readSource('local', 'shape', snapshot.context) } : source);
  snapshot.targets = snapshot.targets.map(target => target.owner === 'local' ? { ...target, id: 'shape' } : target);
  const plan = f.planner.create(snapshot, f.draft(), { isCurrent: () => f.current(snapshot) });
  assert.ok(plan);
  assert.equal(f.transaction.commit(snapshot, plan).accepted, true);
  assert.equal(f.documents.get('shape').fills[0].colorVariableId, 'local-variable-created');
  assert.equal(f.state.localObjects[0].fills[0].colorVariableId, 'local-variable-created');
  assert.equal(f.state.localObjects[0].kind, 'rectangle');
  assert.equal(f.documents.get('shape').type, 'RECTANGLE');
});

test('history replacement during silent install is never truncated or reported as success', () => {
  const f = fixture(), snapshot = f.capture(), newer = { label: 'foreign history' };
  f.faults.installed = () => f.localHistory.undo.push(newer);
  const plan = f.planner.create(snapshot, f.draft(), { isCurrent: () => f.current(snapshot) });
  assert.equal(f.transaction.commit(snapshot, plan).accepted, false);
  assert.equal(f.localHistory.undo.at(-1), newer);
  assert.equal(f.events.includes('rollback'), false);assert.equal(f.events.includes('publish'), false);
  assert.equal(f.events.includes('persist'), false);assert.equal(f.transaction.interaction(), null);
});

test('owned failed installation uses successor versions during rollback instead of rewinding native epochs', () => {
  const f = fixture(), snapshot = f.capture(), originalVersion = snapshot.sources[0].version;
  f.faults.falseAfterAck = true;
  const plan = f.planner.create(snapshot, f.draft(), { isCurrent: () => f.current(snapshot) });
  assert.equal(f.transaction.commit(snapshot, plan).accepted, false);
  assert.notEqual(f.native.readSource('document', 'shape', snapshot.context).version, originalVersion);
  assert.equal(f.native.readSource('document', 'shape', snapshot.context).record, snapshot.sources[0].record);
  assert.equal(f.count(), 0);
});

test('final Style removal can be followed by Add without reviving a deleted original paint slot', () => {
  const f = fixture(), token = f.open();
  f.lifecycle.command(token, { kind: 'definition-tab', tab: 'style' });
  assert.equal(f.lifecycle.command(token, { kind: 'definition-remove', sourceIndex: 0 }).accepted, true);
  assert.deepEqual(f.documents.get('shape').fills, []);
  assert.deepEqual(f.state.localObjects[0].fills, []);
  assert.equal(f.lifecycle.command(token, { kind: 'definition-submit' }).accepted, false);
  assert.equal(f.lifecycle.command(token, { kind: 'definition-add' }).accepted, true);
  assert.equal(f.lifecycle.command(token, { kind: 'definition-submit' }).accepted, true);
  assert.equal(f.count(), 3);
});

test('exceptions and scope retirement in UI publication release the exact draft without a delayed focus result', () => {
  const f = fixture(), token = f.open();
  f.faults.ui = () => { throw new Error('ui observer'); };
  assert.throws(() => f.lifecycle.input(token, { kind: 'definition-metadata', field: 'name' }, 'next'), /ui observer/);
  assert.equal(f.lifecycle.read(token), null);assert.ok(f.events.includes('release:error'));
  delete f.faults.ui;
  const replacement = f.open();
  f.faults.ui = () => f.retire();
  const result = f.lifecycle.fieldKey(replacement, { kind: 'definition-value', field: 'color' }, { key: 'Enter' });
  assert.equal(result.accepted, false);
  assert.equal(result.focus, undefined);
  assert.equal(f.lifecycle.read(replacement), null);
});

test('creation raw value policy executes against the actual native field callback, including partials and effective alpha', () => {
  for (const [field, value] of [['color', 'ABC'], ['color', '#123456'], ['color', '12'],
    ['opacity', '.'], ['opacity', '20.45%'], ['opacity', '125'], ['opacity', '20+10'], ['opacity', '-2']]) {
    const f = fixture(), token = f.open(), before = f.lifecycle.read(token).snapshot;
    const legacyDraft = { scope: {}, sourceColor: before.direct.color, draftPaint: copy(f.documents.get('shape').fills[0]), detached: false };
    f.state.styleVariableCreateDialog = legacyDraft;
    Object.assign(f.env, { selectionColorScopeIsCurrent: () => true, renderDesignFlyouts() {},
      paintAuxiliaryRecordVersions: new WeakMap(), paintWithoutColorVariableBinding });
    f.env.patchPaintAuxiliaryRecord = installedNative('patchPaintAuxiliaryRecord', f.env);
    f.env.styleVariableCreateFieldIsValid = installedNative('styleVariableCreateFieldIsValid', f.env);
    const callback = installedNative('commitStyleVariableCreateValueField', f.env);
    let invalid;
    const accepted = callback({ isConnected: true, value, dataset: { styleVariableCreateValue: field },
      setAttribute(name, next) { assert.equal(name, 'aria-invalid');invalid = next; } }, { render: false });
    const result = f.lifecycle.input(token, { kind: 'definition-value', field }, value);
    assert.equal(result.valid, accepted, `${field} ${value}`);
    assert.equal(result.valid, invalid === 'false');
    assert.equal(f.lifecycle.read(token).snapshot.direct.color, legacyDraft.sourceColor);
    assert.equal(f.count(), 0, 'neither draft path creates consumer history');
  }
});

test('full style source binding must resolve for every target before any definition or history write', () => {
  const f = fixture(), snapshot = f.capture(), before = f.stateSnapshot();
  const draft = { ...f.draft(), tab: 'style' };
  draft.stylePaints[0].colorVariableId = 'missing-alias';
  assert.equal(f.planner.create(snapshot, draft, { isCurrent: () => f.current(snapshot) }), null);
  assert.deepEqual(f.stateSnapshot(), before);assert.equal(f.count(), 0);
});

test('changed history from a reentrant beforeBegin is captured afterward; preparation never consumes foreign history', () => {
  const f = fixture(), snapshot = f.capture(), prior = { label: 'completed previous gesture' };
  f.faults.before = () => f.localHistory.undo.push(prior);
  const plan = f.planner.create(snapshot, f.draft(), { isCurrent: () => f.current(snapshot) });
  assert.equal(f.transaction.commit(snapshot, plan).accepted, true);
  assert.equal(f.localHistory.undo.length, 2);assert.equal(f.localHistory.undo[0], prior);
});

test('multiple invalid raw drafts remain scalar and available after another field receives input', () => {
  const f = fixture(), token = f.open(), color = { kind: 'definition-value', field: 'color' },
    opacity = { kind: 'definition-value', field: 'opacity' };
  f.lifecycle.input(token, color, '12');
  f.lifecycle.input(token, opacity, '.');
  let view = f.lifecycle.read(token);
  assert.deepEqual(view.edits.map(edit => [edit.control.field, edit.draft, edit.invalid]),
    [['color', '12', true], ['opacity', '.', true]]);
  assert.ok(Object.isFrozen(view.edits));
  f.lifecycle.input(token, opacity, '20');
  f.lifecycle.fieldKey(token, opacity, { key: 'Enter' });
  view = f.lifecycle.read(token);
  assert.deepEqual(view.edits.map(edit => [edit.control.field, edit.draft]), [['color', '12']]);
  assert.deepEqual(f.lifecycle.command(token, { kind: 'definition-submit' }).focus, { kind: 'field', control: color });
  assert.equal(f.count(), 0);
});

const aliasDefinitions = () => ({
  collections: ['destination', 'library'].map(id => ({ id, name: id === 'library' ? 'Brand' : 'Current', defaultModeId: 'wide', modes: [{ id: 'wide', name: 'Wide' }] })),
  variables: [
    { id: 'red', name: 'Palette/Red', collectionId: 'library', resolvedType: 'COLOR', scopes: ['SHAPE_FILL'], sortPosition: 'a',
      valuesByMode: { wide: { type: 'COLOR', color: { r: 1, g: 0, b: 0, a: .4 } } } },
    { id: 'text-only', name: 'Text', collectionId: 'library', resolvedType: 'COLOR', scopes: ['TEXT_FILL'], valuesByMode: { wide: { type: 'COLOR', color: { r: 0, g: 1, b: 0, a: 1 } } } },
    { id: 'own', name: 'Own', collectionId: 'destination', resolvedType: 'COLOR', scopes: ['ALL_SCOPES'], valuesByMode: { wide: { type: 'COLOR', color: { r: 0, g: 0, b: 1, a: 1 } } } },
    { id: 'number', name: 'Number', collectionId: 'library', resolvedType: 'FLOAT', valuesByMode: { wide: { type: 'FLOAT', value: 20 } } },
  ],
});
const operation = (engine, token) => ({ editorToken: token, signal: new AbortController().signal, isCurrent: () => engine.isCurrent(token) });
const openCustom = (f, definitionToken) => {
  assert.equal(f.lifecycle.command(definitionToken, { kind: 'alias-open', tab: 'custom' }).accepted, true);
  const captureToken = f.lifecycle.captureCustom(definitionToken);
  assert.ok(captureToken);
  const token = f.custom.open({ collection: 'styleVariableDraft', index: 0, captureToken });assert.ok(token);
  return { token, operation: operation(f.custom, token), captureToken };
};

test('alias Libraries uses captured native projector eligibility, search, grid and real mode resolver without document writes', () => {
  const f = fixture({ definitions: aliasDefinitions() }), token = f.open(), before = f.stateSnapshot();
  assert.equal(f.lifecycle.command(token, { kind: 'alias-open', tab: 'libraries' }).accepted, true);
  let alias = f.lifecycle.read(token).alias;
  assert.deepEqual(alias.groups.flatMap(group => group.rows.map(row => row.id)), ['red']);
  assert.equal(alias.groups[0].rows[0].color, 'rgba(255, 0, 0, 0.4)');
  assert.equal(f.lifecycle.command(token, { kind: 'alias-select', id: 'text-only' }).accepted, false);
  assert.equal(f.lifecycle.command(token, { kind: 'alias-grid-toggle' }).accepted, true);
  f.lifecycle.input(token, { kind: 'alias-search' }, 'no match');alias = f.lifecycle.read(token).alias;
  assert.equal(alias.groups.length, 0);assert.equal(alias.grid, false);assert.equal(alias.gridRequested, true);
  assert.equal(f.lifecycle.command(token, { kind: 'alias-select', id: 'red' }).accepted, false);
  f.lifecycle.input(token, { kind: 'alias-search' }, 'brand red');
  assert.equal(f.lifecycle.read(token).alias.groups.length, 0, 'search matches the literal native collection/name string');
  f.lifecycle.input(token, { kind: 'alias-search' }, 'Palette/Red');
  const direct = f.lifecycle.read(token).snapshot.direct.color;
  assert.equal(f.lifecycle.command(token, { kind: 'alias-select', id: 'red' }).accepted, true);
  assert.equal(f.lifecycle.read(token).alias, null);assert.equal(f.lifecycle.read(token).snapshot.alias.id, 'red');
  assert.equal(f.lifecycle.read(token).snapshot.direct.color, direct, 'native alias-list route leaves direct draft intact');
  assert.deepEqual(f.stateSnapshot(), before);assert.equal(f.count(), 0);
  assert.equal(f.lifecycle.command(token, { kind: 'definition-submit' }).accepted, true);
  const variable = f.definitions().variables.find(row => row.id === 'local-variable-created');
  assert.equal(variable.values.find(row => row.modeId === 'wide').value.type, 'VARIABLE_ALIAS');assert.equal(variable.values.find(row => row.modeId === 'wide').value.id, 'red');
});

test('alias source menu follows native dismiss-only semantics, detach and stale scope never write consumers', () => {
  const f = fixture({ definitions: aliasDefinitions() }), token = f.open();
  f.lifecycle.command(token, { kind: 'alias-open', tab: 'libraries' });
  f.lifecycle.command(token, { kind: 'alias-source-toggle' });assert.equal(f.lifecycle.read(token).alias.sourceMenuOpen, true);
  assert.equal(f.lifecycle.command(token, { kind: 'alias-source-dismiss', sourceId: 'fake' }).accepted, false);
  assert.equal(f.lifecycle.command(token, { kind: 'alias-source-dismiss', sourceId: 'ios' }).accepted, true);
  assert.equal(f.lifecycle.read(token).alias.sources.find(row => row.selected).value, 'local');
  f.lifecycle.command(token, { kind: 'alias-select', id: 'red' });
  f.lifecycle.command(token, { kind: 'alias-detach' });assert.equal(f.lifecycle.read(token).snapshot.alias.shown, false);
  f.retire();assert.equal(f.lifecycle.command(token, { kind: 'alias-open', tab: 'libraries' }).accepted, false);
  assert.equal(f.count(), 0);
});

test('real Custom values + auxiliary draft policy preserve effective alpha without consumer history; Escape retains draft only', () => {
  const f = fixture(), definition = f.open(), before = f.stateSnapshot(), { token, operation: op, captureToken } = openCustom(f, definition);
  assert.equal(f.custom.open({ collection: 'styleVariableDraft', index: 0, captureToken }), null, 'one-use draft entrance');
  const start = f.custom.begin(token, { kind: 'field', field: 'opacity' }, 'field', op);assert.ok(start);
  assert.deepEqual(f.custom.preview(token, start.token, '37', op), { valid: true, accepted: true });
  assert.equal(f.custom.read(token, f.customUi).color.alpha.value, 37);
  const customSource = f.lifecycle.readCustom(captureToken);
  assert.equal(customSource.paint.opacity, .37);
  assert.equal(f.env.rgbaParts(f.lifecycle.read(definition).snapshot.direct.color).a,
    f.env.rgbaParts(f.env.paintDisplayColor(customSource.paint)).a * .37);
  assert.deepEqual(f.custom.finish(token, start.token, 'escape', op), { status: 'committed', accepted: true });
  assert.deepEqual(f.stateSnapshot(), before);assert.equal(f.count(), 0);
  f.lifecycle.close(definition);assert.equal(f.custom.isCurrent(token), false);assert.deepEqual(f.stateSnapshot(), before);
});

test('Custom lease retires on a different form value, tab, structural edit, style slot or actor; own writes survive', () => {
  for (const action of [ (f, token) => f.lifecycle.input(token, { kind: 'definition-value', field: 'color' }, '123456'),
    (f, token) => f.lifecycle.command(token, { kind: 'definition-tab', tab: 'style' }),
    (f, token) => f.lifecycle.command(token, { kind: 'alias-close' }), (f) => f.retire() ]) {
    const f = fixture(), definition = f.open(), { token, operation: op } = openCustom(f, definition);
    const start = f.custom.begin(token, { kind: 'alpha' }, 'pointer', op);assert.ok(start);
    assert.equal(f.custom.preview(token, start.token, .31, op).accepted, true);
    action(f, definition);
    assert.equal(f.custom.preview(token, start.token, .7, op).accepted, false);
    assert.equal(f.custom.finish(token, start.token, 'pointer-up', op).accepted, false);assert.equal(f.count(), 0);
  }
  const f = fixture(), definition = f.open();f.lifecycle.command(definition, { kind: 'definition-tab', tab: 'style' });
  f.lifecycle.command(definition, { kind: 'definition-add' });
  f.lifecycle.command(definition, { kind: 'definition-paint-open', sourceIndex: 0 });
  const ticket = f.lifecycle.captureCustom(definition), token = f.custom.open({ collection: 'styleVariableDraft', index: 0, captureToken: ticket });
  assert.ok(token);f.lifecycle.command(definition, { kind: 'definition-paint-open', sourceIndex: 1 });
  assert.equal(f.custom.isCurrent(token), false);assert.equal(f.count(), 1);
});

test('Custom-to-Libraries intentionally retires only draft picker and leaves definition current', () => {
  const f = fixture(), definition = f.open(), { token, operation: op } = openCustom(f, definition);
  assert.equal(f.custom.execute(token, { kind: 'select-tab', tab: 'libraries' }, op), true);
  assert.equal(f.custom.isCurrent(token), false);assert.equal(f.lifecycle.isCurrent(definition), true);
  assert.equal(f.lifecycle.read(definition).alias.kind, 'libraries');assert.equal(f.count(), 0);
});

test('Custom async request rejects late success after another accepted draft edit or definition retirement', async () => {
  for (const retire of [false, true]) {
    const f = fixture(), definition = f.open(), { token, operation: op } = openCustom(f, definition);let resolve;
    f.faults.request = () => new Promise(done => { resolve = done; });
    const request = f.custom.request(token, { kind: 'eyedropper' }, op);
    if (retire) f.lifecycle.close(definition);
    else { const start = f.custom.begin(token, { kind: 'alpha' }, 'pointer', op);f.custom.preview(token, start.token, .2, op);f.custom.finish(token, start.token, 'pointer-up', op); }
    resolve({ valid: true, nextPaint: { type: 'SOLID', color: '#FF0000', opacity: 1 } });
    assert.equal(await request, false);assert.equal(f.count(), 0);
    if (!retire) assert.equal(f.custom.read(token, f.customUi).color.alpha.value, 20);
  }
});

test('alias list selection preserves the actual native callback draft footprint', () => {
  const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
  const begin = source.indexOf('      const styleVariableAliasOption =');
  // Locate the whole callback through its following delegated control, not a
  // reimplementation of the native alias policy.
  assert.ok(begin >= 0);
  const tail = source.indexOf('      const styleVariableAliasLibraryToggle', begin + 60);
  assert.ok(tail > begin);
  const body = source.slice(begin, tail);
  const f = fixture({ definitions: aliasDefinitions() }), token = f.open();
  f.lifecycle.command(token, { kind: 'alias-open', tab: 'libraries' });
  const before = f.lifecycle.read(token).snapshot;
  const draft = { sourceColor: before.direct.color, aliasVariableId: '', detached: true, aliasPickerOpen: true, aliasLibraryMenuOpen: true };
  const env = { state: { styleVariableCreateDialog: draft }, patchPaintAuxiliaryRecord: (record, fields) => Object.assign(record, fields),
    renderDesignFlyouts() {} };
  Function('env', 'event', `with(env){${body}}`)(env, { target: { closest: selector => selector.includes('alias-option')
    ? { dataset: { styleVariableCreateAliasOption: 'red' } } : null } });
  assert.equal(f.lifecycle.command(token, { kind: 'alias-select', id: 'red' }).accepted, true);
  const after = f.lifecycle.read(token);
  assert.equal(after.snapshot.alias.id, draft.aliasVariableId);assert.equal(after.snapshot.alias.shown, !draft.detached);
  assert.equal(after.snapshot.direct.color, draft.sourceColor);assert.equal(after.alias, null);
});

test('Custom accepted color edits enter final full creation history exactly once and Undo restores every consumer', () => {
  const f = fixture(), before = f.stateSnapshot(), definition = f.open(), { token, operation: op } = openCustom(f, definition);
  const start = f.custom.begin(token, { kind: 'field', field: 'hex' }, 'field', op);assert.ok(start);
  assert.equal(f.custom.preview(token, start.token, 'E03467', op).accepted, true);
  assert.equal(f.custom.finish(token, start.token, 'enter', op).accepted, true);
  assert.equal(f.count(), 0);
  assert.equal(f.lifecycle.command(definition, { kind: 'definition-submit' }).accepted, true);
  assert.equal(f.count(), 1);assert.equal(f.custom.isCurrent(token), false);
  f.env.undoLocalHistory();assert.deepEqual(f.stateSnapshot(), before);
});

test('Custom nested gradient stop uses the same explicit draft lease and preserves the other stop', () => {
  const f = fixture();
  f.documents.get('shape').fills = [f.env.defaultPaintForType('GRADIENT_LINEAR')];
  const definition = f.open();f.lifecycle.command(definition, { kind: 'definition-tab', tab: 'style' });
  f.lifecycle.command(definition, { kind: 'definition-paint-open', sourceIndex: 0 });
  const captureToken = f.lifecycle.captureCustom(definition), token = f.custom.open({ collection: 'styleVariableDraft', index: 0, captureToken });
  const op = operation(f.custom, token), original = f.lifecycle.readCustom(captureToken).paint;
  assert.ok(f.custom.readNested(token, f.customUi, 1));assert.equal(f.custom.readNested(token, f.customUi, 8), null);
  const start = f.custom.begin(token, { kind: 'field', field: 'hex', gradientStopIndex: 1 }, 'field', op);assert.ok(start);
  assert.equal(f.custom.preview(token, start.token, 'ABCDEF', op).accepted, true);
  assert.equal(f.custom.finish(token, start.token, 'blur', op).accepted, true);
  const result = f.lifecycle.readCustom(captureToken).paint;
  assert.deepEqual(f.env.gradientStopsForPaint(result)[0], f.env.gradientStopsForPaint(original)[0]);
  assert.equal(f.env.colorHexToken(f.env.gradientStopsForPaint(result)[1].color), 'ABCDEF');
  assert.equal(f.count(), 0);
});

test('Custom asynchronous successful sample installs only private draft and false publication cannot claim acceptance', async () => {
  const f = fixture(), definition = f.open(), { token, operation: op } = openCustom(f, definition);
  f.faults.request = async () => ({ valid: true, nextPaint: { type: 'SOLID', color: '#AB1245', opacity: .6 } });
  assert.equal(await f.custom.request(token, { kind: 'eyedropper' }, op), true);
  assert.equal(f.custom.read(token, f.customUi).color.hex, 'AB1245');assert.equal(f.count(), 0);
  const start = f.custom.begin(token, { kind: 'alpha' }, 'pointer', op);assert.ok(start);
  f.faults.ui = () => { throw new Error('observer failure'); };
  assert.equal(f.custom.preview(token, start.token, .8, op).accepted, false);
  assert.equal(f.custom.isCurrent(token), false);assert.equal(f.count(), 0);
});
