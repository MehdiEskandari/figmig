import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { parseAst } from 'rolldown/parseAst';
import { createTextInputHistory, textInputHistoryBoundary } from './viewer-app/text-input-history.js';
import { viewerFunctionSource } from './viewer-app/viewer-function-test-support.mjs';
import { createInspectorTypographyTextRangeOwner, projectInspectorTypographyTextRange } from './viewer-app/inspector-typography-text-range.js';
import { createInspectorRecordHistory } from './viewer-app/inspector-record-history.js';
import { createInspectorRecordTransaction } from './viewer-app/inspector-record-transaction.js';
import { createInspectorTypographyReactAdapter } from './viewer-app/inspector-typography-react-adapter.js';
import { createInspectorTypographyPresentation } from './viewer-app/inspector-typography-presentation.js';
import { captureInspectorLayoutTargets } from './viewer-app/inspector-layout-capture.js';
import { planInspectorRecords } from './viewer-app/inspector-record-plan.js';
import * as settings from './viewer-app/inspector-typography-settings.js';
import * as values from './viewer-app/inspector-typography-values.js';
import * as runs from './viewer-app/text-style-run-utils.js';
import * as bindings from './inspector/typography-variable-binding-utils.js';
import * as mutation from './viewer-app/typography-mutation-utils.js';
import * as variables from './viewer-app/inspector-typography-variables.js';
import * as styles from './viewer-app/inspector-typography-styles.js';
import { nodeWithParagraphSpacing } from './viewer-app/text-paragraph-spacing-utils.js';

const source = await readFile(new URL('./viewer-app.js', import.meta.url), 'utf8');
const ast = parseAst(source), clone = value => structuredClone(value);
function initializer(name) {
  const pending = [ast], found = [];
  while (pending.length) {
    const node = pending.pop();if (!node || typeof node !== 'object') continue;
    if (node.type === 'VariableDeclarator' && node.id?.name === name && node.init?.type === 'CallExpression') found.push(node.init);
    if (node.type === 'AssignmentExpression' && node.left?.name === name && node.right?.type === 'CallExpression') found.push(node.right);
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) pending.push(...value);else if (value && typeof value === 'object') pending.push(value);
    }
  }
  assert.equal(found.length, 1, `one installed ${name} initializer`);
  return source.slice(found[0].start, found[0].end);
}

function ownerFixture() {
  const node = { id: 'text', type: 'TEXT', text: 'Hello world' };
  let editor = { documentNodeId: node.id, text: node.text, selectionStart: 1, selectionEnd: 5, textStyleRuns: [] };
  const textarea = { value: node.text, selectionStart: 1, selectionEnd: 5, isConnected: true };
  let element = textarea;
  const owner = createInspectorTypographyTextRangeOwner({
    readRange: () => editor ? { editor, node, start: editor.selectionStart, end: editor.selectionEnd, textLength: editor.text.length } : null,
    readTextarea: () => element, readEditor: () => editor, writeEditor: value => { editor = value; },
  });
  return { node, textarea, owner, get editor() { return editor; }, set editor(value) { editor = value; }, set element(value) { element = value; } };
}

test('only the explicit owned editor successor retains range authority; same-offset replacement retires it', () => {
  const h = ownerFixture(), first = h.owner.read(), before = h.editor;
  const next = { ...before, authoredTextStyleRuns: [{ start: 1, end: 5, fontSize: 24 }] };
  assert.equal(h.owner.replace(first, before, next), true);assert.equal(h.owner.read(), first);
  h.editor = { ...next };const foreign = h.owner.read();assert.notEqual(foreign.key, first.key);assert.equal(h.owner.current(first), false);
  h.editor = before;assert.notEqual(h.owner.read().key, first.key, 'editor ABA does not recover the original lease');
});

for (const change of ['range', 'text', 'textarea', 'detach', 'in-place-style']) test(`native range authority retires after ${change}`, () => {
  const h = ownerFixture(), owner = h.owner.read();
  if (change === 'range') h.textarea.selectionEnd = 4;
  if (change === 'text') h.textarea.value = 'Foreign text';
  if (change === 'textarea') h.element = { ...h.textarea };
  if (change === 'detach') h.textarea.isConnected = false;
  if (change === 'in-place-style') h.editor.textStyleRuns.push({ start: 1, end: 5, fontWeight: 700 });
  assert.equal(h.owner.current(owner), false);
});

test('actual composition lifecycle suspends capture and cannot renew an old range owner', () => {
  const h = ownerFixture(), owner = h.owner.read();
  assert.equal(h.owner.composition({}, true), false);assert.equal(h.owner.composition(h.textarea, true), true);
  assert.equal(h.owner.read(), null);assert.equal(h.owner.current(owner), false);assert.equal(h.owner.composing(), true);
  assert.equal(h.owner.composition(h.textarea, false), true);assert.notEqual(h.owner.read().key, owner.key);
});

// Actual main declarations, installed transaction/adapter configuration, pure
// record planning and native silent-install/ACK ordering run below. History,
// actor service, scene publication and DOM are explicit injected boundaries;
// this does not establish browser focus/IME paint or live realtime delivery.
function nativeHarness({ styleRuns = [], start = 0, end = 5 } = {}) {
  const original = { id: 'text', pageId: 'page', type: 'TEXT', text: 'Hello world', name: 'Text', fontFamily: 'Inter', fontStyle: 'Regular',
    fontSize: 16, fontWeight: 400, lineHeight: 24, lineHeightUnit: 'PIXELS', letterSpacing: 0,
    x: 10.5, y: 12.25, width: 111.5, height: 24, textLineBaselineX: 1.25, textLineBaselineY: 17,
    textStyleRuns: clone(styleRuns), unknown: { preserve: ['all', 'records'] } };
  const nodeById = new Map([[original.id, original]]), versions = new Map([[original.id, 0]]), calls = [];
  const initialEditor = { documentNodeId: original.id, pageId: 'page', text: original.text, originalText: original.text,
    selectionStart: start, selectionEnd: end, authoredTextStyleRuns: clone(styleRuns), decodedTextStyleRuns: [], textStyleRuns: clone(styleRuns),
    width: 111.5, height: 24, lineHeightPx: 24, textMetricBaselineX: 1.25, textMetricBaselineY: 17, textMetricScaleX: 1.125 };
  const state = { pageId: 'page', selectedId: original.id, localObjects: [], activeToolbarMode: 'design', activeTool: 'move', activeMoveTool: 'move',
    selectedLayerTreeIds: [], localTextEditor: initialEditor };
  class Textarea {}
  let textarea = Object.assign(new Textarea(), { value: original.text, selectionStart: start, selectionEnd: end, isConnected: true });
  const localHistory = { undo: [], redo: [], applying: false, suppressRecordDepth: 0 };
  let actor = 'actor', editable = true, blocked = false, identity = 0;
  const identities = new WeakMap(), selectedNode = () => nodeById.get(state.selectedId);
  const presentation = createInspectorTypographyPresentation({ isText: node => node?.type === 'TEXT', primaryFamily: family => String(family || ''),
    formatMetric: value => String(value), fontAvailability: () => ({ installed: true }), installedFamilies: ['Inter', 'Arial', 'Mixed'],
    rangeSummary: () => '', nodeById });
  const details = settings.createTypographySettingsPresentation({ isText: node => node?.type === 'TEXT',
    decoration: node => node.textDecoration || 'NONE', linked: () => false, weight: node => node.fontWeight, format: value => String(value),
    underlineStyle: node => node.textDecorationStyle || 'SOLID', underlineColor: () => ({ color: '#000000', label: 'Color', title: 'Color', ariaLabel: 'Color' }),
    textCase: node => node.textCase || 'ORIGINAL', listStyle: node => node.textListStyle || 'NONE', verticalTrim: node => node.textVerticalTrim || 'OFF',
    truncation: node => node.textTruncation || 'NONE', position: node => node.textPosition || 'NORMAL', family: value => value,
    lineHeight: () => '24px', spacing: () => '0px' });
  const renderer = { readTypographyPresentation: presentation.read, readMixedTypographyPresentation: presentation.readMixed,
    readTypographySettings: details.read, readTypographyFontFamilies: presentation.fontFamilies, readTypographyFontStyles: presentation.fontStyles };
  const selection = () => { const node = selectedNode(), entry = { key: 'document:text', owner: 'document', sourceId: node.id, inspectorNode: node };
    return { isMulti: false, primary: entry, entries: [entry] }; };
  const hierarchy = { entry: key => key === 'document:text' ? { owner: 'document', id: original.id, record: selectedNode(), parentKey: null } : null, childKeys: () => [] };
  const equivalent = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const ctx = vm.createContext({ ...settings, ...values, ...runs, ...bindings, ...mutation, ...variables, ...styles,
    Map, Set, structuredClone, state, nodeById, localHistory, calls, nodeWithParagraphSpacing,
    nativeTextHistory: createTextInputHistory(), textInputHistoryBoundary,
    HTMLTextAreaElement: Textarea, el: { sceneStageContent: { querySelector: () => textarea } },
    window: { FigmaViewerComments: { service: { getScopeEpoch: () => 0 } }, FigmigEditorUI: { connectInspectorTypography: engine => { ctx.engine = engine; },
      publishInspectorTypography() {}, cancelInspectorTypographyInteractions() {}, disconnectInspectorTypography() {} } },
    inspectorTypographyReady: true, inspectorTypographyAttached: true, prototypePlayerSurface: false, versionHistory: { open: false },
    inspectorTypographyEpoch: 0, inspectorTypographyWriting: 0, inspectorTypographyInteractionId: null, inspectorPositionRollbackDepth: 0,
    inspectorTypographySettingsMenu: null, inspectorTypographySettingsSequence: 0, inspectorTypographyFontMenu: null, inspectorTypographyFontSequence: 0,
    inspectorTypographyVariableMenu: null, inspectorTypographyVariableSequence: 0, inspectorTypographyStyleMenu: null, inspectorTypographyStyleSequence: 0,
    inspectorRecordBatchDepth: 0,
    fileHeaderContextKey: () => actor, viewerSessionAllowsMutation: () => editable, inspectorUiValue: () => ({ tab: 'design' }),
    contextMenuIdentity(value) { if (!value || typeof value !== 'object') return '';if (!identities.has(value)) identities.set(value, ++identity);return identities.get(value); },
    selectedNode, selectedInspectorSelectionModel: selection, selectedLocalInspectorTarget: () => null,
    textContentForNode: node => node.text, isTextDesignSelection: node => node?.type === 'TEXT', resolveNodeVariablePaints: value => value,
    getTypographySectionRenderer: () => renderer, primaryFontFamily: value => value, currentPage: () => ({ id: state.pageId }), currentPageMixedHierarchy: () => hierarchy,
    autoLayoutInfo: () => null, captureInspectorLayoutTargets, readInspectorPositionTarget: (_owner, id) => ({ record: nodeById.get(id), version: versions.get(id) }),
    cloneLocalObject: clone, cloneNodeRecord: clone, cloneHistoryValue: clone,
    createInspectorTypographyTextRangeOwner, projectInspectorTypographyTextRange, createInspectorRecordHistory, createInspectorRecordTransaction,
    createInspectorTypographyReactAdapter, planInspectorRecords, normalizeLocalObjectRecord: value => value, documentRecordsEquivalent: equivalent,
    prepareInspectorSessionMutation: () => true, sceneTextAuthoredStyleRuns: node => node.textStyleRuns || [],
    withRealtimeNodeMirrorSuppressed: callback => callback(), withLocalHistorySuppressed: callback => callback(),
    syncNodeRecord(id, record) { nodeById.set(id, record);versions.set(id, (versions.get(id) || 0) + 1);return true; },
    mirrorNodeMutationBatchToRealtime(changes) { calls.push(['realtime-publication', clone(changes)]); }, publishContextMenu() {},
    pushDocumentNodeChangesHistorySnapshot(label, changes, options) {
      const snapshot = { kind: 'document-node-changes', label, changes: clone(changes), ...clone(options) };
      localHistory.undo.push(snapshot);localHistory.redo = [];return snapshot;
    },
    pushLocalObjectsHistorySnapshot() { throw Error('range must not create local history'); },
    pushLocalHistorySnapshot() { throw Error('range must retain compact document history'); },
    createLocalHistorySnapshot() { throw Error('range must not widen history to the whole file'); },
    refreshInspectorDocumentHistorySnapshot(captured, entries) {
      for (const entry of entries) captured.documentHistorySnapshot.changes.find(change => change.nodeId === entry.nodeId).after = clone(entry.node);
      return true;
    },
    persistLocalScene() { calls.push(['persist']); }, beginInspectorMutationPreview() {}, beginInspectorMultiSelectionMutationPreview() {},
    endInspectorMutationPreview() {}, prepareInspectorMutationCommittedRaster() {}, scheduleInspectorMutationRefresh() {}, scheduleInspectorMutationPreviewRelease() {},
    renderDesignFlyouts() {}, flashToolHint() {}, fontFamilyCssValue: value => value,
    commitSelectedNodeMutation() { calls.push(['whole-node']);return false; },
    console: { warn: (...args) => { throw Error(args.join(' ')); } },
  });
  const names = ['inspectorTypographyCanMount', 'cancelInspectorTypographyBeforeTransition', 'setInspectorTypographyTextRangeComposing',
    'getInspectorTypographyContext', 'readInspectorTypographySelection', 'readInspectorTypographyPresentation', 'inspectorTypographyEditable',
    'captureInspectorTypography', 'inspectorTypographyNodeWithValue', 'applyInspectorTypographyTextRange', 'applyInspectorTypographyValue',
    'finishInspectorTypography', 'acknowledgeInspectorTypographySettings', 'inspectorTypographySettingsMenuCurrent', 'inspectorTypographySettingAllowed',
    'activeDocumentTextStyleRange', 'syncLocalTextEditorSelection', 'prepareInspectorRecordPlan', 'installInspectorRecordPlan', 'publishInspectorRecordPlan'];
  vm.runInContext(names.map(name => viewerFunctionSource(source, name)).join('\n'), ctx);
  vm.runInContext(`globalThis.inspectorTypographyTextRangeOwner = ${initializer('inspectorTypographyTextRangeOwner')};
    globalThis.inspectorTypographyHistory = ${initializer('inspectorTypographyHistory')};
    globalThis.inspectorTypographyTransactions = ${initializer('inspectorTypographyTransactions')};
    globalThis.inspectorTypographyUi = ${initializer('inspectorTypographyUi')};`, ctx);
  ctx.syncInspectorSelectionRecordsFast = (documents, locals, options) => {
    if (blocked || !options.isCurrent()) return false;
    const plan = ctx.prepareInspectorRecordPlan(documents, locals, options);
    if (!plan || !ctx.installInspectorRecordPlan(plan, options)) return false;
    calls.push(['scene-publication', clone(state.localTextEditor)]);return true;
  };
  const operation = () => { const scope = ctx.getInspectorTypographyContext();return { ...scope,
    isCurrent: () => { const now = ctx.getInspectorTypographyContext();return now.available && scope.scopeKey === now.scopeKey && scope.selectionKey === now.selectionKey && scope.pageId === now.pageId; } }; };
  const begin = property => { const op = operation(), token = ctx.engine.begin(property, 'input', op);return { op, token }; };
  return { ctx, state, calls, localHistory, original, initialEditor: clone(initialEditor), node: () => nodeById.get(original.id), operation, begin,
    setEditable(value) { editable = value; }, setActor(value) { actor = value; }, setBlocked(value) { blocked = value; },
    get textarea() { return textarea; }, replaceTextarea() { textarea = Object.assign(new Textarea(), textarea); } };
}

test('installed React typography range edits only the selected span, accepts its editor successor and retains complete native records', () => {
  const h = nativeHarness({ start: 3, end: 8, styleRuns: [{ start: 0, end: 5, fontWeight: 700 }] }), beforeScope = h.ctx.engine.context();
  assert.equal(h.ctx.inspectorTypographyCanMount(h.original), true);
  const { op, token } = h.begin('fontSize');assert.ok(token);
  assert.equal(h.ctx.engine.preview(token, 24, op), true);assert.equal(op.isCurrent(), true);
  assert.equal(h.ctx.engine.preview(token, 28, op), true);assert.equal(h.localHistory.undo.length, 1);
  const actual = h.node();assert.equal(actual.fontSize, 16);assert.deepEqual(actual.unknown, h.original.unknown);
  for (const property of ['x','y','width','height','textLineBaselineX','textLineBaselineY','text']) assert.equal(actual[property], h.original[property]);
  assert.deepEqual(runs.textStyleAtIndex(actual.textStyleRuns, 2, 11), { fontWeight: 700 });
  assert.deepEqual(runs.textStyleAtIndex(actual.textStyleRuns, 4, 11), { fontWeight: 700, fontSize: 28 });
  assert.deepEqual(runs.textStyleAtIndex(actual.textStyleRuns, 7, 11), { fontSize: 28 });
  assert.deepEqual(runs.textStyleAtIndex(actual.textStyleRuns, 9, 11), {});
  assert.equal(h.ctx.engine.context().selectionKey, beforeScope.selectionKey);
  assert.equal(h.ctx.engine.finish(token, 'commit', op), true);assert.equal(h.localHistory.undo.length, 1);
  const history = h.localHistory.undo[0];assert.deepEqual(history.textEditorHistory.before, h.initialEditor);
  assert.deepEqual(history.textEditorHistory.after.textStyleRuns, h.state.localTextEditor.textStyleRuns);
  assert.equal(history.changes[0].after.fontSize, 16);assert.deepEqual(history.changes[0].after.textStyleRuns, h.node().textStyleRuns);
  assert.equal(h.calls.some(([kind]) => kind === 'whole-node'), false);
  assert.ok(h.calls.filter(([kind]) => kind === 'scene-publication').every(([, editor]) => editor.selectionStart === 3 && editor.selectionEnd === 8));
});

test('range cancellation restores the exact original editor and node while removing only its own history', () => {
  const h = nativeHarness({ styleRuns: [{ start: 0, end: 5, fontSize: 22 }] }), before = clone(h.node());
  const previousUndo = { kind: 'existing-undo' }, previousRedo = { kind: 'existing-redo' };
  h.localHistory.undo.push(previousUndo);h.localHistory.redo.push(previousRedo);
  const { op, token } = h.begin('fontSize');assert.ok(token);assert.equal(h.ctx.engine.preview(token, 30, op), true);
  assert.equal(h.ctx.engine.finish(token, 'cancel', op), true);
  assert.deepEqual(h.node(), before);assert.deepEqual(h.state.localTextEditor, h.initialEditor);
  assert.deepEqual(h.localHistory.undo, [previousUndo]);assert.deepEqual(h.localHistory.redo, [previousRedo]);
  assert.equal(h.localHistory.undo[0], previousUndo);assert.equal(h.localHistory.redo[0], previousRedo);
});

test('a readonly transition rolls back the owned range without granting a new mutation', () => {
  const h = nativeHarness(), { op, token } = h.begin('fontSize');assert.ok(token);assert.equal(h.ctx.engine.preview(token, 24, op), true);
  h.setEditable(false);assert.equal(h.ctx.engine.preview(token, 40, op), false);
  assert.deepEqual(h.node(), h.original);assert.deepEqual(h.state.localTextEditor, h.initialEditor);assert.equal(h.localHistory.undo.length, 0);
  assert.equal(h.begin('fontSize').token, null);
});

for (const retirement of ['selection', 'editor', 'textarea', 'actor', 'page', 'composing']) test(`old range operation cannot write or restore a successor after ${retirement}`, () => {
  const h = nativeHarness(), { op, token } = h.begin('fontSize');assert.ok(token);
  if (retirement === 'selection') { h.state.localTextEditor = { ...h.state.localTextEditor, selectionStart: 2 };h.textarea.selectionStart = 2; }
  if (retirement === 'editor') h.state.localTextEditor = { ...h.state.localTextEditor };
  if (retirement === 'textarea') h.replaceTextarea();
  if (retirement === 'actor') h.setActor('another-actor');
  if (retirement === 'page') h.state.pageId = 'another-page';
  if (retirement === 'composing') h.ctx.inspectorTypographyTextRangeOwner.composition(h.textarea, true);
  const editor = h.state.localTextEditor;assert.equal(op.isCurrent(), false);
  assert.equal(h.ctx.engine.preview(token, 24, op), false);assert.equal(h.state.localTextEditor, editor);
  assert.equal(h.node(), h.original);assert.equal(h.localHistory.undo.length, 0);assert.deepEqual(h.calls, []);
});

test('native selection synchronization with unchanged offsets preserves only the current owned editor lifetime', () => {
  const h = nativeHarness(), first = h.ctx.engine.context().selectionKey;
  assert.equal(h.ctx.syncLocalTextEditorSelection(h.textarea, { renderInspector: false }), false);
  assert.equal(h.ctx.engine.context().selectionKey, first);
  h.state.localTextEditor = { ...h.state.localTextEditor };assert.notEqual(h.ctx.engine.context().selectionKey, first);
});

test('the installed font chooser formats only the active range and does not use a whole-node command', () => {
  const h = nativeHarness(), op = h.operation(), token = h.ctx.engine.fonts.open('family', op);assert.ok(token);
  assert.equal(h.ctx.engine.fonts.choose(token, 'Arial', op), true);assert.equal(h.node().fontFamily, 'Inter');
  assert.equal(runs.textStyleAtIndex(h.node().textStyleRuns, 2, 11).fontFamily, 'Arial');
  assert.deepEqual(runs.textStyleAtIndex(h.node().textStyleRuns, 8, 11), {});assert.equal(h.localHistory.undo.length, 1);
  assert.equal(h.calls.some(([kind]) => kind === 'whole-node'), false);
});

test('a real offered font named Mixed is not confused with the mixed range display label', () => {
  const h = nativeHarness({ styleRuns: [{ start: 0, end: 3, fontFamily: 'Arial' }] });
  assert.equal(h.ctx.engine.read().presentation.family, 'Mixed');
  const operation = h.operation(), token = h.ctx.engine.fonts.open('family', operation);assert.ok(token);
  assert.equal(h.ctx.engine.fonts.choose(token, 'Mixed', operation), true);
  assert.equal(h.node().fontFamily, 'Inter');assert.equal(runs.textStyleAtIndex(h.node().textStyleRuns, 2, 11).fontFamily, 'Mixed');
  assert.equal(h.localHistory.undo.length, 1);
});

test('installed Type settings retains its exact range through an accepted weight edit and decoration choice', () => {
  const h = nativeHarness({ start: 2, end: 7 }), operation = h.operation();
  const settingsToken = h.ctx.engine.settings.open(operation);assert.ok(settingsToken);
  const weight = h.begin('fontWeight');assert.ok(weight.token);assert.equal(h.ctx.engine.preview(weight.token, 700, weight.op), true);
  assert.equal(h.ctx.engine.finish(weight.token, 'commit', weight.op), true);
  assert.equal(h.ctx.engine.settings.current(settingsToken, operation), true, 'own acknowledgment retains the settings resource');
  assert.equal(h.ctx.engine.settings.choose(settingsToken, { action: 'set-text-decoration', value: 'UNDERLINE' }, operation), true);
  assert.equal(h.node().fontWeight, 400);assert.equal(h.node().textDecoration, undefined);
  const selected = runs.textStyleAtIndex(h.node().textStyleRuns, 3, 11);
  assert.equal(selected.fontWeight, 700);assert.equal(selected.textDecoration, 'UNDERLINE');
  assert.deepEqual(runs.textStyleAtIndex(h.node().textStyleRuns, 0, 11), {});
  assert.equal(h.localHistory.undo.length, 2);assert.equal(h.calls.some(([kind]) => kind === 'whole-node'), false);
});

test('mixed range display derives overlapping effective runs without changing editor or records', () => {
  const h = nativeHarness({ start: 1, end: 8, styleRuns: [{ start: 0, end: 5, fontSize: 22, fontWeight: 700, fontStyle: 'Bold' }] });
  const before = clone(h.state.localTextEditor), snapshot = h.ctx.engine.read();
  assert.equal(snapshot.presentation.fontStyle, 'Mixed');assert.equal(snapshot.presentation.fields.fontSize.display, 'Mixed');
  assert.equal(snapshot.presentation.fields.fontSize.value, null);assert.equal(snapshot.presentation.fields.fontSize.editorValue, '');
  assert.equal(snapshot.settings.fields.fontWeight.mixed, true);assert.equal(snapshot.settings.fields.fontWeight.value, null);
  assert.deepEqual(h.state.localTextEditor, before);assert.equal(h.node(), h.original);assert.deepEqual(h.calls, []);
});

test('native range no-op and rejected preparation cannot fall through into a whole paragraph edit', () => {
  for (const rejected of [false, true]) {
    const h = nativeHarness();h.setBlocked(rejected);const { op, token } = h.begin('fontSize');assert.ok(token);
    assert.equal(h.ctx.engine.preview(token, rejected ? 24 : 16, op), !rejected);
    assert.equal(h.node(), h.original);assert.equal(h.state.localTextEditor.textStyleRuns.length, 0);assert.equal(h.localHistory.undo.length, 0);
    assert.equal(h.calls.some(([kind]) => kind === 'whole-node'), false);
  }
});

test('ordinary record history keeps its default options while range history copies the accepted editor successor', () => {
  for (const ranged of [false, true]) {
    const history = { undo: [], redo: [] }, pushed = [], first = { id: 'text', text: 'Hello' }, second = { ...first, textStyleRuns: [{ start: 0, end: 2, fontSize: 24 }] };
    const owner = createInspectorRecordHistory({ history, clone,
      pushDocument(label, changes, options) { pushed.push(options);const snapshot = { changes: clone(changes), ...(options.textEditorHistory ? { textEditorHistory: clone(options.textEditorHistory) } : {}) };history.undo.push(snapshot);return snapshot; },
      refreshDocument: () => true, pushLocal() { assert.fail('No local write'); }, pushFull() { assert.fail('No full-file write'); }, createFull() { assert.fail('No history widening'); } });
    const captured = { historyLabel: 'Range', originals: [], ...(ranged ? { textEditorHistory: { interactionId: 'range:1', before: { selectionStart: 0, selectionEnd: 2 }, after: { textStyleRuns: [] } } } : {}) };
    const change = { owner: 'document', id: 'text', previousRecord: first, record: second }, metadata = { interactionId: 'range:1', isCurrent: () => true };
    owner.capture(captured);assert.equal(owner.willWrite(captured, [change], metadata), true);
    assert.equal(Object.hasOwn(pushed[0], 'textEditorHistory'), ranged);
    if (ranged) {
      captured.textEditorHistory.after = { textStyleRuns: clone(second.textStyleRuns), selectionStart: 0, selectionEnd: 2 };
      assert.equal(owner.willWrite(captured, [{ ...change, previousRecord: second, record: { ...second } }], metadata), true);
      assert.deepEqual(history.undo[0].textEditorHistory.after, captured.textEditorHistory.after);
      captured.textEditorHistory.after.textStyleRuns[0].fontSize = 99;
      assert.equal(history.undo[0].textEditorHistory.after.textStyleRuns[0].fontSize, 24, 'published history does not retain a mutable draft');
    }
  }
});

test('Inspector range commit ends prior typing ownership, cancellation returns it intact', () => {
  for (const phase of ['commit', 'cancel']) {
    const h = nativeHarness();
    const history = h.ctx.nativeTextHistory;
    history.update(h.textarea, { text: 'Hello', textStyleRuns: [] }, { inputType: 'insertText' });
    Object.assign(h.state.localTextEditor, {
      originalText: 'Hello', liveHistoryCaptured: true, documentTextHistoryInteractionId: 'typing',
    });
    const { op, token } = h.begin('fontSize');
    assert.ok(token);
    assert.equal(h.ctx.engine.preview(token, 24, op), true);
    assert.equal(history.ownsShortcut(h.textarea, false), true);
    assert.equal(h.ctx.engine.finish(token, phase, op), true);
    assert.equal(history.ownsShortcut(h.textarea, false), phase === 'cancel');
    if (phase === 'commit') {
      const { before, after } = h.localHistory.undo.at(-1).textEditorHistory;
      for (const editor of [before, after, h.state.localTextEditor]) {
        assert.equal(editor.originalText, 'Hello world');
        assert.equal(editor.liveHistoryCaptured, false);
        assert.equal(editor.documentTextHistoryInteractionId, '');
      }
    } else {
      assert.equal(h.state.localTextEditor.originalText, 'Hello');
      assert.equal(h.state.localTextEditor.documentTextHistoryInteractionId, 'typing');
    }
  }
});
