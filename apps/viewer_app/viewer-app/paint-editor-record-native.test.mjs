import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createRecordPaintTestHarness } from './paint-editor-record-test-support.mjs';
import { createRecordPaintEditorAdapter } from './paint-editor-record-adapter.js';
import { installedNative, installedRegistration } from './inspector-appearance-native-test-support.mjs';
import { build } from 'esbuild';
import { createInspectorFillReactAdapter } from './inspector-fill-react-adapter.js';
import { createInspectorFillPresentation } from './inspector-fill-presentation.js';
import { createInspectorFillRowValues } from './inspector-fill-values.js';
import { createInspectorPaintTargets } from './inspector-paint-targets.js';
import { createInspectorPaintDependencies } from './inspector-paint-dependencies.js';
import { createInspectorPaintRecordPlan } from './inspector-paint-record-plan.js';
import { createInspectorPaintDefinitionPlan, createInspectorPaintProviderDefinitionCommand } from './inspector-paint-definition-plan.js';
import { createInspectorPaintDefinitionNavigation } from './inspector-paint-definition-navigation.js';
import { createPaintEditorValues } from './paint-editor-values.js';
import { createPaintEditorPresentation } from './paint-editor-presentation.js';
import { createPaintEditorRecordResources, createPaintEditorMediaInstaller } from './paint-editor-record-resources.js';
import { createPaintEditorRecordActions } from './paint-editor-record-actions.js';
import { createInspectorPaintPlacement } from './inspector-paint-placement.js';
import { createInspectorPaintContrast } from './inspector-paint-contrast.js';
import { createPaintDefinitionCreateOwner } from './paint-definition-create-owner.js';
import { createPaintDefinitionCreateTransaction } from './paint-definition-create-transaction.js';
import { colorStylePreviewBackground } from './color-style-editor.js';
import { buildVariableManagerRows } from './variable-manager-model.js';
import { FIGMA_CANVAS_COLOR, FIGMA_LEGACY_PAGE_BACKGROUND } from './palette-data.js';
import { documentRecordsEquivalent } from '../core/document-records.js';
import { inspectorNumericArrowAdjustment } from './numeric-input-step-utils.js';
import { parseInspectorNumericExpression } from './inspector-numeric-expression.js';
import { paintColorVariableId, paintWithoutColorVariableBinding } from '../data/paint-variable-bindings.js';
import { createInspectorStrokePenPaintPorts } from './inspector-stroke-pen-paint-ports.js';

const fillBundle = await build({ entryPoints: [new URL('../src/features/inspector-fill/store.ts', import.meta.url).pathname],
  bundle: true, write: false, platform: 'node', format: 'esm' });
const { createInspectorFillStore } = await import(`data:text/javascript;base64,${Buffer.from(fillBundle.outputFiles[0].contents).toString('base64')}`);

const target = { collection: 'fills', index: 0 };
const hex = { kind: 'field', field: 'hex' };

function harness(options = {}) {
  let ports, scope, section, nativeEnv;
  const entranceTarget = { ...target, collection: options.collection || target.collection };
  const events = [], scheduled = [], timers = new Map();
  const faults = {};
  const h = createRecordPaintTestHarness({ ...options,
    engineFactory({ native, engine, environment, scope: capturedScope }) {
      const { env, state } = environment;
      nativeEnv = env;scope = capturedScope;section = env.selectedInspectorSelectionModel();
      if (options.collection === 'layoutGrids') {
        for (const record of [environment.documents.get('shape'), state.localObjects[0]]) {
          record.layoutGrids = [{ type: 'COLUMNS', pattern: 'COLUMNS', color: 'rgba(16, 32, 64, 0.4)',
            sectionCount: 7, gutterSize: 13, privateGuide: { retained: ['color', 'history'] } }, { type: 'GRID' }];
          record.gridStyleRef = null;record.gridStyleName = '';
        }
        section = env.selectedInspectorSelectionModel();
      }
      if (options.pen) {
        const object = state.localObjects[0];
        Object.assign(object, { kind: 'pen', drawTool: 'pen', points: [{ x: 10, y: 20 }, { x: 100, y: 60 }], closed: false });
        state.draftObject = { tool: 'pen', pageId: object.pageId, localObjectId: object.id,
          points: structuredClone(object.points), interactionId: 'native-paint-pen-draft', strokePaint: structuredClone(object.strokes[0]) };
        section = env.selectedInspectorSelectionModel();
      }
      Object.assign(env, {
        document: { querySelectorAll: () => [] },
        paintMutationPreviewFallbackTimer: 0,
        window: { ...env.window,
          setTimeout(callback) { const id = timers.size + 1;timers.set(id, callback);return id; },
          clearTimeout(id) { timers.delete(id); },
        },
        performance: { now: () => 100 }, hideImageAdjustmentCoveredOverlay: () => {},
        pruneOrphanedDocumentNodePreviewDom: () => {},
        persistCommittedPaintMutation: collection => events.push(['legacy-persist', collection]),
        cachedSceneStageHtml: 'old', committedLocalScenePaintIds: new Set(['local']),
        localScenePaintPreviewIds: new Set(),
        selectedNode: () => assert.fail('Captured paint preview must not rediscover the current selection'),
        schedulePaintMutationRefresh: opts => scheduled.push({ kind: 'paint', opts }),
        scheduleInspectorMutationRefresh: opts => scheduled.push({ kind: 'inspector', opts }),
        syncSceneMetadata: () => events.push(['metadata']),
        preserveViewportAfterBoundsOriginShift: (before, after) => events.push(['viewport', before, after]),
        renderCanvas: (fit, opts) => events.push(['canvas', fit, opts]),
      });
      for (const name of ['localObjectFromInspectorPaintDraft', 'reorderArray',
        'beginPaintMutationPreview', 'endPaintMutationPreview', 'createNativePaintRecordPorts']) {
        env[name] = installedNative(name, env);
      }
      const publishDocument = env.publishImmediateDocumentPresentation;
      env.publishImmediateDocumentPresentation = edit => {
        events.push(['document', edit]);
        const result = publishDocument(edit);
        faults.publication?.();
        return result;
      };
      const publishLocal = env.publishImmediateLocalObjectPresentation;
      env.publishImmediateLocalObjectPresentation = (id, previous, opts) => {
        events.push(['local', id, opts]);
        const result = publishLocal(id, previous, opts);
        faults.publication?.();
        return result;
      };
      // The shared catalog/value dependency bundle is an explicit fixture port.
      // The factory below, captured preview, complete record installer, native
      // history/Undo/Redo and publication wrappers execute installed source.
      env.createNativePaintEditorPorts = entrance => ({ ...native, ...entrance,
        getContext: () => scope, readUi: engine.readUi,
        getState: () => state, readTarget: env.readInspectorPositionTarget, readRecord: env.readInspectorPositionTarget,
        selectedInspectorSelectionModel: () => assert.fail('The section lease supplies selection'),
        captureSelection: () => ({ selection: section, isCurrent: () => true }),
        readPage: id => env.pageById.get(id),
        readPageRecord: id => ({ record: env.pageById.get(id), version: 0 }),
        readCollection: () => null, readCatalog: () => ({ styles: [], variables: [], collections: [] }),
        parentTarget: () => null, resolveStyleNode: () => null, readStyle: () => null,
        readVariable: () => null, readAuxiliaryVersion: () => 0,
        cloneRecord: (_owner, record) => structuredClone(record),
        normalizedDrawToolName: () => 'pen', pencilToolId: 'pencil',
        selectionColorEntry: () => null, selectionColorScopeForEntry: () => null,
        selectionColorScopeIsCurrent: () => false, allowMissingSlot: () => false,
        pageBackgroundSyntheticPaint: () => ({ type: 'SOLID', color: '#fff', opacity: 1 }),
        presentation: () => env,
      });
      ports = env.createNativePaintRecordPorts({
        ...(options.collection === 'layoutGrids' ? {
          localObjectFromInspectorDraft: (record, draft, previous = record) => env.localObjectFromInspectorPaintDraft(
            record, draft, previous, ['layoutGrids', 'gridStyleRef', 'gridStyleName']),
        } : {}),
        beforeBegin(snapshot, metadata) {
          events.push(['before', snapshot, metadata]);
          return faults.beforeBegin?.() !== false
            && env.prepareInspectorSessionMutation({ interactionId: metadata.interactionId });
        },
        canEdit: (...args) => faults.canEdit ? faults.canEdit(...args) : true,
        publishUi: native.publishUi,
      });
      if (options.pen) ports = createInspectorStrokePenPaintPorts(ports, {
        getDraft: () => state.draftObject, readLocal: id => env.readInspectorPositionTarget('local', id).record,
        scopeCurrent: () => scope.available && scope.editable,
        present(draft) { events.push(['pen-draft', structuredClone(draft)]);return state.draftObject === draft; },
      });
      return createRecordPaintEditorAdapter(ports);
    },
  });
  return { ...h, ports, scope, events, scheduled, timers, faults,
    capture() { return h.engine.captureEntrance(entranceTarget, { isCurrent: () => true }); },
    openCaptured() {
      const captureToken = h.engine.captureEntrance(entranceTarget, { isCurrent: () => true });
      return !!captureToken && h.ui().open({ ...entranceTarget, captureToken });
    },
    nativeEnv,
  };
}

test('installed Stroke paint gesture mirrors active Pen before publication, restores exact draft field presence on cancel and keeps native history', () => {
  const h = harness({ local: true, collection: 'strokes', pen: true });
  const before = h.records(), draft = structuredClone(h.state.draftObject), points = h.state.draftObject.points;
  assert.equal(h.openCaptured(), true);assert.equal(h.ui().begin(hex), true);
  assert.equal(h.ui().setDraft('3B8FBC'), true, h.calls.reports.map(String).join('\n'));
  assert.equal(h.env.colorHexToken(h.state.draftObject.strokePaint.color), '3B8FBC');
  assert.deepEqual(h.state.draftObject.strokePaints, h.state.localObjects[0].strokes);
  assert.equal(h.state.draftObject.points, points);assert.equal(h.count(), 1);
  const presented = h.events.filter(event => event[0] === 'pen-draft');assert.ok(presented.length);
  assert.equal(h.env.colorHexToken(presented.at(-1)[1].strokePaint.color), '3B8FBC');
  assert.equal(h.ui().finish('cancel').accepted, true, h.calls.reports.map(String).join('\n'));
  assert.deepEqual(h.records(), before);assert.deepEqual(h.state.draftObject, draft);assert.equal(h.count(), 0);
  assert.equal(h.ui().begin(hex), true);assert.equal(h.ui().setDraft('AABBCC'), true);
  assert.equal(h.ui().finish('enter').accepted, true);assert.equal(h.count(), 1);
  const after = h.records();assert.equal(h.env.colorHexToken(h.state.draftObject.strokePaint.color), 'AABBCC');
  h.state.draftObject = null;h.env.selectedNode = () => null;
  assert.equal(h.env.undoLocalHistory(), true);assert.deepEqual(h.records(), before);
  assert.equal(h.env.redoLocalHistory(), true);assert.deepEqual(h.records(), after);
  assert.deepEqual(h.calls.reports, []);
});

for (const replacement of ['points', 'draft', 'permission']) test(`active Pen paint ${replacement} retirement rejects the old terminal without restoring a newer draft`, () => {
  const h = harness({ local: true, collection: 'strokes', pen: true });
  assert.equal(h.openCaptured(), true);assert.equal(h.ui().begin(hex), true);assert.equal(h.ui().setDraft('3B8FBC'), true);
  if (replacement === 'points') h.state.draftObject.points = [...h.state.draftObject.points, { x: 140, y: 90 }];
  else if (replacement === 'draft') h.state.draftObject = { ...h.state.draftObject, interactionId: 'new-draft' };
  else h.scope.editable = false;
  const draft = h.state.draftObject, before = structuredClone(draft), records = h.records();
  assert.equal(h.ui().finish('cancel')?.accepted === true, false);
  assert.equal(h.state.draftObject, draft);assert.deepEqual(h.state.draftObject, before);assert.deepEqual(h.records(), records);
  assert.equal(h.state.inspectorMultiSelectionMutationPreview, null);
});

for (const route of ['document', 'local', 'mixed']) {
  test(`actual native record factory: ${route} previews use captured owners and one complete Undo/Redo`, () => {
    const h = harness({ mixed: route === 'mixed', local: route === 'local' }), before = h.records();
    assert.equal(h.openCaptured(), true, h.calls.reports.map(String).join('\n'));
    assert.equal(h.ui().begin(hex), true);
    assert.equal(h.count(), 0, 'Focus has no history or preview owner');
    assert.equal(h.ui().setDraft('AABBCC'), true, h.calls.reports.map(String).join('\n'));
    assert.equal(h.ui().setDraft('FF2200'), true, h.calls.reports.map(String).join('\n'));
    assert.equal(h.count(), 1);
    const preview = route === 'document' ? h.state.paintMutationPreview : h.state.inspectorMultiSelectionMutationPreview;
    assert.equal(preview.interactionId, h.engine.interaction());
    const packets = h.events.filter(event => event[0] === 'document' || event[0] === 'local');
    assert.equal(packets.length, 2);
    for (const packet of packets) {
      const edit = packet[0] === 'document' ? packet[1] : packet[2];
      assert.equal(edit.source, route === 'document' ? 'inspector-paint-preview' : 'inspector-selection-paints');
      assert.equal(edit.relatedChanges.length, route === 'mixed' ? 2 : 1);
    }
    assert.equal(h.ui().finish('enter')?.accepted, true, h.calls.reports.map(String).join('\n'));
    assert.equal(h.engine.interaction(), null);
    assert.equal(h.scheduled.length, 1);
    assert.equal(h.scheduled[0].kind, route === 'document' ? 'paint' : 'inspector');
    assert.equal(h.scheduled[0].opts.preserveCurrentCanvasOnPendingRaster, true);
    if (route === 'document') assert.equal(h.state.paintMutationPreview, preview, 'Retain document preview until native raster handoff');
    else assert.equal(h.state.inspectorMultiSelectionMutationPreview, null);
    const terminal = h.events.filter(event => event[0] === 'document' || event[0] === 'local').at(-1);
    assert.equal((terminal[0] === 'document' ? terminal[1] : terminal[2]).phase, 'commit');
    if (route === 'local') assert.equal(h.events.filter(event => event[0] === 'canvas').length, 3);
    const after = h.records();
    // The full native history restoration legitimately uses current selection.
    h.env.selectedNode = () => h.documents.get('shape');
    assert.equal(h.env.undoLocalHistory(), true);assert.deepEqual(h.records(), before);
    assert.equal(h.env.redoLocalHistory(), true);assert.deepEqual(h.records(), after);
    assert.deepEqual(h.calls.reports, []);
  });
}

for (const owners of [{}, { local: true }, { mixed: true }]) test(`installed Guide Color owns native Inspector preview/history for ${JSON.stringify(owners)}`, () => {
  const h = harness({ ...owners, collection: 'layoutGrids', collections: ['layoutGrids'] });
  const before = h.records();assert.equal(h.openCaptured(), true);assert.equal(h.ui().begin(hex), true);
  assert.ok(!h.state.paintMutationPreview, 'Opening and focus do not claim a document paint preview');
  assert.equal(h.ui().setDraft('AABBCC'), true);assert.equal(h.count(), 1);
  assert.ok(!h.state.paintMutationPreview, 'Guide Color never enters the unsupported single paint preview');
  assert.equal(h.state.inspectorMultiSelectionMutationPreview.source, 'inspector-selection-paints');
  assert.equal(h.ui().snapshot.target.collection, 'layoutGrids');
  const after = h.records();
  const targets = owners.mixed ? [...after.documents, ...after.locals] : owners.local ? after.locals : after.documents;
  for (const record of targets) if (record.layoutGrids) assert.equal(record.layoutGrids[0].color, 'rgba(170, 187, 204, 0.4)');
  for (const record of [...after.documents, ...after.locals]) if (record.layoutGrids) {
    assert.deepEqual(record.layoutGrids[0].privateGuide, { retained: ['color', 'history'] });
    assert.equal(record.layoutGrids[1].type, 'GRID');assert.equal(Object.hasOwn(record.layoutGrids[1], 'count'), false);
  }
  assert.equal(h.ui().finish('enter').accepted, true);
  assert.equal(h.state.inspectorMultiSelectionMutationPreview, null);
  h.env.selectedNode = () => h.documents.get('shape');
  assert.equal(h.env.undoLocalHistory(), true);assert.deepEqual(h.records(), before);
  assert.equal(h.env.redoLocalHistory(), true);assert.deepEqual(h.records(), after);
  assert.deepEqual(h.calls.reports, []);
});

test('actual factory cancel restores complete mixed records/history and publishes cancellation once', () => {
  const h = harness({ mixed: true }), before = h.records();
  assert.equal(h.openCaptured(), true);h.ui().begin(hex);assert.equal(h.ui().setDraft('AABBCC'), true);
  assert.equal(h.ui().finish('cancel')?.accepted, true, h.calls.reports.map(String).join('\n'));
  assert.deepEqual(h.records(), before);assert.equal(h.count(), 0);
  const cancels = h.events.filter(event => (event[0] === 'document' ? event[1] : event[2])?.phase === 'cancel');
  assert.equal(cancels.length, 1);
  assert.equal(h.state.inspectorMultiSelectionMutationPreview, null);
});

test('retired captured paint cleanup never persists and cannot remove a newer preview/timer', () => {
  for (const newer of [false, true]) {
    const h = harness();h.openCaptured();h.ui().begin(hex);assert.equal(h.ui().setDraft('AABBCC'), true);
    const oldPreview = h.state.paintMutationPreview;
    const replacement = { nodeId: 'peer', interactionId: 'peer:paint' };
    if (newer) h.state.paintMutationPreview = replacement;
    const timer = h.env.paintMutationPreviewFallbackTimer;
    h.scope.generation += 1;h.ui().publish();
    assert.equal(h.ui().editorToken, null);
    assert.equal(h.events.filter(event => event[0] === 'legacy-persist').length, 0);
    assert.equal(h.state.paintMutationPreview, newer ? replacement : null);
    assert.equal(h.timers.has(timer), newer);
    assert.notEqual(h.state.paintMutationPreview, oldPreview);
    assert.equal(h.scheduled.length, 0);
  }
});

test('publication retirement keeps accepted history but rejects terminal/persistence and retires exact preview', () => {
  const h = harness();h.openCaptured();h.ui().begin(hex);
  h.faults.publication = () => { h.scope.generation++; };
  assert.equal(h.ui().setDraft('AABBCC'), false);
  assert.equal(h.state.paintMutationPreview, null);
  assert.equal(h.count(), 1, 'Accepted record prefix retains its native inverse history');
  assert.equal(h.scheduled.length, 0);
  assert.equal(h.events.filter(event => event[0] === 'legacy-persist').length, 0);
});

test('legacy paint cleanup still persists while captured cleanup requires the exact object', () => {
  const h = harness(), current = { collection: 'fills', interactionId: 'current' };
  h.state.paintMutationPreview = current;
  assert.equal(h.env.endPaintMutationPreview({ expectedPreview: { ...current }, persist: false }), false);
  assert.equal(h.state.paintMutationPreview, current);
  assert.equal(h.env.endPaintMutationPreview(), true);
  assert.deepEqual(h.events.filter(event => event[0] === 'legacy-persist'), [['legacy-persist', 'fills']]);
});

for (const firstOwner of ['document', 'local']) {
  test(`native ${firstOwner} history upgrades once with Paint ownership and complete mixed Undo/Redo`, () => {
    const h = harness({ mixed: true });
    const unchanged = firstOwner === 'document' ? h.state.localObjects[0] : h.documents.get('shape');
    unchanged.fills[0].color = h.env.rgbaFromParts({ r: 170, g: 187, b: 204, a: 1 });
    const before = h.records();
    assert.equal(h.openCaptured(), true);
    assert.equal(h.ui().begin(hex), true);
    assert.equal(h.ui().setDraft('AABBCC'), true);
    assert.equal(h.localHistory.undo[0].kind, firstOwner === 'document' ? 'document-node-changes' : 'local-objects');
    assert.equal(h.ui().setDraft('FF2200'), true);
    assert.equal(h.count(), 1);
    assert.equal(h.localHistory.undo[0].historyDomain, 'inspector-paint');
    assert.deepEqual(h.localHistory.undo[0].nodes, before.documents);
    assert.deepEqual(h.localHistory.undo[0].localObjects, before.locals);
    const after = h.records();
    assert.equal(h.ui().finish('blur')?.accepted, true);
    h.env.selectedNode = () => h.documents.get('shape');
    assert.equal(h.env.undoLocalHistory(), true);assert.deepEqual(h.records(), before);
    assert.equal(h.env.redoLocalHistory(), true);assert.deepEqual(h.records(), after);
  });
}

test('native capability guard keeps the captured effective capability and fences source replacement during its callback', () => {
  const h = harness(), record = h.documents.get('shape');
  const source = { owner: 'document', id: record.id, ...h.env.readInspectorPositionTarget('document', record.id) };
  const command = { kind: 'remove', target: { collection: 'fills', sourceIndex: 0 } };
  assert.equal(h.ports.canEdit(source, command, h.scope), true);
  h.faults.canEdit = () => false;
  assert.equal(h.ports.canEdit(source, command, h.scope), false, 'Effective inherited lock remains authoritative');
  h.faults.canEdit = () => {
    h.documents.set(record.id, { ...record, name: 'replacement' });
    return true;
  };
  assert.equal(h.ports.canEdit(source, command, h.scope), false);
  assert.equal(h.count(), 0);
});

test('native session bridge refusal or source replacement at begin has no history or preview side effects', () => {
  for (const replace of [false, true]) {
    const h = harness(), before = h.records();
    assert.equal(h.openCaptured(), true);
    const replacement = { ...h.documents.get('shape'), name: 'new owner' };
    const preview = { nodeId: 'peer', interactionId: 'peer:paint' };
    h.state.paintMutationPreview = preview;
    h.faults.beforeBegin = () => {
      if (replace) h.documents.set('shape', replacement);
      return replace;
    };
    assert.equal(h.ui().begin(hex), false);
    assert.equal(h.engine.interaction(), null);
    assert.equal(h.count(), 0);
    assert.equal(h.state.paintMutationPreview, preview);
    if (replace) assert.equal(h.documents.get('shape'), replacement);
    else assert.deepEqual(h.records(), before);
    assert.equal(h.scheduled.length, 0);
  }
});

test('native paint-only local converter preserves absent appearance fields and exact unrelated metadata', () => {
  const h = harness({ local: true, rawLocal: true });
  const record = h.state.localObjects[0];
  record.privateExtension = { untouched: [1, { key: 'value' }] };
  const before = structuredClone(record);
  assert.equal(h.openCaptured(), true);
  assert.equal(h.ui().begin(hex), true);
  assert.equal(h.ui().setDraft('AABBCC'), true);
  assert.equal(h.ui().finish('enter')?.accepted, true);
  const { fills: oldFills, ...oldOther } = before;
  const { fills: nextFills, ...nextOther } = h.state.localObjects[0];
  assert.notDeepEqual(nextFills, oldFills);
  assert.deepEqual(nextOther, oldOther);
  assert.equal(Object.hasOwn(h.state.localObjects[0], 'opacity'), false);
  assert.equal(Object.hasOwn(h.state.localObjects[0], 'cornerRadius'), false);
});

function mountNativeFill(h, { installedLifecycle = false, styles = [] } = {}) {
  const env = h.env, reports = [], store = createInspectorFillStore({ report: error => reports.push(error) });
  const collection = { id: 'theme', defaultModeId: 'wide', modes: [{ id: 'wide', name: 'Wide' }] };
  const variable = { id: 'native-color', name: 'Native color', collectionId: 'theme', resolvedType: 'COLOR',
    values: [{ modeId: 'wide', value: { color: '#112233' } }] };
  const common = env.createNativePaintEditorPorts;
  env.createNativePaintEditorPorts = entrance => ({ ...common(entrance),
    readCatalog: () => ({ styles, variables: env.variables, collections: env.variableCollections }),
    readStyle: id => styles.find(style => style.id === id) || null,
    resolveStyleNode: ref => styles.find(style => style.id === ref?.nodeId) || null,
    readVariable: id => env.variableById.get(id) || null,
    readCollection: id => env.readPaintVariableCollection(id),
    readAuxiliaryVersion: (...args) => env.readPaintAuxiliaryVersion(...args),
    allowMissingSlot: entrance.allowMissingSlot, missingPaint: entrance.missingPaint,
    equivalent: documentRecordsEquivalent, parseColorString: env.utils.parseColorString,
    localSolidPaint: env.localSolidPaint, currentPageStoredBackgroundColor: env.currentPageStoredBackgroundColor,
    pageBackgroundSyntheticPaint: env.pageBackgroundSyntheticPaint,
    readDrawDefaults: () => assert.fail('Captured node/definition paint must not rediscover Draw defaults'),
    parentTarget(owner, record) {
      const hierarchy = env.currentPageMixedHierarchy();
      const parentKey = hierarchy.entry(`${owner}:${record.id}`)?.parentKey;
      if (!parentKey || parentKey.startsWith('page:')) return null;
      const separator = parentKey.indexOf(':');
      return { owner: parentKey.slice(0, separator), id: parentKey.slice(separator + 1) };
    },
    ...(installedLifecycle ? { getContext: entrance.getContext } : {}),
    presentation(resources) {
      return { ...env, variableById: resources.variableById, variableResolver: resources.variableResolver,
        variableCollectionRows: () => buildVariableManagerRows([...resources.variableCollectionById.values()], [...resources.variableById.values()]),
        activeVariableModesForNode: () => resources.activeModes,
        contrastSelectionNode: () => resources.contrastNode,
        contrastBackgroundColorForNode: () => resources.contrastContext?.background
          ?? env.currentPageBackgroundColor(resources.pageById.get(resources.contrastNode?.pageId)),
      };
    },
    canSampleColor: () => false, sampleColor: () => assert.fail('Binding tests do not sample external colors'),
  });
  Object.assign(env, {
    createInspectorFillReactAdapter, createInspectorFillPresentation, createInspectorFillRowValues,
    createInspectorPaintTargets, createInspectorPaintDependencies, createInspectorPaintRecordPlan,
    createInspectorPaintDefinitionPlan, createInspectorPaintProviderDefinitionCommand, createInspectorPaintDefinitionNavigation,
    createInspectorPaintContrast, createPaintDefinitionCreateOwner, createPaintDefinitionCreateTransaction,
    colorStylePreviewBackground, buildVariableManagerRows, FIGMA_CANVAS_COLOR, FIGMA_LEGACY_PAGE_BACKGROUND,
    variables: [variable], variableCollections: [collection], variableDefinitionRevision: 0,
    variableById: new Map([[variable.id, variable]]), variableCollectionById: new Map([[collection.id, collection]]),
    paintAuxiliaryRecordVersions: new WeakMap(),
    createPaintEditorRecordActions, createInspectorPaintPlacement, createPaintEditorValues, createRecordPaintEditorAdapter,
    createPaintEditorPresentation, createPaintEditorRecordResources, createPaintEditorMediaInstaller,
    inspectorNumericArrowAdjustment, parseInspectorNumericValue: parseInspectorNumericExpression,
    paintColorVariableId, paintWithoutColorVariableBinding,
    designVariableInspectorLabel: value => value,
    designVariableDisplayName: value => value.name,
    getInspectorFillContext: () => h.scope,
    withInspectorPaintWrite: callback => callback(),
    publishInspectorFill: () => store.getState().publish(),
    nativeNodePaintEditor: null, nativeInspectorFill: null,
    DESIGN_SHADER_FILL_PRESETS: installedRegistration('DESIGN_SHADER_FILL_PRESETS', env),
    flashToolHint: (...args) => h.events.push(['hint', ...args]),
    console: { warn: (...args) => reports.push(args) },
    el: { inspectorBody: null },
    window: { ...env.window, FigmigEditorUI: {
      ...env.window.FigmigEditorUI,
      readPaintEditorUi: () => h.ui().ui,
      // Expanded-trigger projection is covered by the real entry/paint-link
      // suite. These native record tests leave that external host port closed.
      readInspectorFillPaintUi: () => ({ editor: null, libraryCollection: null }),
      publishPaintEditor: () => h.ui().publish(),
      registerPaintEditorEngine(_collections, engine) { h.ui().connect(engine); },
      connectInspectorFill(engine) { store.getState().connect(engine); },
    } },
  });
  if (styles.length) {
    for (const style of styles) { h.documents.set(style.id, style);env.nodes.push(style); }
    env.localStyleNodes = kind => styles.filter(style => style.styleType === kind);
    env.resolveStyleNode = ref => styles.find(style => style.id === ref?.nodeId) || null;
  }
  for (const name of ['paintKindLabel', 'normalizedDesignHexInputValue', 'variableResolvedType',
    'variableValueColor', 'variableValueForMode', 'fillHexAutocompleteVariables', 'paintStylePatch',
    'clonePaintList', 'styleRefForNode', 'paintWithPickerColor',
    'currentPageBackgroundColor', 'currentPageCanvasColor', 'currentPageStoredBackgroundColor',
    'normalizeCanvasPageBackgroundColor', 'compositeContrastColor', 'selectionColorStackPreview',
    'pageBackgroundSyntheticPaint',
    'variableManagerCollectionIsWritable', 'createLocalStyleNode', 'nextLocalVariableCollectionId',
    'nextLocalVariableModeId', 'nextLocalVariableId', 'nextVariablesManagerName',
    'paintAuxiliaryRecordVersion', 'readPaintAuxiliaryVersion', 'readPaintVariableCollection', 'createNativePaintDefinitionNavigation', 'createNativePaintDefinitionOwner', 'createNativePaintDefinitionTransaction',
    'createNativeRecordPaintDefinitionPlanner', 'createNativeRecordPaintEditor',
    'createNativeInspectorFill']) env[name] = installedNative(name, env);
  if (installedLifecycle) {
    Object.assign(env, {
      inspectorFillReady: true, inspectorFillAttached: true, inspectorFillEpoch: 0,
      inspectorFillWriting: 0, inspectorFillCancelPending: false, inspectorFillCancelQueued: false,
      viewerContext: { documentId: 'doc', me: { id: 'actor-a' } },
      pageNodeIds: new Map([[env.state.pageId, env.nodes.map(node => node.id)]]),
      pageFirstVisitReadiness: { prune: () => ({ releasedPending: false }) },
    });
    Object.assign(env.window.FigmigEditorUI, {
      publishInspectorFill: () => store.getState().publish(),
      cancelInspectorFillInteractions() {
        const state = store.getState(), token = state.sectionToken;
        if (token && state.edit) state.finish(token, state.edit.id, 'cancel');
        if (token && store.getState().current(token)) {
          store.getState().showReorder(token, null);store.getState().closeAutocomplete(token);
        }
      },
      isPaintEditorOpen: collection => h.ui().snapshot?.target.collection === collection,
      finishPaintEditor: reason => h.ui().finish(reason), closePaintEditor: () => h.ui().close(),
    });
    for (const name of ['getInspectorFillContext', 'withInspectorPaintWrite',
      'cancelInspectorFillBeforeTransition', 'publishInspectorFill', 'syncSceneMetadata']) {
      env[name] = installedNative(name, env);
    }
    const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
    const registration = source.match(/inspectorSessions\.register\('fill', \{[\s\S]*?\n    \}\);/);
    assert.ok(registration, 'Execute the actual installed Fill coordinator registration');
    Function('env', `with(env){${registration[0]}}`)(env);
  }
  env.createNativeInspectorFill();
  return { store, get: () => store.getState(), variable, reports };
}

for (const kind of ['style', 'variable']) test(`installed Fill factory transfers exact ${kind} navigation to an independent native destination`, () => {
  const h = harness(), env = h.env;
  const style = { id: 'native-style', name: 'Local color', styleType: 'FILL', fills: [{ type: 'SOLID', color: '#123456' }] };
  const fill = mountNativeFill(h, { installedLifecycle: true, styles: [style] });
  const token = fill.get().sectionToken, before = h.records(), opened = [];
  const body = {}, host = { parentElement: body }, surface = { parentElement: host, dataset: { paintHostSurface: 'main' } };
  const picker = { parentElement: surface, dataset: { paintEditorRoot: 'true' } };
  host.querySelectorAll = selector => selector === ':scope > [data-paint-host-surface="main"]' ? [surface] : [];
  env.document.body = body;
  env.document.querySelectorAll = selector => selector === '[data-editor-paint-host="react"]' ? [host] : [];
  const anchor = { nodeType: 1, isConnected: true, ownerDocument: env.document,
    closest: selector => selector === '[data-paint-editor-root]' ? picker : selector === '[data-paint-host-surface]' ? surface : null };
  env.document.getElementById = id => id === 'editor-paint-editor-root' ? { contains: () => false } : null;
  const open = (record, trigger, options) => {
    assert.equal(trigger, anchor);assert.equal(options.isCurrent(), true);assert.equal(options.scopeCurrent(), true);
    const session = { isCurrent: () => options.scopeCurrent(), close() { opened.push('close'); } };
    assert.equal(options.beforeRender(session), true);
    opened.push(record);
    // A native destination refresh may retire the originating selection lease.
    // It must neither close the new destination nor adopt a different record.
    env.inspectorFillEpoch++;
    assert.equal(options.isCurrent(), true);
    return session;
  };
  env.openColorStyleEditor = open;
  env.openVariablesManagerVariableEditor = (id, trigger, options) => {
    assert.equal(id, fill.variable.id);assert.equal(options.expectedVariable, fill.variable);
    assert.equal(options.openManager, true);return open(options.expectedVariable, trigger, options);
  };
  assert.equal(fill.get().picker(token, { kind: 'library', collection: 'fills' }, captureToken =>
    h.ui().open({ collection: 'fills', index: 0, entrance: 'apply-style', captureToken })), true,
  fill.reports.map(String).join('\n'));
  assert.equal(h.ui().execute({ kind: 'edit-definition', entryType: kind, id: kind === 'style' ? style.id : fill.variable.id }, anchor), true,
    [...fill.reports, ...h.calls.reports].map(String).join('\n'));
  assert.deepEqual(opened, [kind === 'style' ? style : fill.variable]);
  assert.equal(h.ui().editorToken, null);assert.equal(h.count(), 0);assert.deepEqual(h.records(), before);
  assert.deepEqual(fill.reports, []);
});

test('installed Fill rejects a navigation anchor from outside its mounted host without history or destination writes', () => {
  const h = harness(), env = h.env, fill = mountNativeFill(h, { installedLifecycle: true });
  env.openVariablesManagerVariableEditor = () => assert.fail('Foreign anchor cannot open a destination');
  env.document.getElementById = () => ({ contains: () => false });
  const anchor = { nodeType: 1, isConnected: true, ownerDocument: env.document, closest: () => ({}) };
  const before = h.records();
  assert.equal(fill.get().picker(fill.get().sectionToken, { kind: 'library', collection: 'fills' }, captureToken =>
    h.ui().open({ collection: 'fills', index: 0, entrance: 'apply-style', captureToken })), true);
  assert.equal(h.ui().execute({ kind: 'edit-definition', entryType: 'variable', id: fill.variable.id }, anchor), false);
  // Native capture retires a consume that could not acknowledge its command.
  assert.equal(h.ui().editorToken, null);assert.equal(h.count(), 0);assert.deepEqual(h.records(), before);
  assert.deepEqual(fill.reports, []);
});

test('installed Fill factory binds a nonzero source row with the original dependency closure and one native Undo/Redo', () => {
  const h = harness();
  h.documents.get('shape').fills.push({ type: 'SOLID', color: '#ABCDEF', opacity: .4, visible: true });
  const before = h.records(), fill = mountNativeFill(h), token = fill.get().sectionToken;
  assert.ok(token, fill.reports.map(String).join('\n'));
  assert.equal(fill.get().command(token, { kind: 'bind-variable', target: { collection: 'fills', sourceIndex: 1 },
    variableId: fill.variable.id }), true, fill.reports.map(String).join('\n'));
  assert.equal(h.documents.get('shape').fills[1].colorVariableId, fill.variable.id);
  assert.equal(h.documents.get('shape').fills[1].color, '#112233');
  assert.equal(h.documents.get('shape').fills[1].opacity, .4);
  assert.deepEqual(h.documents.get('shape').fills[0], before.documents.find(record => record.id === 'shape').fills[0]);
  assert.equal(h.count(), 1);
  const after = h.records();h.env.selectedNode = () => h.documents.get('shape');
  assert.equal(h.env.undoLocalHistory(), true);assert.deepEqual(h.records(), before);
  assert.equal(h.env.redoLocalHistory(), true);assert.deepEqual(h.records(), after);
});

for (const entrance of ['row', 'picker']) test(`installed Fill ${entrance} binding resolves local modes across same-ID ancestor owners`, () => {
  const h = harness({ local: true }), env = h.env, pageId = h.state.pageId;
  const parent = { id: 'mode-parent', pageId, parentId: pageId, type: 'FRAME',
    width: 400, height: 400, fills: [], variableModeBySet: [{ setId: 'theme', modeId: 'wide' }] };
  h.documents.set(parent.id, parent);env.nodes.push(parent);
  const localParent = { ...structuredClone(h.state.localObjects[0]), id: parent.id, kind: 'frame',
    parentId: parent.id, parentOwner: 'document', clipsContent: true, fills: [], variableModeBySet: [{ setId: 'theme', modeId: 'compact' }] };
  h.state.localObjects.push(localParent);
  Object.assign(h.state.localObjects[0], { parentId: localParent.id, parentOwner: 'local' });
  const fill = mountNativeFill(h);
  env.variableCollections[0].modes.push({ id: 'compact', name: 'Compact' });
  fill.variable.values.push({ modeId: 'compact', value: { color: '#445566' } });
  fill.get().publish();
  const token = fill.get().sectionToken, before = h.records();assert.ok(token, fill.reports.map(String).join('\n'));
  if (entrance === 'row') {
    assert.equal(fill.get().command(token, { kind: 'bind-variable', target: { collection: 'fills', sourceIndex: 0 },
      variableId: fill.variable.id }), true, fill.reports.map(String).join('\n'));
  } else {
    assert.equal(fill.get().picker(token, { kind: 'editor', target: { collection: 'fills', sourceIndex: 0 } }, captureToken =>
      h.ui().open({ collection: 'fills', index: 0, captureToken })), true, fill.reports.map(String).join('\n'));
    assert.equal(h.ui().execute({ kind: 'library-selection', entryType: 'variable', id: fill.variable.id }), true,
      [...fill.reports, ...h.calls.reports].map(String).join('\n'));
  }
  const result = h.state.localObjects.find(record => record.id === 'local');
  assert.equal(result.fills[0].colorVariableId, fill.variable.id);
  assert.equal(result.fills[0].color, '#445566');
  assert.equal(h.documents.get(parent.id), parent);assert.equal(h.state.localObjects.at(-1), localParent);
  assert.equal(h.count(), 1);
  const after = h.records();env.selectedNode = () => null;
  assert.equal(env.undoLocalHistory(), true);assert.deepEqual(h.records(), before);
  assert.equal(env.redoLocalHistory(), true);assert.deepEqual(h.records(), after);
  assert.deepEqual(fill.reports, []);
});

test('installed Fill composition reads captured parent contrast and retires on foreign ancestor replacement', () => {
  const h = harness(), env = h.env, page = env.pageById.get(h.state.pageId);
  const parent = { id: 'contrast-parent', pageId: page.id, parentId: page.id, type: 'FRAME',
    x: 0, y: 0, width: 400, height: 400, fills: [{ type: 'SOLID', color: '#353B48', opacity: 1 }] };
  h.documents.set(parent.id, parent);env.nodes.push(parent);
  env.childrenById.set(page.id, [parent.id]);env.childrenById.set(parent.id, ['shape']);
  Object.assign(h.documents.get('shape'), { parentId: parent.id,
    fills: [{ type: 'SOLID', color: '#68A0C8', opacity: 1 }] });
  const before = h.records(), fill = mountNativeFill(h), token = fill.get().sectionToken;
  assert.ok(token, fill.reports.map(String).join('\n'));
  assert.equal(fill.get().picker(token, { kind: 'editor', target: { collection: 'fills', sourceIndex: 0 } }, captureToken =>
    h.ui().open({ collection: 'fills', index: 0, captureToken })), true, fill.reports.map(String).join('\n'));
  assert.equal(h.ui().snapshot.contrast.ratioLabel, '3.98');
  assert.deepEqual(h.records(), before);assert.equal(h.count(), 0);
  env.syncNodeRecord(parent.id, { ...parent, fills: [{ type: 'SOLID', color: '#FFFFFF', opacity: 1 }] });
  h.ui().publish();
  assert.equal(h.ui().editorToken, null, 'A foreign ancestor replacement retires the captured editor instead of rebasing it');
  assert.deepEqual(h.documents.get('shape'), before.documents.find(record => record.id === 'shape'));
  assert.equal(h.count(), 0);assert.deepEqual(fill.reports, []);
});

test('installed empty Fill Apply variable uses its captured entrance and commits one real history entry', () => {
  const h = harness();h.documents.get('shape').fills = [];
  const before = h.records(), fill = mountNativeFill(h), token = fill.get().sectionToken;
  assert.ok(token, fill.reports.map(String).join('\n'));
  let opened = false;
  assert.equal(fill.get().picker(token, { kind: 'library', collection: 'fills' }, (captureToken) => {
    opened = h.ui().open({ collection: 'fills', index: 0, entrance: 'apply-style', captureToken });
    return opened;
  }), true, fill.reports.map(String).join('\n'));
  assert.equal(opened, true);
  assert.equal(h.ui().execute({ kind: 'library-selection', entryType: 'variable', id: fill.variable.id }), true,
    fill.reports.map(String).join('\n'));
  assert.equal(h.documents.get('shape').fills.length, 1);
  assert.equal(h.documents.get('shape').fills[0].colorVariableId, fill.variable.id);
  assert.equal(h.count(), 1);
  const after = h.records();h.env.selectedNode = () => h.documents.get('shape');
  assert.equal(h.env.undoLocalHistory(), true);assert.deepEqual(h.records(), before);
  assert.equal(h.env.redoLocalHistory(), true);assert.deepEqual(h.records(), after);
});


test('first empty Add keeps captured parent/page identities through real Fill context, coordinator, publication and persistence', () => {
  const h = harness(), env = h.env, page = env.pageById.get(h.state.pageId);
  const parent = { id: 'parent-frame', pageId: page.id, parentId: page.id, type: 'FRAME',
    x: 0, y: 0, width: 400, height: 400, fills: [{ type: 'SOLID', color: '#EEEEEE', opacity: 1 }] };
  h.documents.set(parent.id, parent);env.nodes.push(parent);
  env.childrenById.set(page.id, [parent.id]);env.childrenById.set(parent.id, ['shape']);
  Object.assign(h.documents.get('shape'), { parentId: parent.id, fills: [] });
  const before = h.records(), persisted = [];
  env.persistLocalScene = () => persisted.push(h.records());
  const fill = mountNativeFill(h, { installedLifecycle: true }), token = fill.get().sectionToken;
  assert.ok(token, fill.reports.map(String).join('\n'));
  assert.equal(fill.get().snapshot.kind, 'empty');
  assert.equal(fill.get().command(token, { kind: 'add', collection: 'fills', mode: 'append' }), true,
    fill.reports.map(String).join('\n'));
  assert.equal(h.documents.get('shape').fills.length, 1);
  assert.equal(fill.get().snapshot.rows.length, 1);
  assert.equal(h.count(), 1);
  assert.equal(env.pageById.get(page.id), page, 'Paint-only publication must retain its captured page dependency');
  assert.equal(h.documents.get(parent.id), parent, 'Guard-only ancestor must not become an authored record');
  assert.equal(env.inspectorFillCancelPending, false, 'The exact own token bypasses coordinator retirement');
  assert.equal(env.inspectorFillWriting, 0);
  assert.equal(env.nativeInspectorFill.interaction(), null, 'Discrete Add acknowledges its terminal');
  const after = h.records();
  assert.deepEqual(persisted, [after], 'Canonical installation alone is insufficient: persist the acknowledged terminal exactly once');
  assert.equal(h.scheduled.length, 1);
  assert.equal(fill.get().sectionToken, token, 'Own publication preserves the section lease');
  env.selectedNode = () => h.documents.get('shape');
  assert.equal(env.undoLocalHistory(), true);assert.deepEqual(h.records(), before);
  assert.equal(env.redoLocalHistory(), true);assert.deepEqual(h.records(), after);
  assert.deepEqual(fill.reports, []);
});

test('installed local frame Show in exports reads raw false and commits only that field with native Undo/Redo', () => {
  const h = harness({ local: true }), env = h.env;
  Object.assign(h.state.localObjects[0], { kind: 'frame', type: 'FRAME', backgroundVisible: false,
    exportSettings: [{ format: 'PNG', constraint: { type: 'SCALE', value: 1 }, suffix: '' }] });
  h.state.localObjects[0] = env.normalizeLocalObjectRecord(h.state.localObjects[0]);
  const before = h.records(), persisted = [];
  env.persistLocalScene = () => persisted.push(h.records());
  const fill = mountNativeFill(h, { installedLifecycle: true }), token = fill.get().sectionToken;
  assert.ok(token, fill.reports.map(String).join('\n'));
  assert.equal(fill.get().snapshot.exportVisibility?.checked, false);
  assert.equal(fill.get().command(token, { kind: 'export-visibility', checked: true }), true,
    fill.reports.map(String).join('\n'));
  assert.equal(fill.get().snapshot.exportVisibility?.checked, true);
  const after = h.records();
  assert.deepEqual(after.documents, before.documents);
  assert.deepEqual(after.locals, before.locals.map(record => ({ ...record, backgroundVisible: true })));
  assert.deepEqual(persisted, [after]);assert.equal(h.count(), 1);
  env.selectedNode = () => null;
  assert.equal(env.undoLocalHistory(), true);assert.deepEqual(h.records(), before);
  assert.equal(env.redoLocalHistory(), true);assert.deepEqual(h.records(), after);
  assert.deepEqual(fill.reports, []);
});

test('installed Fill factory retains the mixed replacement section for differing captured document/local paints', () => {
  const h = harness({ mixed: true });
  h.documents.get('shape').fills = [{ type: 'SOLID', color: '#CF6679', opacity: .8, visible: true, blendMode: 'NORMAL' }];
  h.state.localObjects[0].fills = [{ type: 'SOLID', color: '#68A0C8', opacity: 1, visible: true, blendMode: 'NORMAL' }];
  const before = h.records(), fill = mountNativeFill(h), state = fill.get();
  assert.ok(state.sectionToken, fill.reports.map(String).join('\n'));
  assert.ok(state.snapshot, fill.reports.map(String).join('\n'));
  assert.equal(state.snapshot.visible, true);assert.equal(state.snapshot.kind, 'mixed');
  assert.equal(state.snapshot.header.addMode, 'replace');assert.deepEqual(state.snapshot.rows, []);
  assert.equal(state.snapshot.replacementText, 'Click + to replace mixed content');
  assert.deepEqual(h.records(), before);assert.equal(h.count(), 0);assert.deepEqual(fill.reports, []);
});

test('installed Fill keeps a newly selected mixed replacement after prior mixed picker history and captured-source retirement', () => {
  const h = harness({ mixed: true }), env = h.env;
  const other = { ...structuredClone(h.documents.get('shape')), id: 'other',
    fills: [{ type: 'SOLID', color: '#CF6679', opacity: .8, visible: true, blendMode: 'NORMAL' }] };
  h.documents.set(other.id, other);env.nodes.push(other);
  h.documents.get('shape').fills = structuredClone(h.state.localObjects[0].fills);
  let selected = [['document', 'shape'], ['local', 'local']];
  env.selectedInspectorSelectionModel = () => {
    const entries = selected.map(([owner, sourceId]) => {
      const record = owner === 'document' ? h.documents.get(sourceId) : h.state.localObjects.find(value => value.id === sourceId);
      return { owner, sourceId, key: `${owner}:${sourceId}`, pageId: record.pageId, record,
        inspectorNode: owner === 'local' ? env.inspectorNodeForLocalObject(record) : record, locked: false, layerVirtual: false };
    });
    return { entries, rootEntries: entries, primary: entries.at(-1), isMulti: entries.length > 1 };
  };
  h.state.selectedLayerTreeIds = selected.map(([owner,id])=>`${owner}:${id}`);
  const fill = mountNativeFill(h, { installedLifecycle: true });
  env.syncSceneMetadata();env.publishInspectorFill();
  const before = h.records();
  const firstToken = fill.get().sectionToken;
  assert.ok(firstToken, fill.reports.map(String).join('\n'));
  assert.equal(fill.get().snapshot.rows.length, 1);
  assert.equal(fill.get().picker(firstToken, { kind: 'editor', target: { collection: 'fills', sourceIndex: 0 } }, captureToken =>
    h.ui().open({ collection: 'fills', index: 0, captureToken })), true, fill.reports.map(String).join('\n'));
  assert.equal(h.ui().begin({ kind: 'field', field: 'opacity' }), true);
  assert.equal(h.ui().setDraft('61'), true, JSON.stringify({reports:fill.reports.map(String),paint:h.calls.reports.map(String),scope:h.scope,fill:fill.get().sectionToken,paintOpen:h.ui().editorToken,events:h.events.map(e=>e[0])}));
  assert.equal(h.ui().finish('enter')?.accepted, true);h.ui().close();
  const after = h.records();
  env.selectedNode = () => h.documents.get('shape');
  assert.equal(env.undoLocalHistory(), true);assert.deepEqual(h.records(), before);
  assert.equal(env.redoLocalHistory(), true);assert.deepEqual(h.records(), after);
  assert.equal(env.undoLocalHistory(), true);assert.deepEqual(h.records(), before);
  for (const next of [[['document', 'other']], [['document', 'other'], ['local', 'local']]]) {
    assert.equal(env.cancelInspectorFillBeforeTransition(), true);
    selected = next;h.state.selectedId = 'other';h.state.activeLocalObjectId = next.length === 2 ? 'local' : null;
    h.state.selectedLayerTreeId = next.length === 2 ? 'local:local' : 'document:other';
    h.state.selectedLayerTreeIds = next.map(([owner,id])=>`${owner}:${id}`);
    env.publishInspectorFill();
    assert.ok(fill.get().sectionToken, fill.reports.map(String).join('\n'));
    assert.ok(fill.get().snapshot, fill.reports.map(String).join('\n'));
    assert.equal(fill.get().snapshot.visible, true);
  }
  assert.equal(fill.get().snapshot.kind, 'mixed');assert.equal(fill.get().snapshot.header.addMode, 'replace');
  assert.deepEqual(h.records(), before);assert.deepEqual(fill.reports, []);
});

test('installed differing mixed Fill retains the actual additive local-primary selection', () => {
  const h = harness({ mixed: true }), selected = h.env.selectedInspectorSelectionModel;
  h.documents.get('shape').fills = [{ type: 'SOLID', color: '#CF6679', opacity: .8, visible: true, blendMode: 'NORMAL' }];
  h.state.localObjects[0].fills = [{ type: 'SOLID', color: '#68A0C8', opacity: 1, visible: true, blendMode: 'NORMAL' }];
  h.env.selectedInspectorSelectionModel = () => { const value = selected();return { ...value, primary: value.entries.at(-1) }; };
  const fill = mountNativeFill(h), state = fill.get();
  assert.ok(state.sectionToken, fill.reports.map(String).join('\n'));
  assert.ok(state.snapshot, fill.reports.map(String).join('\n'));
  assert.equal(state.snapshot.kind, 'mixed');assert.equal(state.snapshot.visible, true);
  assert.deepEqual(fill.reports, []);
});

const linkedPaintBundle = await build({ stdin: { contents: `export {createPaintEditorStore} from './src/features/paint-editor/store';export {createPaintEditorEngineRouter} from './src/features/paint-editor/engine-router';export {createInspectorFillPaintLink} from './src/features/inspector-fill/paint-link';`,
  resolveDir: new URL('../', import.meta.url).pathname, loader: 'ts' }, bundle: true, write: false, platform: 'node', format: 'esm' });
const linkedPaintApi = await import(`data:text/javascript;base64,${Buffer.from(linkedPaintBundle.outputFiles[0].contents).toString('base64')}`);

test('canonical Paint router/link plus installed Fill survives picker history and the next additive mixed selection', () => {
  const h = harness({ mixed: true }), env = h.env, paintReports = [];
  const paintStore = linkedPaintApi.createPaintEditorStore({ report: error => paintReports.push(error) });
  h.ui = () => paintStore.getState();
  const common = env.createNativePaintEditorPorts;
  env.createNativePaintEditorPorts = entrance => ({ ...common(entrance), readUi: () => h.ui().ui });
  const other = { ...structuredClone(h.documents.get('shape')), id: 'other',
    fills: [{ type: 'SOLID', color: '#CF6679', opacity: .8, visible: true, blendMode: 'NORMAL' }] };
  h.documents.set(other.id, other);env.nodes.push(other);
  h.documents.get('shape').fills = structuredClone(h.state.localObjects[0].fills);
  let selected = [['document', 'shape'], ['local', 'local']];
  env.selectedInspectorSelectionModel = () => {
    const entries = selected.map(([owner, sourceId]) => {
      const record = owner === 'document' ? h.documents.get(sourceId) : h.state.localObjects.find(value => value.id === sourceId);
      return { owner, sourceId, key: `${owner}:${sourceId}`, pageId: record.pageId, record,
        inspectorNode: owner === 'local' ? env.inspectorNodeForLocalObject(record) : record, locked: false, layerVirtual: false };
    });
    return { entries, rootEntries: entries, primary: entries.at(-1), isMulti: entries.length > 1 };
  };
  h.state.selectedLayerTreeIds = selected.map(([owner,id])=>`${owner}:${id}`);
  const fill = mountNativeFill(h, { installedLifecycle: true }), router = linkedPaintApi.createPaintEditorEngineRouter();
  router.register(['fills', 'strokes'], env.nativeNodePaintEditor);h.ui().connect(router.engine);
  const link = linkedPaintApi.createInspectorFillPaintLink({ store: paintStore, readEntrance: router.readEntrance,
    available: () => true, publish: () => fill.get().publish() });
  env.window.FigmigEditorUI.readInspectorFillPaintUi = link.read;
  try {
    env.syncSceneMetadata();env.publishInspectorFill();
    const before = h.records(), firstToken = fill.get().sectionToken;
    assert.ok(firstToken);assert.equal(fill.get().snapshot.rows[0].active, false);
    assert.equal(fill.get().picker(firstToken, { kind: 'editor', target: { collection: 'fills', sourceIndex: 0 } }, captureToken =>
      h.ui().open({ collection: 'fills', index: 0, captureToken })), true);
    assert.equal(fill.get().snapshot.rows[0].active, true);
    assert.equal(h.ui().begin({ kind: 'field', field: 'opacity' }), true);
    assert.equal(h.ui().setDraft('61'), true, [...fill.reports, ...paintReports].map(String).join('\n'));
    assert.equal(h.ui().finish('enter')?.accepted, true);h.ui().close();
    assert.equal(fill.get().snapshot.rows[0].active, false);
    const after = h.records();env.selectedNode = () => h.documents.get('shape');
    assert.equal(env.undoLocalHistory(), true);assert.deepEqual(h.records(), before);
    assert.equal(env.redoLocalHistory(), true);assert.deepEqual(h.records(), after);
    assert.equal(env.undoLocalHistory(), true);assert.deepEqual(h.records(), before);
    for (const next of [[['document', 'other']], [['document', 'other'], ['local', 'local']]]) {
      assert.equal(env.cancelInspectorFillBeforeTransition(), true);
      selected = next;h.state.selectedId = 'other';h.state.activeLocalObjectId = next.length === 2 ? 'local' : null;
      h.state.selectedLayerTreeId = next.length === 2 ? 'local:local' : 'document:other';
      h.state.selectedLayerTreeIds = next.map(([owner,id])=>`${owner}:${id}`);
      env.publishInspectorFill();
      assert.ok(fill.get().sectionToken, [...fill.reports, ...paintReports].map(String).join('\n'));
      assert.ok(fill.get().snapshot);assert.equal(fill.get().snapshot.visible, true);
    }
    assert.equal(fill.get().snapshot.kind, 'mixed');assert.equal(fill.get().snapshot.header.addMode, 'replace');
    assert.deepEqual(link.read(), { editor: null, libraryCollection: null });
    assert.deepEqual(h.records(), before);assert.deepEqual(fill.reports, []);assert.deepEqual(paintReports, []);
  } finally { link.dispose(); }
});
