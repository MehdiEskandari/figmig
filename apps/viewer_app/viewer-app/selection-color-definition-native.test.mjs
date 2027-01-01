/** Actual native Selection Colors definition regressions.
 * Canonical local ingress owns full Undo/Redo. Raw-local lower-level installation
 * and preview/cancel are separate exact-record contracts; full raw Undo is a
 * documented native normalization limitation (preserved run-2 failure artifacts).
 * Runs actual palette definition planner, current record adapter, typed store,
 * native record installation/publication/history and native Undo/Redo.
 * Catalog, section ingress, camera/UI/realtime transport/storage are fixture ports.
 * Raw history qualification evidence stays under trash/editor-selection-colors-react-migration/audit-contracts-20261011.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { createRecordPaintTestHarness } from './paint-editor-record-test-support.mjs';
import { installedNative } from './inspector-appearance-native-test-support.mjs';
import { createRecordPaintEditorAdapter } from './paint-editor-record-adapter.js';
import { createInspectorPaintTargets } from './inspector-paint-targets.js';
import { createSelectionColorDefinitionPlan, selectionColorVariableAllowed, selectionColorStyleAllowed }
  from './selection-color-definition-plan.js';
import { colorStylePreviewBackground } from './color-style-editor.js';
import { paintColorVariableId, paintWithoutColorVariableBinding }
  from '../data/paint-variable-bindings.js';
import { nodeWithDetachedPaintStyle } from './paint-style-binding-utils.js';

const copy = value => structuredClone(value);
const target = Object.freeze({ collection: 'selectionColors', index: 0, key: ' palette exact [cohort] \n' });
const kindCommands = new Set(['library-selection', 'detach-variable', 'detach-style']);
const solid = (color, extra = {}) => ({ type: 'SOLID', color, opacity: .6, visible: true,
  blendMode: 'NORMAL', boundVariables: { opacity: { id: 'independent-opacity' } },
  privatePaint: { keep: true }, ...extra });
const gradient = (extra = {}) => ({ type: 'GRADIENT_LINEAR', opacity: .45, visible: true, blendMode: 'MULTIPLY',
  gradientTransform: { m00: .75, m01: .25, m02: -.125, m10: -.5, m11: 1.25, m12: .25 },
  gradientStops: [{ position: 0, color: '#112233' }, { position: 1, color: '#778899' }],
  privateGradient: { keep: true }, ...extra });
const nodeRecords = value => [...value.documents.filter(record => record.id === 'shape'), ...value.locals];
const collections = ['fills', 'strokes'];
const resolvedColor = owner => owner === 'document' ? 'rgba(20, 60, 30, 0.5)' : 'rgba(175, 240, 208, 1)';
const styleFields = collection => collection === 'strokes'
  ? ['strokeStyleRef', 'strokeStyleName'] : ['fillStyleRef', 'fillStyleName'];

function harness({ styled = false, bound = false, equalEffectiveAlpha = false, gradientTarget = false, rawLocal = false, fault = null } = {}) {
  let adapterNative, entry, paletteScope, section, sectionCurrent = true;
  let sectionReads = 0;
  const stats = { plans: 0, installs: 0, unchanged: 0, definitions: 0 };
  const catalog = { styles: [], variables: [], collections: [] };
  const h = createRecordPaintTestHarness({ mixed: true, rawLocal,
    engineFactory({ native, engine, environment, scope }) {
      const { env, state, documents } = environment;
      const doc = documents.get('shape'), local = state.localObjects[0];
      // Explicit setup before any entrance/gesture: create same-ID separate owners.
      // The shared support's default section reader is hard-coded to local:local,
      // so override only that fixture ingress and keep actual native record reads.
      local.id = 'shape';state.selectedLayerTreeIds = ['document:shape', 'local:shape'];
      const collection = { id: 'theme', name: 'QA / Theme', defaultModeId: 'light',
        modes: [{ id: 'light', name: 'Day' }, { id: 'dark', name: 'Night' }] };
      const variable = { id: 'tint', name: 'QA / Tint', collectionId: collection.id, resolvedType: 'COLOR',
        scopes: ['ALL_SCOPES'], values: [
          { modeId: 'light', value: { color: resolvedColor('local') } },
          { modeId: 'dark', value: { color: resolvedColor('document') } },
        ], privateVariable: { keep: true } };
      const broken = { ...copy(variable), id: 'broken', name: 'QA / Broken', values: [
        { modeId: 'dark', value: { color: '#102030' } },
        { modeId: 'light', value: { aliasId: 'missing-in-local-mode' } },
      ] };
      const style = { id: 'stack', name: 'QA / Bound stack', type: 'STYLE', styleType: 'FILL',
        fills: [solid('#224466', { colorVariableId: variable.id, privateStylePaint: { member: 0 } }),
          solid('#6688AA', { opacity: .25, privateStylePaint: { member: 1 } })],
        privateStyle: { keep: true } };
      catalog.collections.push(collection);catalog.variables.push(variable, broken);catalog.styles.push(style);
      env.paintAuxiliaryRecordVersions = new WeakMap();
      Object.assign(env, { colorStylePreviewBackground, paintWithoutColorVariableBinding, nodeWithDetachedPaintStyle });
      for (const name of ['clonePaintList', 'styleRefLookupKey', 'styleRefForNode', 'styleRefMatchesNode',
        'paintStylePatch', 'variableResolvedType', 'paintAuxiliaryRecordVersion',
        'pageBackgroundSyntheticPaint', 'currentPageStoredBackgroundColor', 'normalizeCanvasPageBackgroundColor',
        'selectionColorStackPreview', 'localObjectFromInspectorPaintDraft']) env[name] = installedNative(name, env);
      for (const [owner, record] of [['document', doc], ['local', local]]) {
        record.variableModeBySet = [{ setId: collection.id, modeId: owner === 'document' ? 'dark' : 'light' }];
        record.fills = [solid(bound ? resolvedColor(owner) : '#010203', {
          ...(bound ? { colorVariableId: variable.id } : {}), privatePaint: { owner, collection: 'fills' },
        }), gradient({ privateGradient: { owner, untouched: true } })];
        record.strokes = [solid(bound ? resolvedColor(owner) : '#010203', {
          opacity: .37, ...(bound ? { colorVariableId: variable.id } : {}),
          privatePaint: { owner, collection: 'strokes' },
        }), solid('#FAEEDD', { privateSibling: { owner, collection: 'strokes' } })];
        if (styled) for (const paintCollection of collections) {
          record[paintCollection] = copy(style.fills);
          const [ref, name] = styleFields(paintCollection);
          record[ref] = { nodeId: style.id, assetId: style.id };record[name] = style.name;
        }
      }
      if (equalEffectiveAlpha) for (const [owner, record] of [['document', doc], ['local', local]]) {
        for (const collection of collections) record[collection][0].opacity = owner === 'document' ? .4 : .2;
      }
      if (gradientTarget) doc.fills[0] = gradient({ privateGradient: { target: true } });
      // Keep the canonical baseline from createInstalledAppearanceHarness.
      // rawLocal=true is an explicit lower-level fixture port for sparse records;
      // it is never used to claim exact full native Undo/Redo.
      documents.set('unrelated-root', { id: 'unrelated-root', pageId: scope.pageId, type: 'FRAME',
        x: 500, y: 600, width: 44, height: 33, fills: [solid('#FFFFFF')], privateRoot: { unchanged: true } });
      env.nodes = [...documents.values()];
      env.selectedInspectorSelectionModel = () => {
        const entries = ['document', 'local'].map(owner => {
          const record = owner === 'document' ? documents.get('shape') : state.localObjects.find(value => value.id === 'shape');
          return { owner, sourceId: record.id, pageId: record.pageId, key: `${owner}:${record.id}`, record,
            inspectorNode: owner === 'local' ? env.inspectorNodeForLocalObject(record) : record,
            locked: record.locked === true, layerVirtual: false };
        });
        return { entries, rootEntries: entries, primary: entries[0], isMulti: true };
      };
      function refreshSection() {
        section = env.selectedInspectorSelectionModel();
        const styleId = section.primary.record.fillStyleRef?.nodeId || '';
        entry = { key: target.key, styleId, usages: section.entries.flatMap(value => collections.map(paintCollection => ({
          owner: value.owner, nodeId: value.sourceId, collection: paintCollection, paintIndex: 0, virtual: false,
          key: JSON.stringify([value.owner, value.sourceId, paintCollection, 0]),
        }))) };
        paletteScope = { entry, usages: entry.usages, selection: section };
      }
      refreshSection();
      adapterNative = { ...native, ...env, ...native,
        collections: ['selectionColors'], getContext: () => scope, readUi: engine.readUi,
        getState: () => state, selectedInspectorSelectionModel: () => assert.fail('Picker rediscovered selection'),
        captureSelection() { sectionReads++;refreshSection();return { selection: section, isCurrent: () => sectionCurrent }; },
        readTarget: env.readInspectorPositionTarget, readRecord: env.readInspectorPositionTarget,
        readPage: id => env.pageById.get(id),
        readPageRecord(id) { const record = env.pageById.get(id);return record && { record, version: env.paintAuxiliaryRecordVersion(record) }; },
        readCollection(id) { const record = catalog.collections.find(value => value.id === id);return record && { record, version: env.paintAuxiliaryRecordVersion(record) }; },
        readCatalog: () => catalog, parentTarget: () => null,
        resolveStyleNode: ref => catalog.styles.find(style => env.styleRefMatchesNode(ref, style)) || null,
        readStyle: id => catalog.styles.find(value => value.id === id) || null,
        readVariable: id => catalog.variables.find(value => value.id === id) || null,
        readAuxiliaryVersion: (_owner, _id, record) => env.paintAuxiliaryRecordVersion(record),
        capturePrimary: () => assert.fail('Palette must capture concrete first usage'),
        cloneRecord: (_owner, record) => copy(record), normalizedDrawToolName: () => 'pen', pencilToolId: 'design-pencil',
        selectionColorEntry: key => key === entry.key ? entry : null,
        selectionColorScopeForEntry: value => value === entry ? paletteScope : null,
        selectionColorScopeIsCurrent: value => value === paletteScope && sectionCurrent,
        allowMissingSlot: () => false, missingPaint: () => env.defaultPaintForType('SOLID', null),
        pageBackgroundSyntheticPaint: env.pageBackgroundSyntheticPaint,
        canEdit: (source, _command, context) => context.editable && !source.record.locked,
        initialUi: () => ({ tab: bound || styled ? 'libraries' : 'custom', model: 'hex', activeGradientStop: 0, gradientStopColorOpen: null }),
        presentation(resources) { return { ...env, variableById: resources.variableById,
          variableResolver: resources.variableResolver, activeVariableModesForNode: () => resources.activeModes,
          localStyleNodes: () => resources.localStyleRecords, providerFillStyles: resources.providerFillStyles,
          providerFillStyleById: resources.providerFillStyleById,
          selectionColorVariableIsCompatible: variable => selectionColorVariableAllowed(resources, variable, adapterNative),
        }; },
        libraryVariableAllowed: (resources, row) => selectionColorVariableAllowed(resources, resources.variableById.get(row.id), adapterNative),
        libraryStyleAllowed: (resources, row) => selectionColorStyleAllowed(resources, resources.styleById.get(row.id)),
        commandAllowed: (snapshot, intent) => snapshot.context.editable && kindCommands.has(intent.command),
        createCommands({ planRecords, install, projectInput }) {
          const readers = createInspectorPaintTargets({ ...adapterNative, dependencies: () => null });
          let prepared = null;
          const planDefinition = createSelectionColorDefinitionPlan({ ...adapterNative, ...readers,
            projectLocal: env.inspectorNodeForLocalObject,
            localObjectFromInspectorDraft: (record, draft) => env.localObjectFromInspectorPaintDraft(record, draft),
            paintStylePatch: env.paintStylePatch, styleRefMatchesNode: env.styleRefMatchesNode,
            clonePaint: env.clonePaint, readPaintCollection: env.readPaintCollection,
            variableResolvedType: env.variableResolvedType, defaultPaintForType: env.defaultPaintForType,
            planRecords, prepared: () => prepared,
          });
          const execute = (snapshot, descriptor, command, protocol) => {
            stats.definitions++;
            prepared = projectInput(snapshot, descriptor, { isCurrent: protocol.isCurrent });
            try {
              const targets = [...new Map(snapshot.slots.map(({ owner, id }) => [JSON.stringify([owner, id]), { owner, id }])).values()];
              stats.plans++;
              const plan = planDefinition(snapshot, command, { isCurrent: protocol.isCurrent, targets });
              if (!plan) return false;
              let accepted;
              if (plan.changed) { stats.installs++;accepted = install(snapshot, plan, protocol, { kind: 'command', command }); }
              else { stats.unchanged++;accepted = protocol.acceptUnchanged(); }
              const closed = command.kind === 'detach-style' || command.kind === 'library-selection' && command.entryType === 'style';
              return accepted && closed ? { accepted: true, closed: true } : accepted;
            } finally { prepared = null; }
          };
          return Object.fromEntries([...kindCommands].map(kind => [kind, execute]));
        },
      };
      fault?.({ env, state, documents, scope, catalog, native: adapterNative, variable, broken, style });
      return createRecordPaintEditorAdapter(adapterNative);
    },
  });
  return { ...h, catalog, stats, adapterNative, sectionReads: () => sectionReads,
    retireSection: () => { sectionCurrent = false;h.scope.editorEpoch++; },
    openCaptured() {
      const captureToken = h.engine.captureEntrance(target, { isCurrent: () => sectionCurrent });
      return !!captureToken && h.ui().open({ ...target, captureToken });
    },
  };
}

function sameRecords(h, wanted, phase) {
  assert.deepEqual(h.records(), wanted, phase);
}
function roundTrip(h, before, after) {
  h.ui().close();
  assert.equal(h.env.undoLocalHistory(), true);sameRecords(h, before, 'Undo');
  assert.equal(h.env.redoLocalHistory(), true);sameRecords(h, after, 'Redo');
  assert.deepEqual(h.calls.reports, []);
}
const bind = Object.freeze({ kind: 'library-selection', entryType: 'variable', id: 'tint' });
const applyStyle = Object.freeze({ kind: 'library-selection', entryType: 'style', id: 'stack' });

// Every expected record starts from a complete saved snapshot; expectations use
// explicit semantic patches, not the planner under test or a legacy UI callback.
test('mixed palette Variable bind resolves each mode, converts only scoped gradient, preserves complete canonical records and reapply history', () => {
  const h = harness({ gradientTarget: true }), before = h.records(), wanted = copy(before);
  for (const [owner, record] of [['document', wanted.documents.find(value => value.id === 'shape')], ['local', wanted.locals[0]]]) {
    for (const collection of collections) {
      let paint = record[collection][0];
      if (collection === 'fills' && owner === 'document') paint = { type: 'SOLID', visible: paint.visible,
        opacity: paint.opacity, blendMode: paint.blendMode, color: resolvedColor(owner) };
      else paint = { ...paint, color: resolvedColor(owner) };
      record[collection][0] = { ...paint, colorVariableId: 'tint' };
    }
  }
  assert.equal(h.openCaptured(), true, h.calls.reports.map(String).join('\n'));const token = h.ui().editorToken;
  assert.equal(h.ui().execute(bind), true);assert.equal(h.ui().editorToken, token);
  assert.deepEqual(h.records(), wanted);assert.equal(h.count(), 1);assert.equal(h.stats.installs, 1);
  const reads = h.sectionReads();assert.equal(h.ui().execute(bind), true);
  assert.equal(h.stats.installs, 1);assert.equal(h.count(), 1);assert.equal(h.sectionReads(), reads);
  assert.deepEqual(h.records(), wanted);roundTrip(h, before, wanted);
});

test('mixed palette Variable detach materializes each captured mode and preserves picker, alpha, independent bindings and one complete history', () => {
  const h = harness({ bound: true }), before = h.records(), wanted = copy(before);
  for (const [owner, record] of [['document', wanted.documents.find(value => value.id === 'shape')], ['local', wanted.locals[0]]]) {
    for (const collection of collections) {
      const paint = { ...record[collection][0], color: resolvedColor(owner) };delete paint.colorVariableId;
      record[collection][0] = paint;
    }
  }
  assert.equal(h.openCaptured(), true, h.calls.reports.map(String).join('\n'));const token = h.ui().editorToken;
  assert.equal(h.ui().snapshot.tab, 'libraries');
  assert.equal(h.ui().execute({ kind: 'detach-variable' }), true);
  assert.equal(h.ui().editorToken, token);assert.equal(h.ui().ui.tab, 'libraries');
  assert.deepEqual(h.records(), wanted);assert.equal(h.count(), 1);assert.equal(h.stats.installs, 1);
  for (const record of nodeRecords(h.records())) for (const collection of collections) assert.equal(paintColorVariableId(record[collection][0]), '');
  roundTrip(h, before, wanted);
});

test('mixed palette Style apply replaces every complete Fill/Stroke stack, closes only after native acceptance and reapply allocates no history', () => {
  const h = harness(), before = h.records(), wanted = copy(before), style = h.catalog.styles[0];
  for (const record of nodeRecords(wanted)) for (const collection of collections) {
    record[collection] = copy(style.fills);const [ref, name] = styleFields(collection);
    record[ref] = { nodeId: style.id, assetId: style.id };record[name] = style.name;
  }
  assert.equal(h.openCaptured(), true, h.calls.reports.map(String).join('\n'));
  assert.equal(h.ui().execute(applyStyle), true);assert.equal(h.ui().editorToken, null);
  assert.deepEqual(h.records(), wanted);assert.equal(h.count(), 1);assert.equal(h.stats.installs, 1);
  assert.equal(h.calls.persist.length, 1);
  assert.equal(h.openCaptured(), true);assert.equal(h.ui().execute(applyStyle), true);
  assert.equal(h.ui().editorToken, null);assert.equal(h.count(), 1);assert.equal(h.stats.installs, 1);
  assert.deepEqual(h.records(), wanted);roundTrip(h, before, wanted);
});

test('mixed palette Style detach preserves complete stacks and COLOR aliases, detaches only style ownership and closes after one native history', () => {
  const h = harness({ styled: true }), before = h.records(), wanted = copy(before);
  for (const record of nodeRecords(wanted)) for (const collection of collections) {
    const [ref, name] = styleFields(collection);record[ref] = null;record[name] = '';
  }
  assert.equal(h.openCaptured(), true, h.calls.reports.map(String).join('\n'));
  assert.equal(h.ui().execute({ kind: 'detach-style' }), true);assert.equal(h.ui().editorToken, null);
  assert.deepEqual(h.records(), wanted);assert.equal(h.count(), 1);assert.equal(h.stats.installs, 1);
  for (const record of nodeRecords(h.records())) for (const collection of collections) {
    assert.equal(record[collection].length, 2);assert.equal(record[collection][0].colorVariableId, 'tint');
  }
  roundTrip(h, before, wanted);
});

for (const [name, command, options] of [
  ['unresolved second-consumer alias', { ...bind, id: 'broken' }, {}],
  ['incompatible Stroke consumer scope', bind, { fault({ variable }) { variable.scopes = ['ALL_FILLS']; } }],
  ['preview-only provider Style', applyStyle, { fault({ style }) { style.catalogOnly = true;style.applicationStatus = 'preview-only'; } }],
  ['deleted Style', applyStyle, { fault({ style }) { style.isSoftDeleted = true; } }],
  ['non-Fill Style', applyStyle, { fault({ style }) { style.styleType = 'TEXT'; } }],
  ['empty Style stack', applyStyle, { fault({ style }) { style.fills = []; } }],
  ['unresolved Style alias in second consumer', applyStyle, { fault({ style }) { style.fills[0].colorVariableId = 'broken'; } }],
]) test(`palette definition ${name} fails the whole batch before installation or native history`, () => {
  const h = harness(options), before = h.records(), undo = copy(h.localHistory.undo), redo = copy(h.localHistory.redo);
  assert.equal(h.openCaptured(), true, h.calls.reports.map(String).join('\n'));
  assert.equal(h.ui().execute(command), false);
  assert.equal(h.stats.plans, 1, 'The actual palette definition planner must reject this command, not a fake endpoint');
  assert.equal(h.stats.installs, 0);assert.equal(h.calls.begin.length, 0);assert.equal(h.calls.persist.length, 0);
  assert.deepEqual(h.records(), before);assert.deepEqual(h.localHistory.undo, undo);assert.deepEqual(h.localHistory.redo, redo);
});

for (const [name, retire] of [
  ['canonical document successor', h => h.documents.set('shape', { ...h.documents.get('shape'), privateSuccessor: { foreign: true } })],
  ['backing slot replacement', h => { h.documents.get('shape').fills[0] = { ...h.documents.get('shape').fills[0], privateSlot: { foreign: true } }; }],
  ['catalog definition successor', h => { h.catalog.variables[0] = { ...h.catalog.variables[0], privateSuccessor: { foreign: true } }; }],
  ['readonly permission', h => { h.scope.editable = false;h.scope.permissionEpoch++; }],
  ['section retirement', h => h.retireSection()],
]) test(`palette command after ${name} cannot install or publish old captured records`, () => {
  const h = harness();assert.equal(h.openCaptured(), true, h.calls.reports.map(String).join('\n'));
  retire(h);const current = h.records(), cursor = { undo: copy(h.localHistory.undo), redo: copy(h.localHistory.redo) };
  assert.equal(h.ui().execute(bind), false);
  assert.deepEqual(h.records(), current);assert.equal(h.stats.installs, 0);assert.equal(h.calls.persist.length, 0);
  assert.deepEqual({ undo: h.localHistory.undo, redo: h.localHistory.redo }, cursor);
});

test('bound palette Custom no-op retains authored alpha and alias, Blend retains binding, alpha edit detaches only color with actual history', () => {
  const h = harness({ bound: true, equalEffectiveAlpha: true }), before = h.records();assert.equal(h.openCaptured(), true, h.calls.reports.map(String).join('\n'));
  assert.equal(h.ui().selectTab('custom'), true);
  const displayed = String(h.ui().snapshot.color.alpha.value);
  assert.equal(h.ui().begin({ kind: 'field', field: 'opacity' }), true);assert.equal(h.ui().setDraft(displayed), true);
  assert.equal(h.ui().finish('enter').accepted, true);assert.deepEqual(h.records(), before);assert.equal(h.count(), 0);
  const multiplied = copy(before);
  for (const record of nodeRecords(multiplied)) for (const collection of collections) {
    record[collection][0].blendMode = 'MULTIPLY';
  }
  assert.equal(h.ui().execute({ kind: 'blend', value: 'MULTIPLY' }), true);assert.deepEqual(h.records(), multiplied);assert.equal(h.count(), 1);
  const changed = copy(multiplied);
  for (const record of nodeRecords(changed)) for (const collection of collections) {
    const paint = record[collection][0], { r, g, b } = h.env.rgbaParts(paint.color);
    paint.color = `rgba(${r}, ${g}, ${b}, 1)`;paint.opacity = .4;delete paint.colorVariableId;
    // The independent opacity binding remains unchanged.
  }
  assert.equal(h.ui().begin({ kind: 'field', field: 'opacity' }), true);assert.equal(h.ui().setDraft('40'), true);
  assert.equal(h.ui().finish('enter').accepted, true);assert.deepEqual(h.records(), changed);assert.equal(h.count(), 2);
  h.ui().close();assert.equal(h.env.undoLocalHistory(), true);sameRecords(h, multiplied, 'Alpha Undo');
  assert.equal(h.env.undoLocalHistory(), true);assert.deepEqual(h.records(), before);
  assert.equal(h.env.redoLocalHistory(), true);assert.deepEqual(h.records(), multiplied);
  assert.equal(h.env.redoLocalHistory(), true);assert.deepEqual(h.records(), changed);assert.deepEqual(h.calls.reports, []);
});


test('raw-local palette definition installation preserves absent unrelated fields and complete metadata', () => {
  const h = harness({ rawLocal: true }), before = h.records(), wanted = copy(before);
  assert.equal(Object.hasOwn(before.locals[0], 'opacity'), false);
  assert.equal(Object.hasOwn(before.locals[0], 'cornerRadius'), false);
  for (const [owner, record] of [['document', wanted.documents.find(value => value.id === 'shape')], ['local', wanted.locals[0]]]) {
    for (const collection of collections) record[collection][0] = {
      ...record[collection][0], color: resolvedColor(owner), colorVariableId: 'tint',
    };
  }
  assert.equal(h.openCaptured(), true, h.calls.reports.map(String).join('\n'));
  assert.equal(h.ui().execute(bind), true);assert.deepEqual(h.records(), wanted);
  assert.equal(h.stats.plans, 1);assert.equal(h.stats.installs, 1);assert.equal(h.count(), 1);
  assert.equal(h.calls.persist.length, 1);assert.deepEqual(h.calls.reports, []);h.ui().close();
  // Full Undo deliberately remains in preserved strict run-2 failure evidence.
});

test('raw-local mixed palette preview/cancel preserves absent fields, complete sibling metadata and exact history cursor', () => {
  const h = harness({ rawLocal: true }), before = h.records(), wanted = copy(before);
  assert.equal(Object.hasOwn(before.locals[0], 'opacity'), false);
  assert.equal(Object.hasOwn(before.locals[0], 'cornerRadius'), false);
  for (const record of nodeRecords(wanted)) for (const collection of collections) {
    record[collection][0] = { ...record[collection][0], color: 'rgba(1, 2, 3, 1)', opacity: .2 };
  }
  const undo = { prior: { retained: true } }, redo = { future: { retained: true } };
  h.localHistory.undo.push(undo);h.localHistory.redo.push(redo);
  assert.equal(h.openCaptured(), true, h.calls.reports.map(String).join('\n'));
  assert.equal(h.ui().begin({ kind: 'alpha' }, 4), true);
  assert.equal(h.ui().previewPointer(4, .2), true);assert.deepEqual(h.records(), wanted);
  assert.equal(h.count(), 2);assert.deepEqual(h.localHistory.redo, []);
  assert.deepEqual(h.ui().finish('pointer-cancel', 4), { status: 'cancelled', accepted: true });
  assert.deepEqual(h.records(), before);
  assert.deepEqual(h.localHistory.undo, [undo]);assert.deepEqual(h.localHistory.redo, [redo]);
  assert.equal(h.calls.terminal[0].phase, 'cancel');assert.equal(h.calls.persist.length, 1);
  assert.equal(h.observed.publications.length, 2);assert.deepEqual(h.calls.reports, []);h.ui().close();
});
