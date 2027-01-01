import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import { installInspectorPageHarness } from './inspector-session-test-support.mjs';
import { createInspectorPaintCapture } from './inspector-paint-capture.js';
import { createPaintEditorAuxiliaryPlan } from './paint-editor-auxiliary-plan.js';
import { createPaintEditorAuxiliaryInstaller } from './paint-editor-auxiliary-install.js';
import { createLocalObjectRecordUtils } from './local-object-record-utils.js';
import { documentRecordsEquivalent } from '../core/document-records.js';
import * as utils from '../core/utils.js';

const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const solid = color => ({ type: 'SOLID', color, opacity: 1, visible: true });
function harness(collection, { variable = false, beforeInstall, installRecord } = {}) {
  const page = { id: 'page', backgroundColor: 'rgba(10, 20, 30, 0.4)', backgroundVisible: true, name: 'Page' };
  const state = { activeToolbarMode: 'draw', activeDrawTool: 'pen', drawColor: '#123456', drawOpacity: 1,
    drawToolPaints: { pen: solid('#123456'), brush: solid('#ABCDEF'), pencil: null },
    designPencilStrokePaints: [solid('#123456'), solid('#ABCDEF')],
    styleVariableCreateDialog: { tab: variable ? 'variable' : 'style', stylePaints: [solid('#123456'), solid('#ABCDEF')],
      stylePaintIndex: 1, draftPaint: solid('#112233'), sourceColor: '#112233', aliasVariableId: 'linked',
      scope: { key: 'draft-scope' }, name: 'Preserve name' } };
  const calls = [], identities = new WeakMap();let sequence = 0;
  const env = { state, utils, documentRecordsEquivalent, data: { pages: [page] },
    pageById: new Map([[page.id, page]]), paintAuxiliaryRecordVersions: new WeakMap(),
    DESIGN_PENCIL_TOOL_NODE_ID: 'design-pencil',
    contextMenuIdentity(value) { if (!identities.has(value)) identities.set(value, ++sequence);return identities.get(value); },
    currentPage: () => page, selectionColorScopeIsCurrent: () => true,
    pageBackgroundMutationHistorySnapshot: null, localHistory: { undo: [] },
    pushPageBackgroundHistorySnapshot: () => { calls.push('history');const value = { pageId: page.id };
      env.localHistory.undo.push(value);return value; },
    mirrorPageMutationToRealtime: () => calls.push('realtime'), persistLocalScene: () => calls.push('persist'),
    syncCanvasColorVariable: () => calls.push('canvas-color'), renderQuickToolbar: () => calls.push('toolbar'),
    renderDesignFlyouts: () => calls.push('flyout'), renderInspector: () => calls.push('inspector'),
    renderCanvas: () => calls.push('canvas') };
  installInspectorPageHarness(env);
  for (const name of ['colorPickerCollectionIsSupported', 'clonePaint', 'rgbaParts', 'figmaColorChannelByte', 'rgbaToHex', 'rgbaFromParts',
    'rgbaFromPreciseParts', 'paintDisplayColor', 'gradientStopsForPaint', 'defaultGradientCompanionColor',
    'defaultPaintForType', 'normalizedDrawToolName', 'ensureDrawToolPaintStore', 'normalizeDrawPaintForTool',
    'mirrorActiveDrawPaint', 'activeDrawPaint', 'updateDrawPaint', 'currentPageStoredBackgroundColor', 'normalizeCanvasPageBackgroundColor',
    'pageBackgroundSyntheticPaint', 'designPencilToolPaints', 'ensureDesignPencilToolPaints',
    'updateDesignPencilToolPaint', 'paintAuxiliaryRecordVersion', 'patchPaintAuxiliaryRecord',
    'installNativePaintAuxiliaryPlan', 'updatePaintCollection']) {
    env[name] = Function('env', `with(env){return (${viewerFunctionSource(source, name)});}`)(env);
  }
  Object.assign(env, createLocalObjectRecordUtils({ state, currentPage: () => page,
    currentPageBackgroundColor: value => value.backgroundColor, rgbaParts: env.rgbaParts }));
  if (collection === 'drawColor') env.activeDrawPaint();
  const owner = collection === 'pageBackground' ? 'page' : collection === 'styleVariableDraft' ? 'draft' : 'tool';
  const id = owner === 'page' ? page.id : owner === 'draft' ? 'draft-scope' : collection === 'drawColor' ? 'pen' : 'design-pencil';
  const index = collection === 'designPencilStrokes' ? 1 : 0;
  const context = { scopeKey: 'file', documentId: 'file', actorKey: 'actor', pageId: page.id,
    selectionKey: 'selection', routeKey: 'design', generation: 0, permissionEpoch: 0, editorEpoch: 0,
    available: true, editable: true };
  const dependency = { record: { id: 'style', fills: [solid('#123456')] } };
  const backing = () => owner === 'page' ? env.pageById.get(page.id) : owner === 'draft' ? state.styleVariableCreateDialog
    : collection === 'drawColor' ? state.drawToolPaints.pen : state.designPencilStrokePaints;
  const readSource = (readOwner, readId) => {
    const record = readOwner === 'style' && readId === 'style' ? dependency.record
      : readOwner === owner && readId === id ? backing() : null;
    return record ? { owner: readOwner, id: readId, record, version: env.paintAuxiliaryRecordVersion(record) } : null;
  };
  const readSlot = ({ record, version }, requested) => {
    const item = collection === 'pageBackground' ? record.backgroundColor
      : collection === 'drawColor' ? record : collection === 'designPencilStrokes' ? record[index]
        : record.tab === 'style' ? record.stylePaints[record.stylePaintIndex] : record.draftPaint;
    return { ...requested, item, exists: item != null, version };
  };
  const plan = createPaintEditorAuxiliaryPlan({ ...env, readSource, readSlot,
    equivalent: documentRecordsEquivalent, parseColorString: utils.parseColorString, clamp: utils.clamp,
    readDrawDefaults: () => ({ color: state.drawColor, opacity: state.drawOpacity,
      defaultInkColor: env.localDefaultInkColor(page) }) });
  const install = createPaintEditorAuxiliaryInstaller({ readSource, readSlot, version: env.paintAuxiliaryRecordVersion,
    installRecord: value => installRecord ? installRecord(value, env, calls) : env.installNativePaintAuxiliaryPlan(value),
    ...(beforeInstall ? { beforeInstall: (...args) => beforeInstall(...args, { env, calls, dependency }) } : {}) });
  let lastSnapshot, lastProtocol, lastPlan, pending;
  const capture = createInspectorPaintCapture({ getContext: () => context, readSource, readSlot,
    cloneRecord: (_owner, record) => structuredClone(record), canUse: () => true,
    resolveTarget: () => ({ sources: [readSource(owner, id), readSource('style', 'style')],
      slots: [readSlot(readSource(owner, id), { owner, id, collection, index })] }),
    consume(snapshot, intent, protocol) {
      lastSnapshot = snapshot;lastProtocol = protocol;
      lastPlan = plan(snapshot, paint => ({ valid: true, nextPaint: pending(paint) }), { isCurrent: protocol.isCurrent });
      return !!lastPlan && install(snapshot, lastPlan, protocol, { kind: 'preview', handle: 'native-gesture' });
    } });
  const token = capture.capture({ collection, index });assert.ok(token);
  return { state, page, env, calls, capture, token, backing, dependency, context,
    readVersion: () => env.paintAuxiliaryRecordVersion(backing()),
    apply(mutate) { pending = mutate;return capture.consume(token, { kind: 'color' }); },
    get snapshot() { return lastSnapshot; }, get protocol() { return lastProtocol; }, get plan() { return lastPlan; },
    legacy: mutate => env.updatePaintCollection(collection, index, mutate) };
}

for (const [name, collection, options] of [
  ['Page', 'pageBackground', {}], ['Draw', 'drawColor', {}], ['Pencil', 'designPencilStrokes', {}],
  ['Style draft', 'styleVariableDraft', {}], ['Variable draft', 'styleVariableDraft', { variable: true }],
]) {
  test(`${name}: real silent native writes acknowledge the entire closure and permit the next edit`, () => {
    const h = harness(collection, options), original = h.backing(), before = h.readVersion();
    assert.equal(h.apply(paint => ({ ...paint, color: '#AABBCC' })), true);
    assert.equal(h.capture.isCurrent(h.token), true);assert.notEqual(h.readVersion(), before);
    if (['pageBackground', 'styleVariableDraft'].includes(collection)) assert.equal(h.backing(), original);
    else assert.notEqual(h.backing(), original);
    assert.deepEqual(h.calls, [], 'Silent installation cannot publish or create a separate history entry');
    assert.equal(h.apply(paint => ({ ...paint, color: '#112233' })), true);
    assert.equal(h.capture.isCurrent(h.token), true);assert.deepEqual(h.calls, []);
    assert.equal(h.dependency.record.fills[0].color, '#123456');
  });
}

for (const collection of ['pageBackground', 'styleVariableDraft']) {
  test(`${collection}: actual legacy in-place writes retire an old lease even after values return`, () => {
    const h = harness(collection), record = h.backing(), before = structuredClone(record), version = h.readVersion();
    const originalPaint = collection === 'pageBackground' ? h.env.pageBackgroundSyntheticPaint(record) : record.stylePaints[1];
    h.legacy(paint => ({ ...paint, color: '#AABBCC' }));
    h.legacy(() => originalPaint);
    assert.equal(h.backing(), record);assert.deepEqual(record, before);
    assert.notEqual(h.readVersion(), version, 'An ABA cannot restore the old write epoch');
    assert.equal(h.capture.isCurrent(h.token), false);
    const after = structuredClone(record);assert.equal(h.apply(paint => ({ ...paint, color: '#FF0000' })), false);
    assert.deepEqual(record, after);
  });
}

test('unchanged plan explicitly acknowledges without advancing an epoch or replacing the backing owner', () => {
  const h = harness('styleVariableDraft'), record = h.backing(), version = h.readVersion();
  assert.equal(h.apply(paint => paint), true);assert.equal(h.backing(), record);assert.equal(h.readVersion(), version);
  assert.equal(h.capture.isCurrent(h.token), true);assert.deepEqual(h.calls, []);
});

test('native history setup occurs after write declaration, but a reentrant dependency replacement prevents install', () => {
  const h = harness('pageBackground', { beforeInstall(snapshot, plan, lifecycle, { dependency, calls }) {
    assert.equal(lifecycle.kind, 'preview');assert.equal(lifecycle.handle, 'native-gesture');
    calls.push('history-boundary');dependency.record = structuredClone(dependency.record);return true;
  } }), before = structuredClone(h.backing());
  assert.equal(h.apply(paint => ({ ...paint, color: '#AABBCC' })), false);
  assert.deepEqual(h.backing(), before);assert.equal(h.capture.isCurrent(h.token), false);
  assert.deepEqual(h.calls, ['history-boundary']);
});

test('partial native write is rejected without a false acknowledgment or an unsafe automatic rollback', () => {
  const h = harness('pageBackground', { installRecord(plan, env) {
    env.patchPaintAuxiliaryRecord(plan.previousRecord, { backgroundVisible: false });return false;
  } });
  assert.equal(h.apply(paint => ({ ...paint, color: '#AABBCC' })), false);
  assert.equal(h.page.backgroundVisible, false);assert.equal(h.page.backgroundColor, 'rgba(10, 20, 30, 0.4)');
  assert.equal(h.capture.isCurrent(h.token), false);assert.deepEqual(h.calls, []);
});

test('a writer that misses the declared epoch cannot acknowledge even when it wrote the requested values', () => {
  const h = harness('pageBackground', { installRecord(plan) { Object.assign(plan.previousRecord, plan.fields);return true; } });
  assert.equal(h.apply(paint => ({ ...paint, color: '#AABBCC' })), false);
  assert.equal(h.capture.isCurrent(h.token), false);assert.deepEqual(h.calls, []);
});

test('canonical native install rejects an owner replaced between planning and installation', () => {
  const h = harness('drawColor');assert.equal(h.apply(paint => ({ ...paint, color: '#AABBCC' })), true);
  const next = h.backing();assert.equal(h.env.installNativePaintAuxiliaryPlan(h.plan), false);
  assert.equal(h.backing(), next);assert.deepEqual(h.calls, []);
});

test('actual Page publication sees the new epoch and values together', () => {
  const h = harness('pageBackground'), before = h.readVersion();let observed;
  h.env.mirrorPageMutationToRealtime = () => { observed = { version: h.readVersion(), color: h.page.backgroundColor }; };
  h.legacy(paint => ({ ...paint, color: '#AABBCC' }));
  assert.notEqual(observed.version, before);assert.equal(observed.color, h.page.backgroundColor);
  assert.equal(h.capture.isCurrent(h.token), false);
});
